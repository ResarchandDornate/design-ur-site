/**
 * Shared step-up transformers — PURE.
 *
 * Aditya, 13.10.26: one transformer for the whole block by default, sized at
 * ≈ 1.25 × the power it serves. 11.11.26: at most 4 PCS (one per LV winding) and 17.6 MVA
 * per transformer, see TRF_MAX_MVA. Above that, add another and split evenly.
 * Physical sizes are indicative envelopes scaled from the 3 MVA catalogue
 * entry; confirm with the transformer vendor GA.
 */
import { product } from '../../data/catalog';
import type { XY } from '../geo';
import { corners, insidePolygon, polyDistance, rotatePoint } from '../rect';
import type { RuleValues } from '../../data/rules';
import type { Item } from './types';

export interface TrfSettings {
  factor: number; // MVA per MW served
  maxUnits: number; // max PCS (2.5 MW each) per transformer
}

export const DEFAULT_TRF: TrfSettings = { factor: 1.25, maxUnits: 4 };
export const UNIT_MW = 2.5; // one PCSHV 2500

/**
 * Transformer limits (Aditya, 11.11.26): the largest transformer built in India is 17.6 MVA, an
 * inverter-duty unit 33 / 4 x 0.66 kV, YNd11d11d11d11, with four separate LV windings of 4.4 MVA
 * (HV-LV impedance 8 % on the winding base, LV-LV above 10 %). Each PCS gets its own LV winding,
 * so a transformer serves at most 4 PCS and never exceeds 17.6 MVA.
 */
export const TRF_MAX_MVA = 17.6;
export const TRF_LV_WINDINGS = 4;
export const TRF_WINDING_MVA = 4.4;
export const TRF_WINDING_Z = 8; // % HV-LV on the winding base

/** PCS one transformer may serve: the user's limit, one per LV winding, and the 17.6 MVA cap. */
export function unitCap(s: TrfSettings): number {
  return Math.max(1, Math.min(s.maxUnits, TRF_LV_WINDINGS, Math.floor(TRF_MAX_MVA / (s.factor * UNIT_MW) + 1e-9)));
}

/** Split `n` feeders over the fewest transformers allowed, as evenly as possible. */
export function splitFeeders(n: number, maxUnits: number): number[] {
  if (n <= 0) return [];
  const t = Math.ceil(n / maxUnits);
  return Array.from({ length: t }, (_, i) => Math.floor(n / t) + (i < n % t ? 1 : 0));
}

// round UP to 0.1 MVA so a rating never undershoots the requirement
export const mvaFor = (mw: number, s: TrfSettings) => Math.ceil(mw * s.factor * 10 - 1e-9) / 10;

/** Indicative footprint for an oil-filled step-up transformer of `mva`. */
export function envelope(mva: number): { l: number; w: number; h: number } {
  const T = product('trf_3mva');
  const k = Math.cbrt(Math.max(mva, 1) / (T.mva ?? 3));
  return { l: T.l * k, w: T.w * k, h: T.h * Math.max(1, k * 0.9) };
}

export interface Feeder {
  id: string; // PCS id (Ultima) or AC combiner id (Aqua 8)
  mw: number;
  at: XY;
}

/**
 * Group feeders onto transformers. Ultima: at most `maxUnits` PCS each. Cabinets: by power,
 * at most maxUnits × 2.5 MW each. Feeders are ordered along the block so groups stay compact.
 */
export function groupFeeders(feeders: Feeder[], s: TrfSettings, angle: number): Feeder[][] {
  if (!feeders.length) return [];
  const along = (f: Feeder) => rotatePoint(f.at, [0, 0], -angle);
  const sorted = [...feeders].sort((a, b) => along(a)[1] - along(b)[1] || along(a)[0] - along(b)[0]);
  const capMw = unitCap(s) * UNIT_MW;
  const byCount = feeders.every((f) => Math.abs(f.mw - UNIT_MW) < 1e-6);
  const sizes = byCount
    ? splitFeeders(sorted.length, unitCap(s))
    : splitFeeders(sorted.length, Math.max(1, Math.floor(capMw / Math.max(...sorted.map((f) => f.mw)))));
  const out: Feeder[][] = [];
  let k = 0;
  for (const n of sizes) {
    out.push(sorted.slice(k, k + n));
    k += n;
  }
  return out;
}

/**
 * Place one transformer per group, in a single row (trf ↔ trf gap), at the free spot
 * nearest the point of connection that keeps ≥ trf_to_battery_m from every battery.
 */
export function placeTransformers(
  groups: Feeder[][], s: TrfSettings, r: RuleValues, angle: number,
  usable: XY[], obstacles: { poly: XY[]; clear: number }[], placed: Item[], poc: XY,
): Item[] {
  if (!groups.length) return [];
  const units = groups.map((g, i) => {
    const mw = g.reduce((a, f) => a + f.mw, 0);
    const mva = mvaFor(mw, s);
    return { i, mw, mva, ...envelope(mva), serves: g.map((f) => f.id) };
  });
  const pit = 0.6; // oil-pit kerb around each unit
  const rowW = units.reduce((a, u) => a + u.l + pit, 0) + (units.length - 1) * r.trf_to_trf_m;
  const rowD = Math.max(...units.map((u) => u.w)) + pit;
  const batteries = placed.filter((i) => i.kind === 'battery').map((i) => corners(i));
  const others = placed.filter((i) => i.kind !== 'battery').map((i) => corners(i)); // incl. the perimeter road
  const ring = usable.map((p) => rotatePoint(p, [0, 0], -angle));
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const pocF = rotatePoint(poc, [0, 0], -angle);
  const spots: XY[] = [];
  for (let x = Math.min(...xs) + rowW / 2; x <= Math.max(...xs) - rowW / 2; x += 1.5)
    for (let y = Math.min(...ys) + rowD / 2; y <= Math.max(...ys) - rowD / 2; y += 1.5) spots.push([x, y]);
  spots.sort((a, b) => Math.hypot(a[0] - pocF[0], a[1] - pocF[1]) - Math.hypot(b[0] - pocF[0], b[1] - pocF[1]));
  for (const sp of spots) {
    const c = rotatePoint(sp, [0, 0], angle);
    const poly = corners({ cx: c[0], cy: c[1], l: rowW, w: rowD, rot: angle });
    if (!insidePolygon(poly, usable)) continue;
    if (batteries.some((b) => polyDistance(poly, b) < r.trf_to_battery_m)) continue;
    if (others.some((o) => polyDistance(poly, o) < 1.5)) continue;
    if (obstacles.some((o) => polyDistance(poly, o.poly) < o.clear)) continue;
    let x = -rowW / 2;
    return units.map((u) => {
      const lx = x + (u.l + pit) / 2;
      x += u.l + pit + r.trf_to_trf_m;
      const p = rotatePoint([sp[0] + lx, sp[1]], [0, 0], angle);
      return {
        id: `TRF-${u.i + 1}`,
        kind: 'transformer',
        product: 'trf_3mva',
        label: `TRF-${u.i + 1} · ${u.mva} MVA (${u.serves.length} feeders · ${u.mw.toFixed(1)} MW)`,
        group: `TRF-${u.i + 1}`,
        cx: p[0],
        cy: p[1],
        l: u.l,
        w: u.w,
        h: u.h,
        base: 0.1,
        rot: angle,
        generated: true,
        mva: u.mva,
        serves: u.serves,
      } as Item;
    });
  }
  return [];
}

/**
 * Compact sections (Aditya, 15.10.26: "a section should always be one single group"): feeders
 * are grouped in strips of neighbouring columns across all rows, never wrapping from the end of
 * one row to the start of the next, so each section is one tidy rectangle of blocks.
 */
export function stripGroups(feeders: Feeder[], s: TrfSettings, angle: number): Feeder[][] {
  if (!feeders.length) return [];
  const loc = new Map(feeders.map((f) => [f.id, rotatePoint(f.at, [0, 0], -angle)]));
  const cluster = (vals: number[]) => {
    const u = [...vals].sort((a, b) => a - b).filter((v, k, a) => k === 0 || v - a[k - 1]! > 0.5);
    return (v: number) => u.findIndex((q) => Math.abs(q - v) <= 0.5 || q > v);
  };
  const colOf = cluster(feeders.map((f) => loc.get(f.id)![0]));
  const rowOf = cluster(feeders.map((f) => loc.get(f.id)![1]));
  const rowIdx = [...new Set(feeders.map((f) => rowOf(loc.get(f.id)![1])))].sort((a, b) => a - b);
  const rows = rowIdx.length;
  const cols = new Set(feeders.map((f) => colOf(loc.get(f.id)![0]))).size;
  const capMw = unitCap(s) * UNIT_MW;
  const unit = Math.max(...feeders.map((f) => f.mw));
  const cap = Math.abs(unit - UNIT_MW) < 1e-6 ? unitCap(s) : Math.max(1, Math.floor(capMw / unit));
  // rows split into at most two bands, so every section touches an outer edge (where its
  // transformer goes); each band is cut into strips of k columns, k as large as the cap allows
  // fewest sections (= transformers) wins; ties go to the larger section
  let best = { bands: 1, k: 1, size: 0, n: Infinity };
  for (const bands of rows > 1 ? [1, 2] : [1]) {
    const bandRows = Math.ceil(rows / bands);
    const k = Math.min(cols, Math.floor(cap / bandRows));
    if (k < 1) continue;
    const n = bands * Math.ceil(cols / k);
    if (n < best.n || (n === best.n && k * bandRows > best.size)) best = { bands, k, size: k * bandRows, n };
  }
  if (!best.size) best = { bands: 1, k: 1, size: rows, n: cols }; // more rows than the cap: split inside the strip below
  const strips = Math.ceil(cols / best.k);
  const k = Math.ceil(cols / strips); // spread columns evenly over the strips
  const bandOf = (f: Feeder) => (best.bands === 2 && rowIdx.indexOf(rowOf(loc.get(f.id)![1])) >= Math.ceil(rows / 2) ? 1 : 0);
  const cells = new Map<string, Feeder[]>();
  for (const f of feeders) {
    const key = `${bandOf(f)}|${Math.floor(colOf(loc.get(f.id)![0]) / k)}`;
    cells.set(key, [...(cells.get(key) ?? []), f]);
  }
  const out: Feeder[][] = [];
  const keys = [...cells.keys()].sort((a, b) => Number(a.split('|')[1]) - Number(b.split('|')[1]) || Number(a.split('|')[0]) - Number(b.split('|')[0]));
  for (const key of keys) {
    const list = cells.get(key)!.sort((a, b) => loc.get(a.id)![0] - loc.get(b.id)![0] || loc.get(a.id)![1] - loc.get(b.id)![1]);
    let i = 0;
    for (const n of splitFeeders(list.length, cap)) {
      out.push(list.slice(i, i + n));
      i += n;
    }
  }
  return out;
}

/**
 * One transformer per section, each at the free spot nearest its own blocks (≥ trf_to_battery_m
 * from every battery), with room reserved beside it for the section's auxiliary transformer.
 */
export function placeSectionTransformers(
  groups: Feeder[][], s: TrfSettings, r: RuleValues, angle: number,
  usable: XY[], obstacles: { poly: XY[]; clear: number }[], placed: Item[], auxL: number,
): Item[] {
  // generated equipment is square to the layout grid, so clearances are box-to-box distances in that frame
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const box = (i: { cx: number; cy: number; l: number; w: number; rot: number }): Box => {
    const pts = corners(i).map((p) => rotatePoint(p, [0, 0], -angle));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const gapOf = (a: Box, b: Box) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
  const bats = placed.filter((i) => i.kind === 'battery').map(box);
  const fixed = placed.filter((i) => i.kind !== 'battery').map(box); // incl. the perimeter road
  const reserved: Box[] = [];
  const out: Item[] = [];
  const ring = usable.map((p) => rotatePoint(p, [0, 0], -angle));
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const pit = 0.6;
  groups.forEach((g, gi) => {
    const mw = g.reduce((a, f) => a + f.mw, 0);
    const mva = mvaFor(mw, s);
    const e = envelope(mva);
    const L = e.l + pit + (auxL ? r.trf_to_trf_m + auxL : 0); // transformer (+ gap + aux transformer)
    const D = e.w + pit;
    const cen = rotatePoint([g.reduce((a, f) => a + f.at[0], 0) / g.length, g.reduce((a, f) => a + f.at[1], 0) / g.length], [0, 0], -angle);
    const spots: XY[] = [];
    for (let x = Math.min(...xs) + L / 2; x <= Math.max(...xs) - L / 2; x += 1)
      for (let y = Math.min(...ys) + D / 2; y <= Math.max(...ys) - D / 2; y += 1)
        if (Math.abs(x - cen[0]) + Math.abs(y - cen[1]) < 200) spots.push([x, y]);
    spots.sort((a, b) => Math.hypot(a[0] - cen[0], a[1] - cen[1]) - Math.hypot(b[0] - cen[0], b[1] - cen[1]));
    for (const sp of spots) {
      const bx: Box = { x0: sp[0] - L / 2, x1: sp[0] + L / 2, y0: sp[1] - D / 2, y1: sp[1] + D / 2 };
      if (bats.some((b) => gapOf(bx, b) < r.trf_to_battery_m)) continue;
      if (fixed.some((o) => gapOf(bx, o) < 1.5)) continue;
      if (reserved.some((o) => gapOf(bx, o) < r.trf_to_trf_m)) continue;
      const c = rotatePoint(sp, [0, 0], angle);
      const poly = corners({ cx: c[0], cy: c[1], l: L, w: D, rot: angle });
      if (!insidePolygon(poly, usable)) continue;
      if (obstacles.some((o) => polyDistance(poly, o.poly) < o.clear)) continue;
      reserved.push(bx);
      // transformer at the −x end of the reserved strip; the aux transformer goes at the +x end
      const tc = rotatePoint([sp[0] - L / 2 + (e.l + pit) / 2, sp[1]], [0, 0], angle);
      out.push({
        id: `TRF-${gi + 1}`, kind: 'transformer', product: 'trf_3mva', group: `TRF-${gi + 1}`,
        label: `TRF-${gi + 1} · ${mva} MVA (${g.length} feeders · ${mw.toFixed(1)} MW)`,
        cx: tc[0], cy: tc[1], l: e.l, w: e.w, h: e.h, base: 0.1, rot: angle, generated: true, mva, serves: g.map((f) => f.id),
      });
      return;
    }
  });
  return out;
}
