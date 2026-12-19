/**
 * Cable routes and schedule (version 2) — PURE.
 *
 * Aditya, 15.10.26:
 *  - DC: battery → PCS (black). Single-core cables; the DC link is counted.
 *  - LV AC: PCS → step-up transformer LV winding (red). Single-core, one core per phase,
 *    240 mm² Cu or 300 mm² Al, parallel runs as needed.
 *  - Auxiliary: one auxiliary transformer per section, fed from the section's main transformer,
 *    then 25 mm² Cu to every battery.
 *  - Lengths × 1.1 by default. Scope stops at the transformer LV winding: the HV side is an
 *    open point "to substation", not routed.
 *  - Keep every run as short as possible: each cable takes the shortest orthogonal (L-shaped)
 *    route on the layout grid between the facing terminals of the two items.
 */
import type { XY } from './geo';
import { rotatePoint } from './rect';
import type { Item } from './layout/types';
import { AQUA4, AQUA4_KEY, outputCable } from './layout/aqua';

export type CableKind = 'dc' | 'lvac' | 'auxfeed' | 'aux' | 'cabac' | 'ltout' | 'earth' | 'comms';

export type Conductor = 'Cu' | 'Al';
export interface CableSpec {
  material: Conductor;
  mm2: number; // conductor cross-section
}

/**
 * Route styles (Aditya, 15.10.26 — toggle in the cable layout tab):
 *  - shortest: one right-angle bend between facing terminals (default; minimum length);
 *  - around:   shortest right-angle path that never crosses equipment;
 *  - roads:    follows the roads / perimeter trench wherever it can (longer, tidier trenching).
 */
export type RouteStyle = 'shortest' | 'around' | 'roads';
export const ROUTE_LABEL: Record<RouteStyle, string> = {
  shortest: 'Shortest',
  around: 'Around equipment',
  roads: 'Along roads',
};

export interface CableSettings {
  route: RouteStyle;
  slack: number; // length multiplier on the route
  dc: CableSpec & { runs: number; grade: string }; // Ultima container → PCS, single-core; runs per pole (+ and −)
  ac: CableSpec & { runs: number }; // PCS → transformer LV, single-core; runs per phase
  auxFeed: CableSpec; // main transformer → aux transformer
  aux: CableSpec; // aux transformer → each container
}

/**
 * Aditya, 15.10.26: DC 240 mm² Cu single-core, 1.9/3.3 kV grade (Ultima only); LV AC 240 mm² Cu
 * (or 300 mm² Al) single-core, up to 6 runs per phase = 18 cables per PCS; aux feed 240 mm² Cu
 * for now; aux 25 mm² Cu to each container; DC 2 runs per pole (4 cables per container).
 */
export const DEFAULT_CABLES: CableSettings = {
  route: 'shortest',
  slack: 1.1,
  dc: { material: 'Cu', mm2: 240, runs: 2, grade: '1.9/3.3 kV' },
  ac: { material: 'Cu', mm2: 240, runs: 6 },
  auxFeed: { material: 'Cu', mm2: 240 },
  aux: { material: 'Cu', mm2: 25 },
};

/** Standard conductor sizes offered in the inputs (mm²). */
export const SIZES_MM2 = [16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400, 500, 630];

export const specText = (c: CableSpec, extra = '') => `${c.mm2} mm² ${c.material}${extra}`;

export interface CableRun {
  id: string;
  kind: CableKind;
  from: string; // item ids
  to: string;
  fromLabel: string;
  toLabel: string;
  section?: number;
  path: XY[]; // local metres
  routeM: number; // route length on the ground
  lengthM: number; // route × slack (one cable)
  cores: number; // single-core cables pulled along this route (poles/phases × runs); 1 for multicore
  totalM: number; // lengthM × cores
  spec: string;
}

export interface OpenPoint {
  trfId: string;
  at: XY; // HV side of the transformer
  n: XY; // outward normal of the HV face
  label: string;
}

const DEG = Math.PI / 180;
const axes = (i: Item): [XY, XY] => {
  const t = i.rot * DEG;
  return [[Math.cos(t), Math.sin(t)], [-Math.sin(t), Math.cos(t)]];
};

interface Terminal {
  p: XY; // point on the item's face
  n: XY; // outward normal of that face
}

/** Centre of the face of `i` that looks most directly at `target`. */
export function faceToward(i: Item, target: XY): Terminal {
  const [ux, uy] = axes(i);
  const d: XY = [target[0] - i.cx, target[1] - i.cy];
  const fx = (d[0] * ux[0] + d[1] * ux[1]) / (i.l / 2);
  const fy = (d[0] * uy[0] + d[1] * uy[1]) / (i.w / 2);
  if (Math.abs(fx) >= Math.abs(fy)) {
    const s = Math.sign(fx) || 1;
    return { p: [i.cx + ux[0] * s * (i.l / 2), i.cy + ux[1] * s * (i.l / 2)], n: [ux[0] * s, ux[1] * s] };
  }
  const s = Math.sign(fy) || 1;
  return { p: [i.cx + uy[0] * s * (i.w / 2), i.cy + uy[1] * s * (i.w / 2)], n: [uy[0] * s, uy[1] * s] };
}

const opposite = (i: Item, t: Terminal): Terminal => {
  const p: XY = [2 * i.cx - t.p[0], 2 * i.cy - t.p[1]];
  return { p, n: [-t.n[0], -t.n[1]] };
};

/** Battery connection face: the fan end when known, else the face toward `target`. */
function batteryTerminal(b: Item, target: XY): Terminal {
  if (b.frontDeg === undefined) return faceToward(b, target);
  const f = b.frontDeg * DEG;
  return faceToward(b, [b.cx + Math.cos(f) * 100, b.cy + Math.sin(f) * 100]);
}

/**
 * Shortest orthogonal route on the layout grid (`angle`): leave the first terminal straight
 * out of its face, turn once, arrive at the second. Every L between two points has the same
 * (minimum Manhattan) length; starting along the exit normal keeps it out of the equipment.
 */
export function lRoute(a: Terminal, b: XY, angle: number): XY[] {
  const A = rotatePoint(a.p, [0, 0], -angle);
  const B = rotatePoint(b, [0, 0], -angle);
  const N = rotatePoint(a.n, [0, 0], -angle);
  const mid: XY = Math.abs(N[0]) > Math.abs(N[1]) ? [B[0], A[1]] : [A[0], B[1]];
  const pts = [A, mid, B].filter((p, k, all) => k === 0 || Math.hypot(p[0] - all[k - 1]![0], p[1] - all[k - 1]![1]) > 1e-6);
  return pts.map((p) => rotatePoint(p, [0, 0], angle));
}

/**
 * Orthogonal A* router on a 0.5 m grid in the layout frame. Equipment footprints (+0.3 m) are
 * blocked; roads, plinths, parking and zones are passable. Road cells cost `roadCost` per metre
 * (< 1 pulls cables onto the roads); every bend costs `turnM` metres so routes stay clean.
 */
class Router {
  private res = 0.5;
  private x0 = 0;
  private y0 = 0;
  private W = 0;
  private H = 0;
  private blocked: Uint8Array;
  private road: Uint8Array;
  private g?: Float32Array;
  private prev?: Int32Array;
  constructor(items: Item[], private angle: number, private roadCost: number, private turnM = 1.5) {
    const frame = (p: XY) => rotatePoint(p, [0, 0], -angle);
    const boxes = items.map((i) => {
      const pts = cornersOf(i).map(frame);
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      return { i, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const m = 12;
    this.x0 = Math.min(...boxes.map((b) => b.x0)) - m;
    this.y0 = Math.min(...boxes.map((b) => b.y0)) - m;
    this.W = Math.ceil((Math.max(...boxes.map((b) => b.x1)) + m - this.x0) / this.res);
    this.H = Math.ceil((Math.max(...boxes.map((b) => b.y1)) + m - this.y0) / this.res);
    this.blocked = new Uint8Array(this.W * this.H);
    this.road = new Uint8Array(this.W * this.H);
    for (const b of boxes) {
      const isRoad = b.i.kind === 'road';
      if (!isRoad && PASSABLE.has(b.i.kind)) continue;
      const pad = isRoad ? 0 : 0.3;
      const [cx0, cy0] = this.cell([b.x0 - pad, b.y0 - pad]);
      const [cx1, cy1] = this.cell([b.x1 + pad, b.y1 + pad]);
      for (let y = Math.max(0, cy0); y <= Math.min(this.H - 1, cy1); y++)
        for (let x = Math.max(0, cx0); x <= Math.min(this.W - 1, cx1); x++) (isRoad ? this.road : this.blocked)[y * this.W + x] = 1;
    }
  }
  private cell(p: XY): [number, number] {
    return [Math.round((p[0] - this.x0) / this.res), Math.round((p[1] - this.y0) / this.res)];
  }
  private pt(x: number, y: number): XY {
    return [this.x0 + x * this.res, this.y0 + y * this.res];
  }
  route(a: Terminal, b: Terminal): XY[] | null {
    const frame = (p: XY) => rotatePoint(p, [0, 0], -this.angle);
    const world = (p: XY) => rotatePoint(p, [0, 0], this.angle);
    const out = 0.8; // leave each face straight out before routing
    const A = frame([a.p[0] + a.n[0] * out, a.p[1] + a.n[1] * out]);
    const B = frame([b.p[0] + b.n[0] * out, b.p[1] + b.n[1] * out]);
    const [sx, sy] = this.cell(A);
    const [gx, gy] = this.cell(B);
    const { W, H } = this;
    if (sx < 0 || sy < 0 || gx < 0 || gy < 0 || sx >= W || sy >= H || gx >= W || gy >= H) return null;
    const N = W * H;
    // search buffers are reused across cables (one router per schedule)
    if (!this.g || this.g.length !== N * 4) {
      this.g = new Float32Array(N * 4);
      this.prev = new Int32Array(N * 4);
    }
    const g = this.g.fill(Infinity);
    const prev = this.prev!.fill(-1);
    const DX = [1, -1, 0, 0];
    const DY = [0, 0, 1, -1];
    const minCost = Math.min(1, this.roadCost) * this.res;
    const h = (x: number, y: number) => (Math.abs(x - gx) + Math.abs(y - gy)) * minCost;
    const heap = new Heap();
    const s0 = sy * W + sx;
    for (let d = 0; d < 4; d++) {
      g[s0 * 4 + d] = 0;
      heap.push(s0 * 4 + d, h(sx, sy));
    }
    const goal = gy * W + gx;
    let end = -1;
    let guard = 0;
    while (heap.size && guard++ < 400000) {
      const st = heap.pop();
      const c = st >> 2;
      const d = st & 3;
      if (c === goal) {
        end = st;
        break;
      }
      const x = c % W;
      const y = (c / W) | 0;
      for (let nd = 0; nd < 4; nd++) {
        if ((d ^ nd) === 1 && (d >> 1) === (nd >> 1)) continue; // no U-turns
        const nx = x + DX[nd]!;
        const ny = y + DY[nd]!;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nc = ny * W + nx;
        if (this.blocked[nc] && nc !== goal) continue;
        const step = this.res * (this.road[nc] ? this.roadCost : 1) + (nd !== d && c !== s0 ? this.turnM : 0);
        const ns = nc * 4 + nd;
        const ng = g[st]! + step;
        if (ng < g[ns]!) {
          g[ns] = ng;
          prev[ns] = st;
          heap.push(ns, ng + h(nx, ny));
        }
      }
    }
    if (end < 0) return null;
    const cells: XY[] = [];
    for (let st = end; st >= 0; st = prev[st]!) {
      const c = st >> 2;
      cells.push(this.pt(c % W, (c / W) | 0));
      if (prev[st] === -1) break;
    }
    cells.reverse();
    // straight out of each face, snapped onto the grid line the route uses
    const first = cells[0]!;
    const last = cells[cells.length - 1]!;
    const pa = frame(a.p);
    const pb = frame(b.p);
    const na = frame(a.n);
    const nb = frame(b.n);
    const startPts: XY[] = Math.abs(na[0]) > Math.abs(na[1]) ? [[pa[0], first[1]]] : [[first[0], pa[1]]];
    const endPts: XY[] = Math.abs(nb[0]) > Math.abs(nb[1]) ? [[pb[0], last[1]]] : [[last[0], pb[1]]];
    return simplify([...startPts, ...cells, ...endPts]).map(world);
  }
}

const PASSABLE = new Set(['road', 'plinth', 'parking', 'zone']);

/** Items whose box comes within `margin` metres of the bounding box of `zone`. */
function nearby(items: Item[], zone: Item[], margin: number): Item[] {
  const pts = zone.flatMap(cornersOf);
  const x0 = Math.min(...pts.map((p) => p[0])) - margin;
  const x1 = Math.max(...pts.map((p) => p[0])) + margin;
  const y0 = Math.min(...pts.map((p) => p[1])) - margin;
  const y1 = Math.max(...pts.map((p) => p[1])) + margin;
  return items.filter((i) => cornersOf(i).some((p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1));
}

function cornersOf(i: Item): XY[] {
  const [ux, uy] = axes(i);
  const hl = i.l / 2;
  const hw = i.w / 2;
  return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, b]) => [i.cx + ux[0] * a! + uy[0] * b!, i.cy + ux[1] * a! + uy[1] * b!] as XY);
}

/** Drop collinear points. */
function simplify(p: XY[]): XY[] {
  const out: XY[] = [];
  for (const q of p) {
    if (out.length && Math.hypot(q[0] - out[out.length - 1]![0], q[1] - out[out.length - 1]![1]) < 1e-6) continue;
    while (out.length >= 2) {
      const a = out[out.length - 2]!;
      const b = out[out.length - 1]!;
      const cross = (b[0] - a[0]) * (q[1] - b[1]) - (b[1] - a[1]) * (q[0] - b[0]);
      if (Math.abs(cross) > 1e-6) break;
      out.pop();
    }
    out.push(q);
  }
  return out;
}

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, pri: number) {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(pri);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p]! <= pri) break;
      k[i] = k[p]!;
      v[i] = v[p]!;
      i = p;
    }
    k[i] = key;
    v[i] = pri;
  }
  pop(): number {
    const k = this.k;
    const v = this.v;
    const top = k[0]!;
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= k.length) break;
        const r = l + 1;
        const c = r < k.length && v[r]! < v[l]! ? r : l;
        if (v[c]! >= lv) break;
        k[i] = k[c]!;
        v[i] = v[c]!;
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

const pathLen = (p: XY[]) => p.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - p[k]![0], q[1] - p[k]![1]), 0);

export function routeCables(items: Item[], s: CableSettings): { runs: CableRun[]; open: OpenPoint[] } {
  const runs: CableRun[] = [];
  const open: OpenPoint[] = [];
  const grid = items.find((i) => i.generated && i.kind === 'battery')?.rot ?? 0;
  const router = s.route !== 'shortest' && items.length ? new Router(items, grid, s.route === 'roads' ? 0.25 : 0.9) : null;
  /** Route between two terminals in the chosen style (falls back to the shortest L if boxed in). */
  const way = (a: Terminal, b: Terminal): XY[] => router?.route(a, b) ?? lRoute(a, b.p, grid);
  const byId = new Map(items.map((i) => [i.id, i]));
  const add = (kind: CableKind, a: Item, b: Item, path: XY[], cores: number, spec: string, section?: number) => {
    const routeM = pathLen(path);
    const lengthM = routeM * s.slack;
    runs.push({
      id: `${{ dc: 'DC', lvac: 'AC', auxfeed: 'AUXF', aux: 'AUX', cabac: 'AC', ltout: 'OUT', earth: 'E', comms: 'COM' }[kind]}-${a.id}`,
      kind, from: a.id, to: b.id, fromLabel: a.label, toLabel: b.label.split(' · ')[0]!, section,
      path, routeM, lengthM, cores, totalM: lengthM * cores, spec,
    });
  };

  // PCS ↔ its batteries (same block group)
  const pcsList = items.filter((i) => i.kind === 'pcs');
  const acSide = new Map<string, Terminal>(); // PCS id → AC terminal (face away from its batteries)
  for (const pcs of pcsList) {
    const bats = items.filter((i) => i.kind === 'battery' && i.group === pcs.group);
    if (!bats.length) continue;
    const cen: XY = [bats.reduce((a, b) => a + b.cx, 0) / bats.length, bats.reduce((a, b) => a + b.cy, 0) / bats.length];
    acSide.set(pcs.id, opposite(pcs, faceToward(pcs, cen)));
    for (const b of bats) {
      const tb = batteryTerminal(b, [pcs.cx, pcs.cy]);
      const tp = faceToward(pcs, tb.p);
      add('dc', b, pcs, way(tb, tp), 2 * s.dc.runs, specText(s.dc, ` single-core · ${s.dc.grade}`), b.section);
    }
  }

  // feeders → step-up transformer LV winding; HV side left open
  for (const t of items.filter((i) => i.kind === 'transformer')) {
    const feeders = (t.serves ?? []).map((id) => byId.get(id)).filter((x): x is Item => !!x);
    for (const f of feeders) {
      const tf = acSide.get(f.id) ?? faceToward(f, [t.cx, t.cy]);
      const tt = faceToward(t, tf.p);
      if (f.kind === 'lt_panel' && f.ltOutA) {
        const oc = outputCable(f.ltOutA); // sized to the panel's output breaker (Aditya, 19.12.26)
        add('ltout', f, t, way(tf, tt), 4 * oc.runs, `${oc.spec} · ${f.ltOutA} A breaker`, f.section ?? t.section);
      } else add('lvac', f, t, way(tf, tt), 3 * s.ac.runs, specText(s.ac, ' single-core'), f.section ?? t.section);
    }
    if (feeders.length) {
      const cen: XY = [feeders.reduce((a, f) => a + f.cx, 0) / feeders.length, feeders.reduce((a, f) => a + f.cy, 0) / feeders.length];
      const lv = faceToward(t, Math.hypot(cen[0] - t.cx, cen[1] - t.cy) < 0.5 ? [t.cx - Math.sin(t.rot * DEG), t.cy + Math.cos(t.rot * DEG)] : cen);
      // HV side: away from the PCS; when they surround it (face-to-face), the end away from its aux transformer
      const ax = items.find((i) => i.kind === 'aux_transformer' && i.section !== undefined && i.section === t.section);
      const hv = Math.hypot(cen[0] - t.cx, cen[1] - t.cy) >= 0.5
        ? opposite(t, lv)
        : ax
          ? opposite(t, faceToward(t, [ax.cx, ax.cy]))
          : faceToward(t, [t.cx + Math.cos(t.rot * DEG) * 100, t.cy + Math.sin(t.rot * DEG) * 100]);
      open.push({ trfId: t.id, at: hv.p, n: hv.n, label: `${t.id} HV → substation (open point, out of scope)` });
    }
  }

  // cabinets (AC-coupled) → their LT panel / AC combiner
  const ems = items.find((i) => i.kind === 'ems_panel');
  for (const lt of items.filter((i) => i.kind === 'lt_panel')) {
    for (const c of items.filter((i) => i.kind === 'battery' && i.group === lt.group)) {
      const tc = batteryTerminal(c, [lt.cx, lt.cy]);
      const path = way(tc, faceToward(lt, tc.p));
      if (c.product === AQUA4_KEY) {
        // Aqua 4 (Aditya, 19.12.26): 70 mm² Cu 3.5-core AC, 25 mm² Cu earth on the same route,
        // 6 mm² comms to the master EMS panel
        add('cabac', c, lt, path, 1, AQUA4.acCable, c.section);
        add('earth', c, lt, path, 1, AQUA4.earthCable, c.section);
        if (ems) {
          const te = faceToward(c, [ems.cx, ems.cy]);
          add('comms', c, ems, way(te, faceToward(ems, te.p)), 1, AQUA4.commsCable, c.section);
        }
      } else add('lvac', c, lt, path, 3, 'cabinet AC cable · size TBC', c.section); // Aqua 8: not the PCS cable spec
    }
    // LT-direct Aqua 4: output goes to the customer's LT bus, an open point
    if (lt.ltOutA && !items.some((t) => t.kind === 'transformer' && t.serves?.includes(lt.id))) {
      const o = faceToward(lt, [lt.cx + Math.cos(lt.rot * DEG) * 100, lt.cy + Math.sin(lt.rot * DEG) * 100]);
      open.push({ trfId: lt.id, at: o.p, n: o.n, label: `${lt.id} output ${lt.ltOutA} A → customer 415 V LT bus (open point) · ${outputCable(lt.ltOutA).spec}` });
    }
  }

  // auxiliary supply: one AC feed main transformer → aux transformer, then one radial line to every
  // battery it serves. These always route around the equipment, never across it (Aditya, 20.10.26),
  // whatever the route style: a small router over the section and its surroundings keeps it fast.
  for (const ax of items.filter((i) => i.kind === 'aux_transformer' && i.serves?.length)) {
    const served = ax.serves!.map((id) => byId.get(id)).filter((x): x is Item => !!x);
    const main = items.find((i) => i.kind === 'transformer' && i.section !== undefined && i.section === ax.section);
    const zone = [ax, ...served, ...(main ? [main] : [])];
    const near = nearby(items, zone, 8);
    const auxRouter = near.length ? new Router(near, grid, 0.9, 1) : null;
    const around = (a: Terminal, b: Terminal): XY[] => auxRouter?.route(a, b) ?? way(a, b);
    if (main) {
      const tm = faceToward(main, [ax.cx, ax.cy]);
      add('auxfeed', main, ax, around(tm, faceToward(ax, tm.p)), 1, specText(s.auxFeed), ax.section);
    }
    // radial lines as a tidy bus: each battery row gets one trunk 1 m behind its back faces (the side
    // away from the DC cables); the aux transformer reaches the trunk's nearer end around the row,
    // and each battery drops straight off the trunk. Every line still runs its own cable.
    const frame = (p: XY) => rotatePoint(p, [0, 0], -grid);
    const world = (p: XY) => rotatePoint(p, [0, 0], grid);
    const conn = (b: Item): Terminal => (b.frontDeg !== undefined ? opposite(b, batteryTerminal(b, [ax.cx, ax.cy])) : faceToward(b, [ax.cx, ax.cy]));
    const rows = new Map<string, { b: Item; t: Terminal }[]>();
    for (const b of served) {
      const t = conn(b);
      const n = frame(t.n);
      const p = frame(t.p);
      const alongX = Math.abs(n[1]) > Math.abs(n[0]); // normal along y → row runs along x
      const key = `${Math.round(n[0])},${Math.round(n[1])},${Math.round((alongX ? p[1] : p[0]) * 2)}`;
      (rows.get(key) ?? rows.set(key, []).get(key)!).push({ b, t });
    }
    const A = frame([ax.cx, ax.cy]);
    for (const row of rows.values()) {
      const n = frame(row[0]!.t.n);
      const alongX = Math.abs(n[1]) > Math.abs(n[0]);
      const off = 1.0;
      const pts = row.map((r) => frame(r.t.p));
      const line = alongX ? pts[0]![1] + n[1] * off : pts[0]![0] + n[0] * off; // trunk y (or x)
      const lo = Math.min(...row.map((r) => (alongX ? frame([r.b.cx, r.b.cy])[0] - Math.max(r.b.l, r.b.w) / 2 : frame([r.b.cx, r.b.cy])[1] - Math.max(r.b.l, r.b.w) / 2))) - 0.8;
      const hi = Math.max(...row.map((r) => (alongX ? frame([r.b.cx, r.b.cy])[0] + Math.max(r.b.l, r.b.w) / 2 : frame([r.b.cx, r.b.cy])[1] + Math.max(r.b.l, r.b.w) / 2))) + 0.8;
      const nearHi = Math.abs((alongX ? A[0] : A[1]) - hi) < Math.abs((alongX ? A[0] : A[1]) - lo);
      const endF: XY = alongX ? [nearHi ? hi : lo, line] : [line, nearHi ? hi : lo];
      const outN: XY = alongX ? [nearHi ? 1 : -1, 0] : [0, nearHi ? 1 : -1];
      const end: Terminal = { p: world(endF), n: world(outN) };
      const feed = around(faceToward(ax, end.p), end); // aux transformer → trunk end, around the equipment
      for (const r of row) {
        const pf = frame(r.t.p);
        const drop: XY = alongX ? [pf[0], line] : [line, pf[1]];
        const path = simplify([...feed.map(frame), endF, drop, pf]).map(world);
        add('aux', ax, r.b, path, 1, specText(s.aux), r.b.section);
        runs[runs.length - 1]!.id = `AUX-${r.b.id}`;
      }
    }
  }
  return { runs, open };
}

export interface CableTotals {
  kind: CableKind;
  count: number;
  routeM: number;
  lengthM: number;
  totalM: number;
  spec: string;
  cores: number;
}

export function cableTotals(runs: CableRun[]): CableTotals[] {
  const kinds: CableKind[] = ['dc', 'lvac', 'cabac', 'ltout', 'earth', 'comms', 'auxfeed', 'aux'];
  return kinds
    .map((kind) => {
      const r = runs.filter((x) => x.kind === kind);
      return {
        kind,
        count: r.length,
        routeM: r.reduce((a, x) => a + x.routeM, 0),
        lengthM: r.reduce((a, x) => a + x.lengthM, 0),
        totalM: r.reduce((a, x) => a + x.totalM, 0),
        spec: r[0]?.spec ?? '',
        cores: r[0]?.cores ?? 0,
      };
    })
    .filter((t) => t.count > 0);
}

export const CABLE_LABEL: Record<CableKind, string> = {
  dc: 'DC · battery → PCS',
  lvac: 'LV AC · PCS → transformer',
  auxfeed: 'Aux feed · transformer → aux transformer',
  aux: 'Aux · aux transformer → battery',
  cabac: 'LV AC · cabinet → LT panel',
  ltout: 'LV AC · LT panel → transformer',
  earth: 'Earth · cabinet → LT panel earth bar',
  comms: 'Comms · cabinet → master EMS panel',
};

export const CABLE_COLOR: Record<CableKind, string> = {
  dc: '#111111',
  lvac: '#E0302A',
  // auxiliary is AC too: red, the feed solid and the radial lines to each battery dotted
  auxfeed: '#E0302A',
  aux: '#E0302A',
  cabac: '#E0302A',
  ltout: '#B0201C',
  earth: '#2E8B57',
  comms: '#2F6FB5',
};

/** CSV cable schedule (one row per cable route). */
export function scheduleCsv(runs: CableRun[], slack: number): string {
  const head = ['Cable ID', 'Type', 'Section', 'From', 'To', 'Specification', 'Route length (m)', `Length × ${slack} (m)`, 'Single-core cables on route', 'Total cable length (m)'];
  const rows = runs.map((r) => [
    r.id, CABLE_LABEL[r.kind], r.section ?? '', r.fromLabel, r.toLabel, r.spec,
    r.routeM.toFixed(1), r.lengthM.toFixed(1), r.cores, r.totalM.toFixed(1),
  ]);
  return [head, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
}
