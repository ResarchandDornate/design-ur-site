/**
 * Live clearance checks — PURE. Re-run on every edit.
 * Thresholds come from the selected rule set; messages name the rule.
 */
import type { XY } from '../geo';
import { corners, insidePolygon, polyDistance, segmentCrossesPoly } from '../rect';
import type { RuleValues } from '../../data/rules';
import type { Item } from './types';
import { DEFAULT_TRF, UNIT_MW, mvaFor, unitCap, type TrfSettings } from './transformers';
import { product } from '../../data/catalog';

export interface Finding {
  level: 'error' | 'warn';
  msg: string;
  ids: string[];
}

const SOLID = new Set(['battery', 'pcs', 'transformer', 'firewall', 'lt_panel', 'ems_panel', 'rmu', 'mcr', 'aux_transformer', 'substation', 'building']);
const EXPOSURE = new Set(['building', 'substation', 'parking']);

const f1 = (n: number) => n.toFixed(1);

export function checkLayout(items: Item[], usable: XY[] | null, r: RuleValues, trf: TrfSettings = DEFAULT_TRF): Finding[] {
  const out: Finding[] = [];

  // step-up capacity: Σ transformer MVA ≥ factor × (PCS power + 800 V cabinet power)
  const pcsMw = items.filter((i) => i.kind === 'pcs').length * UNIT_MW;
  const cabMw = items
    .filter((i) => i.kind === 'battery' && i.product && (product(i.product).ac_v ?? 0) >= 690 && product(i.product).kind === 'cabinet')
    .reduce((a, i) => a + (product(i.product!).power_kw ?? 0) / 1000, 0);
  const needMva = mvaFor(pcsMw + cabMw, trf);
  const trfs = items.filter((i) => i.kind === 'transformer');
  const haveMva = trfs.reduce((a, i) => a + (i.mva ?? product('trf_3mva').mva ?? 3), 0);
  if (needMva > 0 && haveMva + 0.05 < needMva)
    out.push({ level: 'error', msg: `Transformer capacity ${haveMva.toFixed(1)} MVA < ${needMva} MVA needed (${trf.factor} × ${(pcsMw + cabMw).toFixed(1)} MW)`, ids: trfs.map((t) => t.id) });
  for (const t of trfs)
    if ((t.serves?.length ?? 0) > unitCap(trf) && pcsMw > 0)
      out.push({ level: 'error', msg: `${t.id} collects ${t.serves?.length} PCS; the limit is ${unitCap(trf)} per transformer (one per LV winding, 17.6 MVA at most)`, ids: [t.id] });
  const poly = new Map(items.map((i) => [i.id, corners(i)]));
  const P = (i: Item) => poly.get(i.id)!;
  const isContainer = (i: Item) => i.kind === 'battery' && i.product === 'ultima_350';
  const walls = items.filter((i) => i.kind === 'firewall');

  // inside the usable area
  if (usable) {
    for (const i of items) {
      if (i.kind === 'zone' || i.kind === 'road' || i.kind === 'parking') continue;
      if (!i.generated && (i.kind === 'substation' || i.kind === 'building')) continue; // existing context may sit anywhere
      if (!insidePolygon(P(i), usable)) out.push({ level: 'error', msg: `${i.label} is outside the usable area (boundary setback ${r.boundary_setback_m} m)`, ids: [i.id] });
    }
  }

  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      const A = items[a]!;
      const B = items[b]!;
      // cheap reject: no rule reaches further than max(8 m, zone clearance)
      const reach = Math.max(8, (A.offset ?? 0) + 1, (B.offset ?? 0) + 1);
      if (Math.hypot(A.cx - B.cx, A.cy - B.cy) - (Math.hypot(A.l, A.w) + Math.hypot(B.l, B.w)) / 2 > reach) continue;
      const pair = [A, B];
      const has = (k: string) => pair.find((i) => i.kind === k);
      // exclusion zones
      const zone = has('zone');
      if (zone) {
        const other = zone === A ? B : A;
        if (other.kind === 'zone' || other.kind === 'road') continue;
        const d = polyDistance(P(zone), P(other));
        if (d < (zone.offset ?? 0)) out.push({ level: 'error', msg: `${other.label} is inside exclusion zone "${zone.label}" (+${zone.offset ?? 0} m)`, ids: [other.id, zone.id] });
        continue;
      }
      if (A.kind === 'road' || B.kind === 'road' || A.kind === 'plinth' || B.kind === 'plinth') continue; // PCS stand on the plinth
      const d = polyDistance(P(A), P(B));
      if (d === 0 && (SOLID.has(A.kind) || SOLID.has(B.kind))) {
        out.push({ level: 'error', msg: `${A.label} overlaps ${B.label}`, ids: [A.id, B.id] });
        continue;
      }
      // battery ↔ battery
      if (A.kind === 'battery' && B.kind === 'battery' && A.product === 'aqua_4_261' && B.product === 'aqua_4_261') {
        // Aqua 4 (Aditya, 19.12.26): 0.3 m side by side; across rows 2.0 m where a front looks at the
        // other cabinet, 1.2 m back to back
        const t = (A.rot * Math.PI) / 180;
        const across = Math.abs(-(B.cx - A.cx) * Math.sin(t) + (B.cy - A.cy) * Math.cos(t)) > Math.abs((B.cx - A.cx) * Math.cos(t) + (B.cy - A.cy) * Math.sin(t));
        let need = r.cabinet_side_gap_m;
        if (across) {
          const faces = (X: Item, Y: Item) => X.frontDeg !== undefined && Math.cos(((X.frontDeg) * Math.PI) / 180) * (Y.cx - X.cx) + Math.sin(((X.frontDeg) * Math.PI) / 180) * (Y.cy - X.cy) > 0;
          need = faces(A, B) || faces(B, A) ? r.cabinet_front_clear_m : r.cabinet_back_clear_m;
        }
        if (d < need - 1e-3) out.push({ level: 'error', msg: `Aqua 4 gap ${f1(d)} m < ${need} m (${across ? 'between rows' : 'side by side'})`, ids: [A.id, B.id] });
        continue;
      }
      if (A.kind === 'battery' && B.kind === 'battery') {
        const need = isContainer(A) || isContainer(B) ? r.battery_gap_container_m : Math.min(r.battery_gap_cabinet_m, r.cabinet_front_clear_m);
        if (d < need - 1e-3) out.push({ level: 'error', msg: `Battery gap ${f1(d)} m < ${need} m`, ids: [A.id, B.id] });
        continue;
      }
      // transformer ↔ battery (fire wall reduces)
      const trf = pair.find((i) => i.kind === 'transformer');
      const bat = pair.find((i) => i.kind === 'battery');
      if (trf && bat) {
        const walled = walls.some((w) => segmentCrossesPoly([trf.cx, trf.cy], [bat.cx, bat.cy], P(w)));
        const need = walled ? r.trf_to_battery_with_wall_m : r.trf_to_battery_m;
        if (d < need - 1e-3) out.push({ level: 'error', msg: `Transformer ↔ battery ${f1(d)} m < ${need} m${walled ? ' (with fire wall)' : ' (no fire wall)'}`, ids: [trf.id, bat.id] });
        continue;
      }
      if (A.kind === 'transformer' && B.kind === 'transformer') {
        if (d < r.trf_to_trf_m - 1e-3) out.push({ level: 'error', msg: `Transformer ↔ transformer ${f1(d)} m < ${r.trf_to_trf_m} m`, ids: [A.id, B.id] });
        continue;
      }
      // battery ↔ buildings, substation, parking (NFPA 855 near exposures)
      const exp = pair.find((i) => EXPOSURE.has(i.kind));
      if (exp && bat) {
        if (d < r.exposure_m - 1e-3) out.push({ level: 'error', msg: `${bat.label} ${f1(d)} m from ${exp.label} < ${r.exposure_m} m (NFPA 855 exposure)`, ids: [bat.id, exp.id] });
      }
    }
  }
  return out;
}
