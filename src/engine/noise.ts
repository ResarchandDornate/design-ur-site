/**
 * Noise around the yard (18.12.26, after VoltPlot) — PURE.
 *
 * Basis (Aditya, 18.12.26): every battery unit and every PCS is a point source of 75 dB(A) at 1 m
 * at peak operation, 10 dB(A) at 1 m when idle (the top of the 0–10 dB idle range he gave).
 * Propagation follows the ISO 9613-2 outdoor method, simplified:
 *  - geometric divergence from the 1 m reference: −20·log10(d / 1 m), i.e. −6 dB per doubling;
 *  - air absorption, ISO 9613-1 at 500 Hz, 20 °C, 70 % RH: about 1.9 dB per km;
 *  - no ground effect, barriers or terrain (they would only lower the levels).
 * Sources add on energy: L = 10·log10 Σ 10^(Li / 10).
 *
 * Display calibration (Aditya, 18.12.26): the map must fade to 0 dB(A) about 100–150 m from the
 * battery yard. A uniform extra attenuation (dB per metre, `fadeDbPerM`) is solved so the loudest point
 * `fadeM` metres outside the sources' footprint is exactly 0 dB(A). This is a UnityESS display setting,
 * not an ISO 9613-2 prediction, so levels shown with it are not checked against the legal limits.
 */
import type { Item } from './layout/types';
import type { XY } from './geo';

export interface NoiseSettings {
  on: boolean;
  state: 'peak' | 'idle';
  peakDb: number; // dB(A) at 1 m, each battery unit and PCS, full power
  idleDb: number; // dB(A) at 1 m, idle
  fadeM: number; // the map reaches 0 dB(A) this far outside the yard (Aditya: 100–150 m)
}
export const DEFAULT_NOISE: NoiseSettings = { on: false, state: 'peak', peakDb: 75, idleDb: 10, fadeM: 125 };

/** ISO 9613-1 atmospheric absorption at 500 Hz, 20 °C, 70 % relative humidity (dB per metre). */
export const AIR_DB_PER_M = 0.0019;

export interface Source {
  x: number;
  y: number;
  db: number;
}

/** Noise limits in dB(A), Leq, from the Noise Pollution (Regulation and Control) Rules, 2000 (India),
 *  Schedule: day 6 am – 10 pm, night 10 pm – 6 am. */
export const CPCB_LIMITS = [
  { zone: 'Industrial area', day: 75, night: 70 },
  { zone: 'Commercial area', day: 65, night: 55 },
  { zone: 'Residential area', day: 55, night: 45 },
  { zone: 'Silence zone', day: 50, night: 40 },
] as const;

/** Colour bands for the map in 10 dB steps (Aditya, 18.12.26), loudest first, down to 0–10 dB. */
export const NOISE_BANDS: { min: number; rgb: [number, number, number]; label: string }[] = [
  { min: 70, rgb: [125, 12, 36], label: '70+' },
  { min: 60, rgb: [180, 30, 48], label: '60–70' },
  { min: 50, rgb: [222, 88, 70], label: '50–60' },
  { min: 40, rgb: [240, 145, 108], label: '40–50' },
  { min: 30, rgb: [246, 196, 160], label: '30–40' },
  { min: 20, rgb: [249, 226, 206], label: '20–30' },
  { min: 10, rgb: [208, 232, 240], label: '10–20' },
  { min: 0, rgb: [168, 208, 226], label: '0–10' },
];
export const FLOOR_DB = 0;
/** Above this the fine (near) map layer draws; below it the coarse (far) one. */
export const NEAR_DB = 40;

export function sourceDb(s: NoiseSettings): number {
  return s.state === 'peak' ? s.peakDb : s.idleDb;
}

/** Battery units and PCS are the sources; transformers, panels and buildings are not counted. */
export function noiseSources(items: Item[], db: number): Source[] {
  return items.filter((i) => i.kind === 'battery' || i.kind === 'pcs').map((i) => ({ x: i.cx, y: i.cy, db }));
}

/** Sound pressure level at (x, y), dB(A). −Infinity with no sources. */
export function levelAt(src: Source[], x: number, y: number, extraDbPerM = 0): number {
  let e = 0;
  for (const s of src) {
    const d = Math.max(1, Math.hypot(x - s.x, y - s.y));
    e += 10 ** ((s.db - 20 * Math.log10(d) - (AIR_DB_PER_M + extraDbPerM) * d) / 10);
  }
  return e > 0 ? 10 * Math.log10(e) : -Infinity;
}

/** Distance from a cluster of n equal sources at which the level falls to `target` (no air absorption,
 *  so it is an upper bound used to size the map). */
export function reachM(n: number, db: number, target = FLOOR_DB): number {
  if (n <= 0) return 0;
  return Math.max(1, 10 ** ((db + 10 * Math.log10(n) - target) / 20));
}

/** As reachM, but with air absorption: where n equal sources together fall to `target` (bisection). */
export function reachAirM(n: number, db: number, target = FLOOR_DB, maxM = 20000): number {
  if (n <= 0) return 0;
  const lv = (d: number) => db + 10 * Math.log10(n) - 20 * Math.log10(Math.max(1, d)) - AIR_DB_PER_M * d;
  if (lv(maxM) > target) return maxM;
  let lo = 1;
  let hi = maxM;
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    if (lv(mid) > target) lo = mid;
    else hi = mid;
  }
  return hi;
}

export interface NoiseGrid {
  x0: number; // west edge, local metres
  y0: number; // south edge
  cell: number; // metres per cell
  nx: number;
  ny: number;
  db: Float32Array; // row 0 = north edge (image order)
}

/** Levels on a grid covering every source plus `padM` metres on each side. */
export function noiseGrid(src: Source[], maxCells = 260, padM = 150, extraDbPerM = 0): NoiseGrid | null {
  if (!src.length) return null;
  const xs = src.map((s) => s.x);
  const ys = src.map((s) => s.y);
  const pad = padM + 10;
  const x0 = Math.min(...xs) - pad;
  const x1 = Math.max(...xs) + pad;
  const y0 = Math.min(...ys) - pad;
  const y1 = Math.max(...ys) + pad;
  const cell = Math.max(0.5, Math.max(x1 - x0, y1 - y0) / maxCells);
  const nx = Math.ceil((x1 - x0) / cell);
  const ny = Math.ceil((y1 - y0) / cell);
  const db = new Float32Array(nx * ny);
  for (let r = 0; r < ny; r++) {
    const y = y0 + (ny - r - 0.5) * cell;
    for (let c = 0; c < nx; c++) db[r * nx + c] = levelAt(src, x0 + (c + 0.5) * cell, y, extraDbPerM);
  }
  return { x0, y0, cell, nx, ny, db };
}

/** Points on the rectangle `fadeM` outside the sources' footprint (where the map must reach 0 dB). */
function fadeRing(src: Source[], fadeM: number): XY[] {
  const xs = src.map((s) => s.x);
  const ys = src.map((s) => s.y);
  const x0 = Math.min(...xs) - fadeM;
  const x1 = Math.max(...xs) + fadeM;
  const y0 = Math.min(...ys) - fadeM;
  const y1 = Math.max(...ys) + fadeM;
  const pts: XY[] = [];
  const n = 24;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    pts.push([x0 + (x1 - x0) * t, y0], [x0 + (x1 - x0) * t, y1], [x0, y0 + (y1 - y0) * t], [x1, y0 + (y1 - y0) * t]);
  }
  return pts;
}

/** The extra attenuation (dB per metre) that makes the loudest point `fadeM` outside the yard 0 dB(A).
 *  0 when the sources are already quieter than that (e.g. idle). */
export function fadeDbPerM(src: Source[], fadeM: number): number {
  if (!src.length || !(fadeM > 0)) return 0;
  const ring = fadeRing(src, fadeM);
  const peak = (a: number) => ring.reduce((m, p) => Math.max(m, levelAt(src, p[0], p[1], a)), -Infinity);
  if (peak(0) <= 0) return 0;
  let lo = 0;
  let hi = 5;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (peak(mid) > 0) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Loudest level on the plot boundary (sampled every `step` metres along each edge). */
export function boundaryMax(src: Source[], ring: XY[], step = 4, extraDbPerM = 0): { db: number; at: XY | null } {
  let best = -Infinity;
  let at: XY | null = null;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) {
      const p: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const v = levelAt(src, p[0], p[1], extraDbPerM);
      if (v > best) {
        best = v;
        at = p;
      }
    }
  });
  return { db: best, at };
}

/** Distance from a point to the nearest source, metres. */
export function nearestSourceM(src: Source[], p: XY): number {
  return src.reduce((m, s) => Math.min(m, Math.hypot(p[0] - s.x, p[1] - s.y)), Infinity);
}

/** The highest CPCB zone a level meets, day and night. */
export function cpcbVerdict(db: number) {
  return CPCB_LIMITS.map((z) => ({ ...z, dayOk: db <= z.day, nightOk: db <= z.night }));
}

/** Sources merged into `cell`-metre buckets (energy sum at the energy-weighted centre): for the far
 *  map, where the yard's layout no longer matters, so it stays quick on big sites. */
export function clusterSources(src: Source[], cell: number): Source[] {
  const m = new Map<string, { e: number; x: number; y: number }>();
  for (const s of src) {
    const k = `${Math.floor(s.x / cell)},${Math.floor(s.y / cell)}`;
    const e = 10 ** (s.db / 10);
    const b = m.get(k) ?? { e: 0, x: 0, y: 0 };
    b.e += e;
    b.x += s.x * e;
    b.y += s.y * e;
    m.set(k, b);
  }
  return [...m.values()].map((b) => ({ x: b.x / b.e, y: b.y / b.e, db: 10 * Math.log10(b.e) }));
}
