/**
 * Auto-layout — PURE.
 *
 * A layout is a FORMATION: the battery cells of one pattern arranged in
 * `rows × cols` (Aditya, 13.10.26: 20 units → 1 row of 20, 2 rows of 10,
 * 4 rows of 5 …; back-to-back patterns pair rows rear to rear). Each
 * formation is a single rectangle, so placing it is a search over grid
 * angle (plot edges first, then a 15° sweep) and position for the spot
 * nearest the point of connection where the whole rectangle sits inside
 * the usable area and clear of obstacles.
 */
import type { XY } from '../geo';
import { corners, insidePolygon, polyDistance, rotatePoint, type ORect } from '../rect';
import { product } from '../../data/catalog';
import type { RuleValues } from '../../data/rules';
import { buildCell, PATTERN_LABEL, ULTIMA_FOUNDATION_H, type Spacing } from './blocks';
import { DEFAULT_TRF, UNIT_MW, unitCap, envelope, mvaFor, placeSectionTransformers, splitFeeders, stripGroups, type Feeder, type TrfSettings } from './transformers';
import type { Cell, CellItem, Item, LayoutOption, PatternId } from './types';

export interface PackInput {
  usable: XY[]; // outer ring, local metres
  obstacles: { poly: XY[]; clear: number }[];
  poc: XY;
  pattern: PatternId;
  rules: RuleValues;
  batteriesNeeded: number;
  cabinetKey?: string;
  groupSize?: number;
  withServices: boolean;
  spacing?: Spacing;
  trf?: TrfSettings;
  /** MW per feeder needing a step-up transformer (PCS 2.5; 800 V cabinet group); 0 = LT connection, none. */
  feederMw?: number;
}

interface Slot {
  x: number; // cell centre, formation frame (origin = formation centre)
  y: number;
  flip: boolean;
}

interface Formation {
  rows: number;
  cols: number;
  W: number;
  H: number;
  slots: Slot[];
  roads: { y0: number; y1: number }[];
}

const DEG = Math.PI / 180;

/**
 * Aditya, 15.10.26: never a road between two racks of containers — one road around the
 * whole system only. Margin each side of the equipment block = gap + road width.
 */
const ringMargin = (r: RuleValues, road: number) => (r.perimeter_road_gap_m ?? 2) + road;

/** Four road strips framing a W×H equipment block centred on `centre` (formation frame at `angle`). */
function perimeterRoad(centre: XY, W: number, H: number, angle: number, road: number, r: RuleValues): Item[] {
  const g = r.perimeter_road_gap_m ?? 2;
  const ox = W / 2 + g + road / 2;
  const oy = H / 2 + g + road / 2;
  const strips: [string, number, number, number, number][] = [
    ['S', 0, -oy, W + 2 * (g + road), road],
    ['N', 0, oy, W + 2 * (g + road), road],
    ['W', -ox, 0, road, H + 2 * g],
    ['E', ox, 0, road, H + 2 * g],
  ];
  return strips.map(([side, x, y, l, w]) => {
    const p = rotatePoint([x, y], [0, 0], angle);
    return {
      id: `ROAD-${side}`, kind: 'road', label: `Perimeter road ${road} m`, group: 'ROAD-RING',
      cx: centre[0] + p[0], cy: centre[1] + p[1], l, w, h: 0.05, base: 0, rot: angle, generated: true,
    } as Item;
  });
}

/** Row counts worth offering for n cells: every divisor plus near-even 2–4 row splits. */
export function rowChoices(n: number, mirrored: boolean): number[] {
  const set = new Set<number>();
  for (let r = 1; r <= n; r++) if (n % r === 0) set.add(r);
  for (const r of [2, 3, 4]) if (r <= n) set.add(r);
  return [...set]
    .filter((r) => (mirrored ? r % 2 === 0 : true))
    .filter((r) => n - (r - 1) * Math.ceil(n / r) >= 1) // no empty last row
    .sort((a, b) => a - b);
}

export function formation(cell: Cell, nCells: number, rows: number): Formation {
  const cols = Math.ceil(nCells / rows);
  const W = cols * cell.w + (cols - 1) * cell.gapX;
  const roads: { y0: number; y1: number }[] = [];
  const rowOrder: { y: number; flip: boolean }[] = [];
  let y = 0;
  if (cell.mirrorPairs) {
    for (let p = 0; p < rows / 2; p++) {
      roads.push({ y0: y + cell.frontGap - cell.road, y1: y + cell.frontGap });
      y += cell.frontGap;
      rowOrder.push({ y, flip: false });
      y += cell.d + cell.pairGap;
      rowOrder.push({ y, flip: true });
      y += cell.d;
    }
    roads.push({ y0: y, y1: y + cell.road }); // the top row faces up onto its own road
    y += cell.road;
  } else {
    for (let r = 0; r < rows; r++) {
      roads.push({ y0: y + cell.frontGap - cell.road, y1: y + cell.frontGap });
      y += cell.frontGap;
      rowOrder.push({ y, flip: false });
      y += cell.d;
    }
  }
  const raw: Slot[] = [];
  let placed = 0;
  for (const row of rowOrder)
    for (let c = 0; c < cols && placed < nCells; c++, placed++)
      raw.push({ x: c * (cell.w + cell.gapX) + cell.w / 2, y: row.y + cell.d / 2, flip: row.flip });
  const H = y;
  return {
    rows,
    cols,
    W,
    H,
    slots: raw.map((s) => ({ ...s, x: s.x - W / 2, y: s.y - H / 2 })),
    roads: roads.map((r) => ({ y0: r.y0 - H / 2, y1: r.y1 - H / 2 })),
  };
}

/** Grid angles square to the four longest plot edges (and their perpendiculars). */
function edgeAngles(ring: XY[]): number[] {
  const edges = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return { len: Math.hypot(q[0] - p[0], q[1] - p[1]), a: (((Math.atan2(q[1] - p[1], q[0] - p[0]) / DEG) % 180) + 180) % 180 };
  });
  edges.sort((a, b) => b.len - a.len);
  const out: number[] = [];
  for (const e of edges.slice(0, 4))
    for (const a of [e.a, (e.a + 90) % 180]) if (!out.some((o) => Math.abs(o - a) < 1)) out.push(Math.round(a * 10) / 10);
  return out;
}

/** Nearest-to-POC centre where a W×H rectangle at `angle` fits. */
/** `anchors` (formation-local points, e.g. transformers) are what should sit nearest the POC. */
function placeRect(input: PackInput, W: number, H: number, angle: number, step: number, anchors: XY[] = [[0, 0]]): { c: XY; d: number } | null {
  const ring = input.usable.map((p) => rotatePoint(p, [0, 0], -angle));
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) + W / 2, Math.max(...xs) - W / 2, Math.min(...ys) + H / 2, Math.max(...ys) - H / 2];
  if (x0 > x1 || y0 > y1) return null;
  const poc = rotatePoint(input.poc, [0, 0], -angle);
  const spots: XY[] = [];
  for (let x = x0; x <= x1 + 1e-6; x += step) for (let y = y0; y <= y1 + 1e-6; y += step) spots.push([x, y]);
  const dist = (p: XY) => Math.min(...anchors.map((a) => Math.hypot(p[0] + a[0] - poc[0], p[1] + a[1] - poc[1])));
  const scored = spots.map((p) => ({ p, d: dist(p) })).sort((a, b) => a.d - b.d);
  for (const { p: s, d } of scored) {
    const c = rotatePoint(s, [0, 0], angle);
    const poly = corners({ cx: c[0], cy: c[1], l: W, w: H, rot: angle });
    if (!insidePolygon(poly, input.usable)) continue;
    if (input.obstacles.some((o) => polyDistance(poly, o.poly) < o.clear)) continue;
    return { c, d };
  }
  return null;
}

function placeCellItems(cell: Cell, s: Slot, centre: XY, angle: number, blockId: string, keepBatteries: number): Item[] {
  const items: Item[] = [];
  let b = 0;
  cell.items.forEach((ci: CellItem, i) => {
    if (ci.battery && b++ >= keepBatteries) return;
    const lx = (ci.x0 + ci.x1) / 2 - cell.w / 2;
    let ly = (ci.y0 + ci.y1) / 2 - cell.d / 2;
    let front = ci.front;
    if (s.flip) {
      ly = -ly;
      if (front) front = [front[0], -front[1]];
    }
    const p = rotatePoint([s.x + lx, s.y + ly], [0, 0], angle);
    items.push({
      id: `${blockId}-${i}`,
      kind: ci.kind,
      product: ci.product,
      label: ci.label,
      group: blockId,
      cx: centre[0] + p[0],
      cy: centre[1] + p[1],
      l: ci.x1 - ci.x0,
      w: ci.y1 - ci.y0,
      h: ci.h,
      base: ci.base,
      rot: angle,
      frontDeg: front ? (Math.atan2(front[1], front[0]) / DEG + angle + 360) % 360 : undefined,
      generated: true,
    });
  });
  return items;
}

function servicesRect(angle: number, at: XY): { items: Item[]; rect: ORect } {
  const M = product('mcr');
  const R = product('rmu_33kv');
  const w = M.l + 1.5 + R.l;
  const d = M.w;
  const local: [Item['kind'], string, string, number, number, number, number, number][] = [
    ['mcr', 'mcr', 'MCR / SCADA room', 0, 0, M.l, M.w, M.h],
    ['rmu', 'rmu_33kv', '33 kV RMU (point of connection)', M.l + 1.5, 0, R.l, R.w, R.h],
  ];
  const items = local.map(([kind, key, label, x0, y0, l, wd, h], i) => {
    const p = rotatePoint([x0 + l / 2 - w / 2, y0 + wd / 2 - d / 2], [0, 0], angle);
    return { id: `SVC-${i}`, kind, product: key, label, group: 'SVC', cx: at[0] + p[0], cy: at[1] + p[1], l, w: wd, h, base: 0.3, rot: angle, generated: true } as Item;
  });
  return { items, rect: { cx: at[0], cy: at[1], l: w, w: d, rot: angle } };
}

function placeServices(input: PackInput, items: Item[], angle: number): Item[] {
  const polys = items.map((i) => corners(i)); // roads included: services sit outside the perimeter road
  const probe = servicesRect(angle, [0, 0]).rect;
  const ring = input.usable.map((p) => rotatePoint(p, [0, 0], -angle));
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const poc = rotatePoint(input.poc, [0, 0], -angle);
  const spots: XY[] = [];
  for (let x = Math.min(...xs) + probe.l / 2; x <= Math.max(...xs) - probe.l / 2; x += 2)
    for (let y = Math.min(...ys) + probe.w / 2; y <= Math.max(...ys) - probe.w / 2; y += 2) spots.push([x, y]);
  spots.sort((a, b) => Math.hypot(a[0] - poc[0], a[1] - poc[1]) - Math.hypot(b[0] - poc[0], b[1] - poc[1]));
  for (const s of spots) {
    const svc = servicesRect(angle, rotatePoint(s, [0, 0], angle));
    const poly = corners(svc.rect);
    if (!insidePolygon(poly, input.usable)) continue;
    if (polys.some((q) => polyDistance(poly, q) < input.rules.exposure_m)) continue;
    if (input.obstacles.some((o) => polyDistance(poly, o.poly) < o.clear)) continue;
    return svc.items;
  }
  return [];
}

/** Aqua 8: MW of one cabinet group (feederMw is per cabinet there). */
function groupMw(items: Item[], group: string, perCabinetMw: number): number {
  return items.filter((i) => i.group === group && i.kind === 'battery').length * perCabinetMw;
}

function buildOption(cell: Cell, input: PackInput, f: Formation, centre: XY | null, angle: number): LayoutOption {
  const items: Item[] = [];
  let trfMissing = false;
  if (centre) {
    let left = input.batteriesNeeded;
    f.slots.forEach((s, i) => {
      const keep = Math.min(cell.batteries, left);
      left -= keep;
      items.push(...placeCellItems(cell, s, centre, angle, `B${i + 1}`, keep));
    });
    items.push(...perimeterRoad(centre, f.W, f.H, angle, cell.road, input.rules));
    // shared step-up transformers (one per ≤ 7 PCS), then MCR / RMU / aux
    if (input.feederMw) {
      const feederKind = items.some((i) => i.kind === 'pcs') ? 'pcs' : 'lt_panel';
      const feeders: Feeder[] = items
        .filter((i) => i.kind === feederKind)
        .map((i) => ({ id: i.id, mw: feederKind === 'pcs' ? input.feederMw! : groupMw(items, i.group!, input.feederMw!), at: [i.cx, i.cy] }));
      const trf = input.trf ?? DEFAULT_TRF;
      const groups = stripGroups(feeders, trf, angle);
      const placedT = placeSectionTransformers(groups, trf, input.rules, angle, input.usable, input.obstacles, items, input.cabinetKey ? 0 : auxSize(groups[0]?.length ?? 0).l);
      if (placedT.length < groups.length) trfMissing = true;
      items.push(...placedT);
    }
    if (input.withServices) items.push(...placeServices(input, items, angle));
  }
  // number sections left to right, bottom to top, so neighbours get neighbouring numbers
  const tOrder = items.filter((i) => i.kind === 'transformer').map((t) => {
    const ss = (t.serves ?? []).map((id) => items.find((i) => i.id === id)!).filter(Boolean);
    const q = rotatePoint([ss.reduce((a, i) => a + i.cx, 0) / (ss.length || 1), ss.reduce((a, i) => a + i.cy, 0) / (ss.length || 1)], [0, 0], -angle);
    return { t, q };
  }).sort((a, b) => a.q[0] - b.q[0] || a.q[1] - b.q[1]);
  tOrder.forEach(({ t }, k) => Object.assign(t, { id: `TRF-${k + 1}`, group: `TRF-${k + 1}`, label: t.label.replace(/^TRF-\d+/, `TRF-${k + 1}`) }));
  items.sort((a, b) => (a.kind === 'transformer' && b.kind === 'transformer' ? tOrder.findIndex((x) => x.t === a) - tOrder.findIndex((x) => x.t === b) : 0));
  const sectioned = assignSections(items, unitCap(input.trf ?? DEFAULT_TRF));
  items.splice(0, items.length, ...sectioned);
  const batteries = items.filter((i) => i.kind === 'battery').length;
  const rowsTxt = f.rows === 1 ? `1 row of ${f.cols}` : `${f.rows} rows × ${f.cols}`;
  return {
    id: `${input.pattern}|${f.rows}`,
    pattern: input.pattern,
    label: `${PATTERN_LABEL[input.pattern]} · ${rowsTxt}`,
    rows: f.rows,
    cols: f.cols,
    angle,
    items,
    // an arrangement only fits if its step-up transformers found room too
    fits: !!centre && batteries >= input.batteriesNeeded && !trfMissing,
    stats: {
      batteries,
      needed: input.batteriesNeeded,
      pcs: items.filter((i) => i.kind === 'pcs').length,
      transformers: items.filter((i) => i.kind === 'transformer').length,
      footprintM2: f.W * f.H,
      dcProxyM: 0,
    },
  };
}

/**
 * Sections = one transformer's worth of blocks (≤ maxUnits PCS). Every block, its PCS and its
 * transformer get the same `section` number; LT-connected cabinets are chunked 7 groups at a time.
 */
export function assignSections(items: Item[], maxUnits: number): Item[] {
  const sec = new Map<string, number>(); // block group → section
  const trfs = items.filter((i) => i.kind === 'transformer' && i.serves?.length);
  trfs.forEach((t, k) => {
    for (const id of t.serves!) {
      const g = items.find((i) => i.id === id)?.group;
      if (g) sec.set(g, k + 1);
    }
    sec.set(t.group ?? t.id, k + 1);
  });
  if (!trfs.length) {
    const groups = [...new Set(items.filter((i) => i.kind === 'battery').map((i) => i.group!))];
    groups.forEach((g, k) => sec.set(g, Math.floor(k / maxUnits) + 1));
  }
  return items.map((i) => (i.group && sec.has(i.group) ? { ...i, section: sec.get(i.group) } : i));
}

/**
 * Face-to-face sections (Aditya's reference sketch, 13.10.26): each section is two rows of PCS
 * blocks whose PCS fronts face a shared corridor; the section's transformer sits in the middle of
 * that corridor (≥ trf_to_battery_m from every container), with the access road running down the
 * corridor on both sides of it. Sections tile in a grid; rear ends of stacked sections are
 * back to back. The grid is placed so a transformer is as close as possible to the substation.
 */
function packSections(input: PackInput): LayoutOption[] {
  const cell = buildCell(input.pattern, input.rules, input.cabinetKey, input.groupSize, input.spacing);
  const trfS = input.trf ?? DEFAULT_TRF;
  const nCells = Math.ceil(input.batteriesNeeded / cell.batteries); // one PCS per cell
  const sizes = splitFeeders(nCells, unitCap(trfS));
  const S = sizes.length;
  const P = product('pcs_hv_2500');
  const yB = P.w + input.rules.battery_to_pcs_m; // container front behind the cell front
  const env = (k: number) => envelope(mvaFor(k * (input.feederMw ?? UNIT_MW), trfS));
  const maxCols = Math.max(...sizes.map((k) => Math.ceil(k / 2)));
  const Tw = Math.max(...sizes.map((k) => env(k).w));
  // the corridor must hold the main transformer with its auxiliary transformer beside it
  // (11.11.26: sections of at most 4 PCS are narrower than the old 7-PCS sections)
  const Tl = Math.max(...sizes.map((k) => env(k).l));
  const auxL = input.withServices || !input.cabinetKey ? auxSize(Math.max(...sizes) * cell.batteries).l : 0;
  const needW = Tl + 2 * (input.rules.trf_to_trf_m + auxL) + 1;
  const secW = Math.max(maxCols * cell.w + (maxCols - 1) * cell.gapX, needW);
  const corridor = Math.max(2 * input.rules.trf_to_battery_m + Tw - 2 * yB, cell.road + 2);
  const secH = 2 * cell.d + corridor;
  const gapX = cell.gapX;
  const gapY = cell.pairGap;

  return rowChoices(S, false).map((sr) => {
    const sc = Math.ceil(S / sr);
    const W = sc * secW + (sc - 1) * gapX;
    const H = sr * secH + (sr - 1) * gapY;
    const centres: XY[] = sizes.map((_, k) => {
      const r = Math.floor(k / sc);
      const c = k % sc;
      return [-W / 2 + secW / 2 + c * (secW + gapX), -H / 2 + secH / 2 + r * (secH + gapY)];
    });
    const step = Math.max(1, Math.min(4, Math.min(W, H) / 6));
    const edge = edgeAngles(input.usable);
    const sweep = Array.from({ length: 12 }, (_, i) => i * 15).filter((a) => !edge.some((e) => Math.abs(e - a) < 1));
    const m = ringMargin(input.rules, cell.road);
    let best = null as { c: XY; d: number; angle: number } | null;
    for (const angles of [edge, sweep]) {
      for (const angle of angles) {
        const hit = placeRect(input, W + 2 * m, H + 2 * m, angle, step, centres);
        if (hit && (!best || hit.d < best.d)) best = { ...hit, angle };
      }
      if (best) break;
    }
    const items: Item[] = [];
    const angle = best?.angle ?? 0;
    if (best) {
      const at = (p: XY): XY => {
        const q = rotatePoint(p, [0, 0], angle);
        return [best!.c[0] + q[0], best!.c[1] + q[1]];
      };
      let left = input.batteriesNeeded;
      let blockNo = 0;
      sizes.forEach((k, si) => {
        const [sx, sy] = centres[si]!;
        const nb = Math.ceil(k / 2);
        const nt = k - nb;
        const pitch = cell.w + gapX;
        const pcsIds: string[] = [];
        const row = (n: number, y: number, flip: boolean) => {
          const x0 = sx - ((n - 1) * pitch) / 2;
          for (let c = 0; c < n; c++) {
            const keep = Math.min(cell.batteries, left);
            left -= keep;
            const id = `B${++blockNo}`;
            const its = placeCellItems(cell, { x: x0 + c * pitch, y, flip }, best!.c, angle, id, keep);
            its.forEach((i) => (i.section = si + 1));
            pcsIds.push(...its.filter((i) => i.kind === 'pcs').map((i) => i.id));
            items.push(...its);
          }
        };
        row(nb, sy - corridor / 2 - cell.d / 2, true); // lower row, PCS facing up into the corridor
        row(nt, sy + corridor / 2 + cell.d / 2, false); // upper row, PCS facing down
        // the section transformer in the middle of the corridor
        const mw = k * (input.feederMw ?? UNIT_MW);
        const mva = mvaFor(mw, trfS);
        const e = envelope(mva);
        const [tx, ty] = at([sx, sy]);
        items.push({
          id: `TRF-${si + 1}`, kind: 'transformer', product: 'trf_3mva', group: `TRF-${si + 1}`, section: si + 1,
          label: `TRF-${si + 1} · ${mva} MVA (Section ${si + 1}: ${k} PCS · ${mw.toFixed(1)} MW)`,
          cx: tx, cy: ty, l: e.l, w: e.w, h: e.h, base: 0.1, rot: angle, generated: true, mva, serves: pcsIds,
        });
      });
      items.push(...perimeterRoad(best.c, W, H, angle, cell.road, input.rules));
      if (input.withServices) items.push(...placeServices(input, items, angle));
    }
    const batteries = items.filter((i) => i.kind === 'battery').length;
    return {
      id: `${input.pattern}|${sr}`,
      pattern: input.pattern,
      recommended: true,
      label: `${PATTERN_LABEL[input.pattern]} · ${S} section${S > 1 ? 's' : ''}${sr > 1 ? ` in ${sr} rows` : ''}`,
      rows: sr,
      cols: sc,
      angle,
      items,
      fits: !!best && batteries >= input.batteriesNeeded,
      stats: {
        batteries,
        needed: input.batteriesNeeded,
        pcs: items.filter((i) => i.kind === 'pcs').length,
        transformers: items.filter((i) => i.kind === 'transformer').length,
        footprintM2: W * H,
        dcProxyM: 0,
      },
    };
  });
}

/**
 * PCS-on-plinth sections (Aditya, 15.10.26, from site photo + sketch): up to 4 containers side
 * by side, their 4 PCS in a row on one shared raised plinth at the fan ends, and the section
 * transformer straight ahead of the plinth. Sections of 4 keep LV cables short. Section rows
 * are paired so transformers face transformers and container rears face container rears.
 */
export const PLINTH_UNITS = 4;
const PLINTH_H = 0.6; // indicative pedestal height (visual only)
const PLINTH_MARGIN = 0.5; // plinth edge beyond the PCS footprints

function packPlinth(input: PackInput): LayoutOption[] {
  const r = input.rules;
  const trfS = input.trf ?? DEFAULT_TRF;
  const U = product('ultima_350');
  const P = product('pcs_hv_2500');
  const sp = input.spacing ?? { unit: r.battery_gap_container_m, b2b: r.battery_gap_container_m };
  const road = r.road_container_width_m;
  const nCells = input.batteriesNeeded; // 1:1: one container per PCS
  const sizes = splitFeeders(nCells, Math.min(PLINTH_UNITS, unitCap(trfS)));
  const S = sizes.length;
  const env = (k: number) => envelope(mvaFor(k * (input.feederMw ?? UNIT_MW), trfS));
  const Tw = Math.max(...sizes.map((k) => env(k).w));
  const Tl = Math.max(...sizes.map((k) => env(k).l));
  const yB = P.w + r.battery_to_pcs_m; // container fan end behind the PCS front
  // transformer ↔ container ≥ trf_to_battery_m; never closer than 1.5 m to the plinth
  const gapT = Math.max(r.trf_to_battery_m - yB, PLINTH_MARGIN + 1.5);
  const maxK = Math.max(...sizes);
  const secW = Math.max(maxK * U.w + (maxK - 1) * sp.unit, Tl + 1);
  const secD = Tw + gapT + yB + U.l; // transformer at y = 0 … Tw, containers at the far end
  const pairGap = r.trf_to_trf_m; // between rows whose transformers face each other

  return rowChoices(S, false).map((sr) => {
    const sc = Math.ceil(S / sr);
    const W = sc * secW + (sc - 1) * sp.unit;
    // row r: flipped on even rows (transformer on top) so rows 0|1 face transformer to transformer
    const rowY: number[] = [];
    let y = 0;
    for (let k = 0; k < sr; k++) {
      if (k > 0) y += k % 2 === 1 ? pairGap : sp.b2b;
      rowY.push(y);
      y += secD;
    }
    const H = y;
    const centres: XY[] = sizes.map((_, k) => [-W / 2 + secW / 2 + (k % sc) * (secW + sp.unit), -H / 2 + rowY[Math.floor(k / sc)]! + secD / 2]);
    const trfAt = sizes.map((_, k): XY => {
      const flip = Math.floor(k / sc) % 2 === 0;
      const c = centres[k]!;
      return [c[0], c[1] + (flip ? secD / 2 - Tw / 2 : -secD / 2 + Tw / 2)];
    });
    const step = Math.max(1, Math.min(4, Math.min(W, H) / 6));
    const edge = edgeAngles(input.usable);
    const sweep = Array.from({ length: 12 }, (_, i) => i * 15).filter((a) => !edge.some((e) => Math.abs(e - a) < 1));
    const m = ringMargin(r, road);
    let best = null as { c: XY; d: number; angle: number } | null;
    for (const angles of [edge, sweep]) {
      for (const angle of angles) {
        const hit = placeRect(input, W + 2 * m, H + 2 * m, angle, step, trfAt);
        if (hit && (!best || hit.d < best.d)) best = { ...hit, angle };
      }
      if (best) break;
    }
    const items: Item[] = [];
    const angle = best?.angle ?? 0;
    if (best) {
      const at = (p: XY): XY => {
        const q = rotatePoint(p, [0, 0], angle);
        return [best!.c[0] + q[0], best!.c[1] + q[1]];
      };
      let blockNo = 0;
      sizes.forEach((k, si) => {
        const flip = Math.floor(si / sc) % 2 === 0;
        const [sx, sy] = centres[si]!;
        // section-local y (0 = transformer edge) → formation y
        const Y = (ly: number) => (flip ? sy + secD / 2 - ly : sy - secD / 2 + ly);
        const sec = si + 1;
        const pitch = U.w + sp.unit;
        const x0 = sx - ((k - 1) * pitch) / 2;
        const pcsY0 = Tw + gapT; // PCS front edge
        const pcsIds: string[] = [];
        const frontDeg = ((flip ? 90 : -90) + angle + 360) % 360; // fan end faces the PCS / transformer side
        for (let c = 0; c < k; c++) {
          const id = `B${++blockNo}`;
          const x = x0 + c * pitch;
          const pc = at([x, Y(pcsY0 + P.w / 2)]);
          const bc = at([x, Y(pcsY0 + yB + U.l / 2)]);
          items.push(
            { id: `${id}-0`, kind: 'pcs', product: 'pcs_hv_2500', label: 'PCSHV 2500', group: id, section: sec,
              cx: pc[0], cy: pc[1], l: P.l, w: P.w, h: P.h, base: PLINTH_H, rot: angle, generated: true },
            { id: `${id}-1`, kind: 'battery', product: 'ultima_350', label: 'Ultima 350', group: id, section: sec,
              cx: bc[0], cy: bc[1], l: U.w, w: U.l, h: U.h, base: ULTIMA_FOUNDATION_H, rot: angle, frontDeg, generated: true },
          );
          pcsIds.push(`${id}-0`);
        }
        // shared plinth under the PCS row
        const plW = (k - 1) * pitch + P.l + 2 * PLINTH_MARGIN;
        const plC = at([sx, Y(pcsY0 + P.w / 2)]);
        items.push({ id: `PL-${sec}`, kind: 'plinth', label: `Section ${sec} PCS plinth`, section: sec,
          cx: plC[0], cy: plC[1], l: plW, w: P.w + 2 * PLINTH_MARGIN, h: PLINTH_H, base: 0, rot: angle, generated: true });
        // the section transformer straight ahead of the plinth
        const mw = k * (input.feederMw ?? UNIT_MW);
        const mva = mvaFor(mw, trfS);
        const e = envelope(mva);
        const tc = at([sx, Y(Tw / 2)]);
        items.push({
          id: `TRF-${sec}`, kind: 'transformer', product: 'trf_3mva', group: `TRF-${sec}`, section: sec,
          label: `TRF-${sec} · ${mva} MVA (Section ${sec}: ${k} PCS · ${mw.toFixed(1)} MW)`,
          cx: tc[0], cy: tc[1], l: e.l, w: e.w, h: e.h, base: 0.1, rot: angle, generated: true, mva, serves: pcsIds,
        });
      });
      items.push(...perimeterRoad(best.c, W, H, angle, road, r));
      if (input.withServices) items.push(...placeServices(input, items, angle));
    }
    const batteries = items.filter((i) => i.kind === 'battery').length;
    return {
      id: `${input.pattern}|${sr}`,
      pattern: input.pattern,
      label: `${PATTERN_LABEL[input.pattern]} · ${S} section${S > 1 ? 's' : ''}${sr > 1 ? ` in ${sr} rows` : ''}`,
      rows: sr,
      cols: sc,
      angle,
      items,
      fits: !!best && batteries >= input.batteriesNeeded,
      stats: {
        batteries,
        needed: input.batteriesNeeded,
        pcs: items.filter((i) => i.kind === 'pcs').length,
        transformers: items.filter((i) => i.kind === 'transformer').length,
        footprintM2: W * H,
        dcProxyM: 0,
      },
    };
  });
}

/**
 * Auxiliary supply (Aditya, 15.10.26): one small auxiliary transformer per section, fed from the
 * section's main transformer, supplying every container in that section, rated 50 kW per container.
 */
/** Aditya, 15.10.26: 50 kW of auxiliary transformer per container (× 4 or × 6/7 per section). */
export const AUX_KW_PER_CONTAINER = 50;

/** Indicative footprint of a section's auxiliary transformer (scaled from the 100 kVA envelope). */
export function auxSize(containers: number) {
  const A = product('trf_aux_100kva');
  const kw = containers * AUX_KW_PER_CONTAINER;
  const k = Math.cbrt(Math.max(kw, 50) / 100);
  return { l: A.l * k, w: A.w * k, h: A.h * Math.max(1, k), kw };
}

/**
 * One auxiliary transformer per section, right beside the section's main transformer (either end,
 * then either side); returns null for a section where none of those spots is clear.
 */
function addAuxTransformers(items: Item[], input: PackInput, angle: number): Item[] | null {
  const out = [...items];
  const r = input.rules;
  for (const t of items.filter((i) => i.kind === 'transformer' && i.section)) {
    const bats = items.filter((i) => i.kind === 'battery' && i.section === t.section);
    if (!bats.length) continue;
    const a = auxSize(bats.length);
    const gap = r.trf_to_trf_m;
    const cand: XY[] = [
      [t.l / 2 + gap + a.l / 2, 0], [-(t.l / 2 + gap + a.l / 2), 0],
      [0, t.w / 2 + gap + a.w / 2], [0, -(t.w / 2 + gap + a.w / 2)],
    ];
    const ok = (c: XY) => {
      const poly = corners({ cx: c[0], cy: c[1], l: a.l, w: a.w, rot: angle });
      if (!insidePolygon(poly, input.usable)) return false;
      return out.every((i) => {
        if (i === t) return true;
        const need = i.kind === 'battery' ? r.trf_to_battery_m : i.kind === 'road' ? 0.5 : i.kind === 'transformer' || i.kind === 'aux_transformer' ? gap : 1.5;
        return polyDistance(poly, corners(i)) >= need - 1e-6;
      }) && input.obstacles.every((o) => polyDistance(poly, o.poly) >= o.clear);
    };
    const at = cand.map((d) => rotatePoint(d, [0, 0], t.rot)).map((d): XY => [t.cx + d[0], t.cy + d[1]]).find(ok);
    if (!at) return null;
    out.push({
      id: `AUX-${t.section}`, kind: 'aux_transformer', product: 'trf_aux_100kva', group: `AUX-${t.section}`, section: t.section,
      label: `AUX-${t.section} · ${a.kw} kW aux transformer (Section ${t.section}: ${bats.length} × ${AUX_KW_PER_CONTAINER} kW)`,
      cx: at[0], cy: at[1], l: a.l, w: a.w, h: a.h, base: 0.1, rot: angle, generated: true, serves: bats.map((b) => b.id),
    });
  }
  return out;
}

/** One option per row split of this pattern; splits that cannot fit come back with fits = false. */
export function pack(input: PackInput): LayoutOption[] {
  const opts = packPattern(input);
  if (input.cabinetKey) return opts; // cabinets carry their own auxiliaries
  return opts.map((o) => {
    if (!o.items.length) return o;
    const items = addAuxTransformers(o.items, input, o.angle);
    return items ? { ...o, items } : { ...o, fits: false }; // a section without room for its aux transformer does not fit
  });
}

function packPattern(input: PackInput): LayoutOption[] {
  if (input.pattern.endsWith('-f2f')) return packSections(input);
  if (input.pattern === 'u11-plinth') return packPlinth(input);
  const cell = buildCell(input.pattern, input.rules, input.cabinetKey, input.groupSize, input.spacing);
  const nCells = Math.ceil(input.batteriesNeeded / cell.batteries);
  const edge = edgeAngles(input.usable);
  const sweep = Array.from({ length: 12 }, (_, i) => i * 15).filter((a) => !edge.some((e) => Math.abs(e - a) < 1));
  return rowChoices(nCells, cell.mirrorPairs).map((rows) => {
    const f = formation(cell, nCells, rows);
    const step = Math.max(1, Math.min(4, Math.min(f.W, f.H) / 6));
    const m = ringMargin(input.rules, cell.road);
    let best = null as { c: XY; d: number; angle: number } | null;
    for (const angles of [edge, sweep]) {
      for (const angle of angles) {
        const hit = placeRect(input, f.W + 2 * m, f.H + 2 * m, angle, step);
        if (hit && (!best || hit.d < best.d)) best = { ...hit, angle };
      }
      if (best) break; // prefer layouts square to the plot edges
    }
    return buildOption(cell, input, f, best?.c ?? null, best?.angle ?? 0);
  });
}

/**
 * Most batteries of this product the plot can hold (Aditya, 15.10.26: drawing the boundary
 * should offer the maximum Ultima count by default). Binary search per pattern on
 * "some arrangement fits with every rule applied"; capped at `cap` units.
 */
export function maxFit(base: Omit<PackInput, 'batteriesNeeded' | 'pattern'>, patterns: PatternId[], cap = 400): { n: number; pattern: PatternId | null; capped: boolean } {
  // fitting depends on the batteries only: skip services and aux transformers while searching
  const fits = (pattern: PatternId, n: number) => pack({ ...base, withServices: false, pattern, batteriesNeeded: n }).some((o) => o.fits);
  let best = { n: 0, pattern: null as PatternId | null };
  for (const pattern of patterns) {
    let lo = best.n; // anything at or below the best so far is not interesting
    if (lo > 0 && !fits(pattern, lo + 1)) continue;
    let hi = cap + 1;
    if (fits(pattern, cap)) {
      best = { n: cap, pattern };
      break;
    }
    // invariant: fits(lo) (or lo = best.n), !fits(hi)
    if (lo === 0 && !fits(pattern, 1)) continue;
    if (lo === 0) lo = 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (fits(pattern, mid)) lo = mid;
      else hi = mid;
    }
    if (lo > best.n) best = { n: lo, pattern };
  }
  return { ...best, capped: best.n >= cap };
}
