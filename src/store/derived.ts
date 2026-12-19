/** Derived values — recomputed from the store, never stored. */
import { useMemo } from 'react';
import type { Polygon, MultiPolygon, Feature } from 'geojson';
import { product } from '../data/catalog';
import { areaM2, centroidLngLat, perimeterM, toLocal, type LngLat, type XY } from '../engine/geo';
import { checkLayout } from '../engine/layout/checks';
import { patternsFor } from '../engine/layout/blocks';
import { maxFit, pack } from '../engine/layout/packer';
import { UNIT_MW } from '../engine/layout/transformers';
import type { Item, LayoutOption, PatternId } from '../engine/layout/types';
import { corners } from '../engine/rect';
import { sizeFleet, usableFactor, type Basis } from '../engine/sizing';
import { featureAreaM2, insetBoundary } from '../engine/usable';
import { useProject } from './project';
import { routeCables } from '../engine/cables';
import { isAqua4, maxFitAqua4, packAqua4 } from '../engine/layout/aqua';

export function useSite() {
  const boundary = useProject((s) => s.boundary);
  const closed = useProject((s) => s.boundaryClosed);
  const setback = useProject((s) => s.rules.boundary_setback_m);
  return useMemo(() => {
    if (!closed || boundary.length < 3) return { closed: false, areaM2: 0, perimeterM: 0, usable: null, usableM2: 0 };
    const usable = insetBoundary(boundary, setback);
    return { closed: true, areaM2: areaM2(boundary), perimeterM: perimeterM(boundary), usable, usableM2: featureAreaM2(usable) };
  }, [boundary, closed, setback]);
}

export function useSizing() {
  const skuKey = useProject((s) => s.skuKey);
  const requiredMwh = useProject((s) => s.requiredMwh);
  const powerMw = useProject((s) => s.powerMw);
  const basis = useProject((s) => s.basis);
  const coupling = useProject((s) => s.coupling);
  return useMemo(() => {
    const p = product(skuKey);
    try {
      return { product: p, fleet: sizeFleet(p, { requiredMwh, basis, powerMw }, coupling), error: null };
    } catch (e) {
      return { product: p, fleet: null, error: (e as Error).message };
    }
  }, [skuKey, requiredMwh, powerMw, basis, coupling]);
}

/** Largest outer ring of the usable area, in the local frame of `origin`. */
export function usableRing(usable: Feature<Polygon | MultiPolygon> | null, origin: LngLat): XY[] | null {
  if (!usable) return null;
  const polys = usable.geometry.type === 'Polygon' ? [usable.geometry.coordinates] : usable.geometry.coordinates;
  let best: XY[] | null = null;
  let bestA = 0;
  for (const rings of polys) {
    const ring = (rings[0]!.slice(0, -1) as LngLat[]).map((p) => toLocal(p, origin));
    const a = Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    if (a > bestA) { bestA = a; best = ring; }
  }
  return best;
}

/**
 * Items as of the last drop: frozen while a drag is in progress, so panels and
 * clearance checks run once per move instead of on every mouse event.
 */
let settled: Item[] = [];
export const useSettledItems = () => useProject((s) => (s.dragging ? settled : (settled = s.items)));

// one shared result for every component that shows findings
let memo: { key: unknown[]; out: ReturnType<typeof checkLayout> } | null = null;

export function useChecks() {
  const items = useSettledItems();
  const origin = useProject((s) => s.origin);
  const rules = useProject((s) => s.rules);
  const trf = useProject((s) => s.trf);
  const site = useSite();
  return useMemo(() => {
    if (!items.length || !origin) return [];
    const key = [items, origin, rules, trf, site.usable];
    if (memo && memo.key.every((k, i) => k === key[i])) return memo.out;
    memo = { key, out: checkLayout(items, usableRing(site.usable, origin), rules, trf) };
    return memo.out;
  }, [items, origin, rules, trf, site.usable]);
}

/** Plot context for the Aqua 4 engine. */
function aquaBase(usable: XY[], s: ReturnType<typeof useProject.getState>) {
  const manual = s.items.filter((i) => !i.generated);
  const obstacles = manual
    .filter((i) => ['zone', 'building', 'substation', 'parking'].includes(i.kind))
    .map((i) => ({ poly: corners(i), clear: i.kind === 'zone' ? i.offset ?? 0 : s.rules.exposure_m }));
  const sub = manual.find((i) => i.kind === 'substation');
  const poc: XY = sub ? [sub.cx, sub.cy] : [usable.reduce((a, q) => a + q[0], 0) / usable.length, usable.reduce((a, q) => a + q[1], 0) / usable.length];
  return { usable, obstacles, poc, rules: s.rules, topo: s.aquaTopo, conn: s.connection };
}

/** Run the packer for every pattern allowed by the battery choice. */
export function generateLayouts(): { options: LayoutOption[]; origin: LngLat; error?: string } {
  const s = useProject.getState();
  if (!s.boundaryClosed || s.boundary.length < 3) return { options: [], origin: [0, 0], error: 'Draw the plot boundary first.' };
  const origin = s.origin ?? centroidLngLat(s.boundary);
  const usable = usableRing(insetBoundary(s.boundary, s.rules.boundary_setback_m), origin);
  if (!usable) return { options: [], origin, error: 'The setback leaves no usable area.' };
  const p = product(s.skuKey);
  const fleet = sizeFleet(p, { requiredMwh: s.requiredMwh, basis: s.basis, powerMw: s.powerMw }, s.coupling);
  if (isAqua4(p.key)) {
    const o = packAqua4({ ...aquaBase(usable, s), n: fleet.units });
    if (!o.fits) return { options: [o], origin, error: `${fleet.units} Aqua 4 cabinets in this arrangement do not fit inside the usable area. Try another arrangement, fewer cabinets or a larger plot.` };
    return { options: [o], origin };
  }
  const manual = s.items.filter((i) => !i.generated);
  const obstacles = manual
    .filter((i) => ['zone', 'building', 'substation', 'parking'].includes(i.kind))
    .map((i) => ({ poly: corners(i), clear: i.kind === 'zone' ? i.offset ?? 0 : s.rules.exposure_m }));
  const sub = manual.find((i) => i.kind === 'substation');
  const poc: XY = sub ? [sub.cx, sub.cy] : [usable.reduce((a, q) => a + q[0], 0) / usable.length, usable.reduce((a, q) => a + q[1], 0) / usable.length];
  const options = patternsFor(p.family ?? 'Aqua', s.coupling)
    .flatMap((pattern) =>
      pack({
        usable, obstacles, poc, pattern, rules: s.rules, batteriesNeeded: fleet.units,
        cabinetKey: p.kind === 'cabinet' ? p.key : undefined, groupSize: s.groupSize, withServices: p.kind === 'container20',
        spacing: s.spacing ?? undefined,
        trf: s.trf,
        // what needs a step-up: each 2.5 MW PCS, or each 800 V cabinet; 415 V cabinets go to the LT panel
        feederMw: p.kind === 'container20' ? UNIT_MW : (p.ac_v ?? 0) >= 690 ? (p.power_kw ?? 0) / 1000 : 0,
      }),
    );
  if (!options.some((o) => o.fits)) return { options, origin, error: 'No arrangement fits inside the usable area as one block. Check the boundary, setback and obstacles.' };
  return { options, origin };
}

/** Cable routes for the settled layout (recomputed on drop, not during a drag). */
export function useCables() {
  const items = useSettledItems();
  const cable = useProject((s) => s.cable);
  return useMemo(() => routeCables(items, cable), [items, cable]);
}

export interface PlotMax {
  n: number; // Ultima containers
  pattern: PatternId | null;
  capped: boolean;
  product: string;
  nameplateMwh: number;
  deliveredMwh: number;
  requiredMwh: number; // value for the "Energy needed" input that sizes exactly n units
  alt: { n: number; pattern: PatternId | null; requiredMwh: number } | null; // more units in plain rows (messier topology)
}

/**
 * Most Ultima containers the drawn plot can hold with every spacing rule applied (Aditya,
 * 15.10.26). Existing substations / buildings / zones are respected as obstacles.
 */
export function plotMaximum(): PlotMax | null {
  const s = useProject.getState();
  if (!s.boundaryClosed || s.boundary.length < 3) return null;
  const origin = s.origin ?? centroidLngLat(s.boundary);
  const usable = usableRing(insetBoundary(s.boundary, s.rules.boundary_setback_m), origin);
  if (!usable) return null;
  if (isAqua4(s.skuKey)) {
    const P = product(s.skuKey);
    const n = maxFitAqua4(aquaBase(usable, s));
    const e = P.energy_mwh ?? 0;
    const per = e * usableFactor(s.basis, P);
    return {
      n, pattern: 'aqua-rows', capped: n >= 400, product: s.skuKey, alt: null,
      nameplateMwh: n * e, deliveredMwh: n * e * usableFactor('delivered', P), requiredMwh: Math.floor(n * per * 1e4) / 1e4,
    };
  }
  const key = product(s.skuKey).family === 'Ultima' ? s.skuKey : 'ultima_350';
  const p = product(key);
  const manual = s.items.filter((i) => !i.generated);
  const obstacles = manual
    .filter((i) => ['zone', 'building', 'substation', 'parking'].includes(i.kind))
    .map((i) => ({ poly: corners(i), clear: i.kind === 'zone' ? i.offset ?? 0 : s.rules.exposure_m }));
  const sub = manual.find((i) => i.kind === 'substation');
  const poc: XY = sub ? [sub.cx, sub.cy] : [usable.reduce((a, q) => a + q[0], 0) / usable.length, usable.reduce((a, q) => a + q[1], 0) / usable.length];
  const base = { usable, obstacles, poc, rules: s.rules, withServices: true, spacing: s.spacing ?? undefined, trf: s.trf, feederMw: UNIT_MW };
  const all = patternsFor('Ultima', s.coupling);
  // sectional arrangements (transformer inside each section) give the clean topology: they are the
  // default; the plain row arrangements are offered only when they hold more
  const sectional = all.filter((p) => p.endsWith('-f2f') || p === 'u11-plinth');
  const m = maxFit(base, sectional);
  const rest = maxFit(base, all.filter((p) => !sectional.includes(p)));
  const e = p.energy_mwh ?? 0;
  const per = e * usableFactor(s.basis, p);
  return {
    ...m,
    alt: rest.n > m.n ? { n: rest.n, pattern: rest.pattern, requiredMwh: Math.floor(rest.n * per * 100) / 100 } : null,
    product: key,
    nameplateMwh: m.n * e,
    deliveredMwh: m.n * e * usableFactor('delivered', p),
    requiredMwh: Math.floor(m.n * per * 100) / 100, // a hair under n × per-unit, so sizing gives exactly n
  };
}

/** Size the project to the plot maximum and lay it out with the arrangement that achieved it. */
export function applyPlotMaximum(m: Pick<PlotMax, 'n' | 'pattern' | 'requiredMwh' | 'product'>): string | null {
  const st = useProject.getState();
  if (!m.n) return isAqua4(m.product) ? 'No Aqua 4 cabinet fits inside the usable area in this arrangement.' : 'No Ultima container fits inside the usable area.';
  if (st.skuKey !== m.product) st.set({ family: product(m.product).family ?? 'Ultima', skuKey: m.product });
  st.set({ requiredMwh: m.requiredMwh, powerMw: null });
  const r = generateLayouts();
  if (r.error && !r.options.some((o) => o.fits)) return r.error;
  const pick = r.options.find((o) => o.fits && o.pattern === m.pattern && o.stats.batteries >= m.n) ?? r.options.find((o) => o.fits) ?? null;
  useProject.getState().setOptions(r.options, r.origin, pick?.id ?? null);
  return null;
}

/**
 * Lay out a fixed capacity, e.g. a tender figure (Aditya, 28.10.26): exactly the containers that
 * capacity needs, however big the plot is. Prefers the sectional arrangements, like the plot fill.
 */
export function applyFixedCapacity(requiredMwh: number, powerMw: number | null, basis: Basis): string | null {
  if (!(requiredMwh > 0)) return 'Enter the capacity in MWh.';
  useProject.getState().set({ requiredMwh, powerMw, basis });
  const r = generateLayouts();
  if (r.error && !r.options.some((o) => o.fits)) return r.error;
  const pick = r.options.find((o) => o.fits && (o.pattern.endsWith('-f2f') || o.pattern === 'u11-plinth' || o.pattern === 'aqua-rows')) ?? null;
  useProject.getState().setOptions(r.options, r.origin, pick?.id ?? null);
  return null;
}
