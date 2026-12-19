/**
 * Aqua 4 (261 kWh) site layout — PURE.
 *
 * Aditya, 19.12.26 (grill-me brief):
 *  - Cabinets in a topology the user picks: one row, two rows (same facing), two rows facing each
 *    other, three or four rows, or a custom grid (rows × columns, row and column gaps), all centred
 *    on the block centre.
 *  - Clearances (user manual): 2.0 m in front, 1.2 m behind, 0.3 m at the sides. Gaps below these
 *    are refused (clamped) here and in the editor.
 *  - Cabinets per LT panel is user-set (default 6). Each cabinet has a 250 A 4-pole input breaker;
 *    the output breaker is the sum, rounded up to a standard frame.
 *  - Connection: 415 V LT direct (default) or a step-up to 11 / 33 kV. Each transformer is the next
 *    standard Indian distribution rating at or above 1.25 × the kW it serves, at most 2500 kVA,
 *    collecting whole LT panels. 1 cabinet → 160 kVA.
 *  - One master EMS panel per site, beside a transformer (or the LT panels on an LT-direct site),
 *    at the spot with the shortest total cable run to the cabinets.
 *  - No auxiliary transformer: each cabinet supplies its own auxiliaries.
 * Physical sizes of LT panels, transformers and the EMS panel are indicative envelopes.
 */
import type { XY } from '../geo';
import { corners, insidePolygon, polyDistance, rotatePoint } from '../rect';
import { product } from '../../data/catalog';
import type { RuleValues } from '../../data/rules';
import type { Item, LayoutOption } from './types';

export const AQUA4_KEY = 'aqua_4_261';
export const isAqua4 = (key: string) => key === AQUA4_KEY;

export type AquaPreset = 'row1' | 'rows2' | 'rows2-facing' | 'rows3' | 'rows4' | 'custom';
export type Connection = 'lt' | '11' | '33';

export interface AquaTopology {
  preset: AquaPreset;
  rows: number; // custom only
  cols: number; // custom only
  rowGap: number; // clear gap between rows, m (≥ front clearance)
  colGap: number; // clear gap between cabinets side by side, m (≥ side clearance)
  perPanel: number; // cabinets per LT panel
}

export const DEFAULT_TOPO: AquaTopology = { preset: 'rows2-facing', rows: 2, cols: 3, rowGap: 2.5, colGap: 0.3, perPanel: 6 };

export const PRESET_LABEL: Record<AquaPreset, string> = {
  row1: 'Single row',
  rows2: 'Two rows',
  'rows2-facing': 'Two rows, facing',
  rows3: 'Three rows',
  rows4: 'Four rows',
  custom: 'Custom grid',
};

export const CONNECTION_LABEL: Record<Connection, string> = {
  lt: '415 V LT direct',
  '11': 'Step up to 11 kV',
  '33': 'Step up to 33 kV',
};

/** Per-cabinet electrical facts (Aditya, 19.12.26; manual Aqua 4-125-261-IN). */
export const AQUA4 = {
  kw: 125,
  inBreakerA: 250, // 4-pole, one per cabinet, at the LT panel
  acCable: '70 mm² Cu 3.5-core',
  earthCable: '25 mm² Cu',
  commsCable: '6 mm² comms',
  pedestalH: 0.2, // two pedestals per cabinet, cabinet width
};

/** Standard Indian distribution transformer ratings, kVA (IS 1180). */
export const TRF_KVA = [100, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500];
export const TRF_MAX_KVA = 2500;
export const TRF_FACTOR = 1.25;
/** Standard LV breaker frames, A. */
export const BREAKER_A = [250, 400, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300];

export const kvaFor = (kw: number) => TRF_KVA.find((k) => k >= kw * TRF_FACTOR - 1e-9) ?? null;
export const outBreakerA = (cabinets: number) => BREAKER_A.find((a) => a >= cabinets * AQUA4.inBreakerA) ?? BREAKER_A[BREAKER_A.length - 1]!;
/** Largest LT panel one 2500 kVA transformer can take. */
export const MAX_PER_PANEL = Math.floor(TRF_MAX_KVA / TRF_FACTOR / AQUA4.kw); // 16

/**
 * LT panel output cable (indicative, Aditya 19.12.26: rated for at least the output breaker, copper).
 * Current ratings: IEC 60364-5-52 Table B.52.12, XLPE Cu single-core, trefoil in free air, 30 °C;
 * × 0.91 for 40 °C ambient; × 0.8 when runs are laid in parallel. Confirm with the cable vendor.
 */
export const CU_1C_A: [number, number][] = [[70, 268], [95, 328], [120, 383], [150, 444], [185, 510], [240, 607], [300, 703], [400, 823]];
export const AMBIENT_40C = 0.91;
export const PARALLEL_FACTOR = 0.8;

export function outputCable(amps: number): { runs: number; mm2: number; ratedA: number; spec: string } {
  let best: { runs: number; mm2: number; ratedA: number; area: number } | null = null;
  for (const [mm2, a] of CU_1C_A) {
    for (let runs = 1; runs <= 12; runs++) {
      const rated = runs * a * AMBIENT_40C * (runs > 1 ? PARALLEL_FACTOR : 1);
      if (rated + 1e-9 < amps) continue;
      if (runs > 1 && mm2 < 240) break; // parallel runs only in 240 / 300 / 400 mm²
      const area = runs * mm2;
      if (!best || area < best.area || (area === best.area && runs < best.runs)) best = { runs, mm2, ratedA: rated, area };
      break;
    }
  }
  const b = best ?? { runs: 12, mm2: 400, ratedA: 12 * 823 * AMBIENT_40C * PARALLEL_FACTOR, area: 0 };
  return {
    runs: b.runs,
    mm2: b.mm2,
    ratedA: Math.floor(b.ratedA),
    spec: `${b.runs > 1 ? `${b.runs} runs × ` : ''}(3+N) × 1C ${b.mm2} mm² Cu XLPE`,
  };
}

export interface AquaClear {
  front: number;
  back: number;
  side: number;
}
export const clearOf = (r: RuleValues): AquaClear => ({
  front: r.cabinet_front_clear_m,
  back: r.cabinet_back_clear_m ?? 1.2,
  side: r.cabinet_side_gap_m ?? 0.3,
});

/** Rows of the chosen topology: how many cabinets in each row and which way each row faces. */
export function rowPlan(n: number, t: AquaTopology): { counts: number[]; faceUp: boolean[]; cols: number } {
  const rows = t.preset === 'row1' ? 1 : t.preset === 'rows2' || t.preset === 'rows2-facing' ? 2 : t.preset === 'rows3' ? 3 : t.preset === 'rows4' ? 4 : Math.max(1, Math.round(t.rows));
  const r = Math.max(1, Math.min(rows, n || 1));
  const cols = t.preset === 'custom' ? Math.max(Math.round(t.cols), Math.ceil(n / r)) : Math.ceil(n / r);
  const counts: number[] = [];
  let left = n;
  for (let i = 0; i < r; i++) {
    const c = Math.min(cols, left);
    counts.push(c);
    left -= c;
  }
  // facing: the first row faces up (north) into the aisle, the second faces down; else all face down
  const faceUp = counts.map((_, i) => t.preset === 'rows2-facing' && i === 0);
  return { counts: counts.filter((c) => c > 0), faceUp, cols };
}

/** One placed thing in the block frame (x along the rows, y across), before rotation into the plot. */
interface Box {
  id: string;
  kind: Item['kind'];
  product?: string;
  label: string;
  group?: string;
  x: number;
  y: number;
  l: number; // along x
  w: number; // along y
  h: number;
  base: number;
  front?: XY;
  extra?: Partial<Item>;
}

export interface AquaBlock {
  boxes: Box[];
  /** keep-out envelope (clearances included), block frame */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  cols: number;
  rows: number;
  panels: { id: string; cabinets: number; outA: number; cable: ReturnType<typeof outputCable> }[];
  trfs: { id: string; kva: number; kw: number; panels: string[] }[];
}

/** Indicative oil-filled transformer envelope for `kva` (scaled from the 3 MVA catalogue unit). */
function trfEnvelope(kva: number) {
  const T = product('trf_3mva');
  const k = Math.cbrt(Math.max(kva, 100) / ((T.mva ?? 3) * 1000));
  return { l: Math.max(1.2, T.l * k), w: Math.max(1.0, T.w * k), h: Math.max(1.6, T.h * Math.max(0.7, k)) };
}

/** LT panel envelope grows with its feeders (indicative): 0.6 m incomer/outgoing section + 0.3 m per feeder. */
export const panelLen = (cabinets: number) => 0.6 + 0.3 * Math.max(1, cabinets);

/**
 * The block in its own frame: cabinets, LT panels, transformers (when stepping up) and the EMS
 * panel. Cabinets are grouped column by column into LT panels so each panel serves a compact strip.
 */
export function aquaBlock(n: number, t: AquaTopology, conn: Connection, r: RuleValues): AquaBlock {
  const C = product(AQUA4_KEY);
  const cl = clearOf(r);
  const rowGap = Math.max(cl.front, t.rowGap);
  const colGap = Math.max(cl.side, t.colGap);
  const per = Math.max(1, Math.min(MAX_PER_PANEL, Math.round(t.perPanel)));
  const plan = rowPlan(n, t);
  const rows = plan.counts.length;
  const cols = Math.max(...plan.counts, 1);
  const W = cols * C.l + (cols - 1) * colGap;
  const H = rows * C.w + (rows - 1) * rowGap;
  const boxes: Box[] = [];
  // cabinets, rows bottom (south) to top; row 0 at y = -H/2
  const cabs: { b: Box; row: number; col: number }[] = [];
  let k = 0;
  plan.counts.forEach((cnt, ri) => {
    const y = -H / 2 + ri * (C.w + rowGap) + C.w / 2;
    for (let c = 0; c < cnt; c++) {
      const x = -W / 2 + c * (C.l + colGap) + C.l / 2;
      const b: Box = {
        id: `CAB-${++k}`, kind: 'battery', product: AQUA4_KEY, label: `Aqua 4 · 261 kWh #${k}`,
        x, y, l: C.l, w: C.w, h: C.h, base: AQUA4.pedestalH, front: plan.faceUp[ri] ? [0, 1] : [0, -1],
      };
      cabs.push({ b, row: ri, col: c });
      boxes.push(b);
    }
  });
  // LT groups: column-major order, chunks of `per`
  const order = [...cabs].sort((a, b) => a.col - b.col || a.row - b.row);
  const groups: Box[][] = [];
  for (let i = 0; i < order.length; i += per) groups.push(order.slice(i, i + per).map((o) => o.b));
  // LT panels in a line east of the cabinets, front facing west; extra columns if they would run long
  const ltGap = Math.max(r.lt_front_clearance_m, cl.side, 1.2);
  const P = product('lt_panel_415');
  const between = 1.0;
  const stackMax = Math.max(H + 2 * cl.back, panelLen(per) + 0.01);
  const lens = groups.map((g) => panelLen(g.length));
  const colsOfPanels: number[][] = [[]];
  let used = 0;
  lens.forEach((len, i) => {
    if (used > 0 && used + between + len > stackMax) {
      colsOfPanels.push([]);
      used = 0;
    }
    colsOfPanels[colsOfPanels.length - 1]!.push(i);
    used += (used ? between : 0) + len;
  });
  const panels: AquaBlock['panels'] = [];
  const panelBoxes: Box[] = [];
  colsOfPanels.forEach((idxs, ci) => {
    const total = idxs.reduce((a, i) => a + lens[i]!, 0) + (idxs.length - 1) * between;
    let y = -total / 2;
    const x = W / 2 + ltGap + P.w / 2 + ci * (P.w + Math.max(r.lt_front_clearance_m, 1.0) + 0.6);
    for (const i of idxs) {
      const g = groups[i]!;
      const id = `LT-${i + 1}`;
      const outA = outBreakerA(g.length);
      const cable = outputCable(outA);
      panels.push({ id, cabinets: g.length, outA, cable });
      const pb: Box = {
        id, kind: 'lt_panel', product: 'lt_panel_415', group: id,
        label: `${id} · 415 V LT panel · ${g.length} × 250 A 4P in · ${outA} A out`,
        x, y: y + lens[i]! / 2, l: P.w, w: lens[i]!, h: P.h, base: 0.3, front: [-1, 0],
        extra: { ltIn: g.length, ltOutA: outA },
      };
      panelBoxes.push(pb);
      boxes.push(pb);
      for (const c of g) c.group = id;
      y += lens[i]! + between;
    }
  });
  const ltRight = Math.max(...panelBoxes.map((p) => p.x + p.l / 2));

  // step-up transformers: whole LT panels, ≤ 2500 kVA each, split evenly
  const trfs: AquaBlock['trfs'] = [];
  if (conn !== 'lt') {
    const perTrf = Math.max(1, Math.floor(TRF_MAX_KVA / TRF_FACTOR / AQUA4.kw / per));
    const nT = Math.ceil(groups.length / perTrf);
    const split = Array.from({ length: nT }, (_, i) => Math.floor(groups.length / nT) + (i < groups.length % nT ? 1 : 0));
    // panels ordered south → north so each transformer sits beside its own panels
    const byY = [...panelBoxes].sort((a, b) => a.y - b.y || a.x - b.x);
    const trfX0 = Math.max(ltRight + 2.0, W / 2 + r.trf_to_battery_m);
    let s = 0;
    let lastTop = -Infinity;
    split.forEach((m, ti) => {
      const ps = byY.slice(s, s + m);
      s += m;
      const kw = ps.reduce((a, p) => a + (p.extra?.ltIn ?? 0), 0) * AQUA4.kw;
      const kva = kvaFor(kw) ?? TRF_MAX_KVA;
      const e = trfEnvelope(kva);
      const pit = 0.6;
      let y = ps.reduce((a, p) => a + p.y, 0) / ps.length;
      y = Math.max(y, lastTop + r.trf_to_trf_m + (e.w + pit) / 2);
      lastTop = y + (e.w + pit) / 2;
      const id = `TRF-${ti + 1}`;
      trfs.push({ id, kva, kw, panels: ps.map((p) => p.id) });
      boxes.push({
        id, kind: 'transformer', product: 'trf_3mva', group: id,
        label: `${id} · ${kva} kVA 0.415/${conn} kV (${ps.reduce((a, p) => a + (p.extra?.ltIn ?? 0), 0)} cabinets · ${kw} kW)`,
        x: trfX0 + (e.l + pit) / 2, y, l: e.l, w: e.w, h: e.h, base: 0.1,
        extra: { mva: kva / 1000, serves: ps.map((p) => p.id) },
      });
    });
  }

  // master EMS panel: candidate spots beside each transformer (or LT panel); shortest total run wins
  const E = { l: 0.8, w: 0.6, h: 2.0 };
  const anchors = boxes.filter((b) => (conn === 'lt' ? b.kind === 'lt_panel' : b.kind === 'transformer'));
  const solid = boxes.slice();
  const gapOf = (a: { x: number; y: number; l: number; w: number }, b: Box) =>
    Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.l + b.l) / 2), Math.max(0, Math.abs(a.y - b.y) - (a.w + b.w) / 2));
  const cand: XY[] = [];
  for (const a of anchors) {
    const dy = a.w / 2 + 1.5 + E.w / 2;
    const dx = a.l / 2 + 1.5 + E.l / 2;
    cand.push([a.x, a.y + dy], [a.x, a.y - dy], [a.x + dx, a.y]);
    if (conn === 'lt') cand.push([a.x + dx, a.y + a.w / 4], [a.x + dx, a.y - a.w / 4]);
  }
  const cost = (p: XY) => cabs.reduce((acc, c) => acc + Math.abs(c.b.x - p[0]) + Math.abs(c.b.y - p[1]), 0);
  const okSpot = (p: XY) => {
    const e = { x: p[0], y: p[1], l: E.l, w: E.w };
    return solid.every((b) => gapOf(e, b) >= (b.kind === 'transformer' ? 1.5 : b.kind === 'battery' ? cl.front : 1.0) - 1e-6);
  };
  const best = cand.filter(okSpot).sort((a, b) => cost(a) - cost(b))[0];
  if (best)
    boxes.push({
      id: 'EMS-1', kind: 'ems_panel', product: undefined, group: 'EMS-1', label: 'Master EMS panel',
      x: best[0], y: best[1], l: E.l, w: E.w, h: E.h, base: 0.2, front: [0, -1],
    });

  // keep-out envelope: cabinet clearances front/back, 1 m around the rest
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    let m = { l: 1.0, r: 1.0, d: 1.0, u: 1.0 };
    if (b.kind === 'battery') {
      const up = (b.front?.[1] ?? -1) > 0;
      m = { l: cl.side, r: cl.side, d: up ? cl.back : cl.front, u: up ? cl.front : cl.back };
    } else if (b.kind === 'lt_panel') m = { l: r.lt_front_clearance_m, r: 1.0, d: 1.0, u: 1.0 };
    else if (b.kind === 'transformer') m = { l: 1.3, r: 1.3, d: 1.3, u: 1.3 };
    x0 = Math.min(x0, b.x - b.l / 2 - m.l);
    x1 = Math.max(x1, b.x + b.l / 2 + m.r);
    y0 = Math.min(y0, b.y - b.w / 2 - m.d);
    y1 = Math.max(y1, b.y + b.w / 2 + m.u);
  }
  return { boxes, x0, x1, y0, y1, cols, rows, panels, trfs };
}

const DEG = Math.PI / 180;

/** Grid angles square to the four longest plot edges (and their perpendiculars). */
function edgeAngles(ring: XY[]): number[] {
  const edges = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return { len: Math.hypot(q[0] - p[0], q[1] - p[1]), a: (((Math.atan2(q[1] - p[1], q[0] - p[0]) / DEG) % 180) + 180) % 180 };
  });
  edges.sort((a, b) => b.len - a.len);
  const out: number[] = [];
  for (const e of edges.slice(0, 4)) for (const a of [e.a, (e.a + 90) % 180]) if (!out.some((o) => Math.abs(o - a) < 1)) out.push(Math.round(a * 10) / 10);
  return out;
}

export interface AquaInput {
  usable: XY[];
  obstacles: { poly: XY[]; clear: number }[];
  poc: XY;
  rules: RuleValues;
  n: number;
  topo: AquaTopology;
  conn: Connection;
}

/** Place the block (whole envelope inside the usable area, clear of obstacles), nearest the POC. */
function placeBlock(inp: AquaInput, blk: AquaBlock): { c: XY; angle: number } | null {
  const W = blk.x1 - blk.x0;
  const H = blk.y1 - blk.y0;
  const off: XY = [(blk.x0 + blk.x1) / 2, (blk.y0 + blk.y1) / 2]; // envelope centre in the block frame
  const edge = edgeAngles(inp.usable);
  const sweep = Array.from({ length: 12 }, (_, i) => i * 15).filter((a) => !edge.some((e) => Math.abs(e - a) < 1));
  let best: { c: XY; angle: number; d: number } | null = null;
  for (const angles of [edge, sweep]) {
    for (const angle of angles) {
      {
        const a = angle;
        const ring = inp.usable.map((p) => rotatePoint(p, [0, 0], -a));
        const xs = ring.map((p) => p[0]);
        const ys = ring.map((p) => p[1]);
        const [lx, hx, ly, hy] = [Math.min(...xs) + W / 2, Math.max(...xs) - W / 2, Math.min(...ys) + H / 2, Math.max(...ys) - H / 2];
        if (lx > hx || ly > hy) continue;
        const step = Math.max(0.5, Math.min(3, Math.min(W, H) / 6));
        const poc = rotatePoint(inp.poc, [0, 0], -a);
        const spots: XY[] = [];
        for (let x = lx; x <= hx + 1e-6; x += step) for (let y = ly; y <= hy + 1e-6; y += step) spots.push([x, y]);
        spots.sort((p, q) => Math.hypot(p[0] - poc[0], p[1] - poc[1]) - Math.hypot(q[0] - poc[0], q[1] - poc[1]));
        for (const s of spots) {
          const cw = rotatePoint(s, [0, 0], a);
          const poly = corners({ cx: cw[0], cy: cw[1], l: W, w: H, rot: a });
          if (!insidePolygon(poly, inp.usable)) continue;
          if (inp.obstacles.some((o) => polyDistance(poly, o.poly) < o.clear)) continue;
          const d = Math.hypot(s[0] - poc[0], s[1] - poc[1]);
          if (!best || d < best.d - 1e-6) {
            // block origin = envelope centre − rotated offset
            const o = rotatePoint(off, [0, 0], a);
            best = { c: [cw[0] - o[0], cw[1] - o[1]], angle: a, d };
          }
          break;
        }
      }
    }
    if (best) break; // prefer square to the plot edges
  }
  return best ? { c: best.c, angle: best.angle } : null;
}

/** The Aqua 4 layout for `n` cabinets, as a single layout option. */
export function packAqua4(inp: AquaInput): LayoutOption {
  const blk = aquaBlock(inp.n, inp.topo, inp.conn, inp.rules);
  const at = inp.n > 0 ? placeBlock(inp, blk) : null;
  const items: Item[] = [];
  if (at) {
    for (const b of blk.boxes) {
      const p = rotatePoint([b.x, b.y], [0, 0], at.angle);
      items.push({
        id: b.id, kind: b.kind, product: b.product, label: b.label, group: b.group ?? b.id,
        cx: at.c[0] + p[0], cy: at.c[1] + p[1], l: b.l, w: b.w, h: b.h, base: b.base, rot: at.angle,
        frontDeg: b.front ? (Math.atan2(b.front[1], b.front[0]) / DEG + at.angle + 360) % 360 : undefined,
        generated: true, ...(b.extra ?? {}),
      });
    }
    // sections: one per transformer, else one per LT panel
    const sec = new Map<string, number>();
    const trfs = items.filter((i) => i.kind === 'transformer');
    if (trfs.length) trfs.forEach((t, k) => { sec.set(t.id, k + 1); for (const id of t.serves ?? []) sec.set(id, k + 1); });
    else items.filter((i) => i.kind === 'lt_panel').forEach((p, k) => sec.set(p.id, k + 1));
    for (const i of items) if (i.group && sec.has(i.group)) i.section = sec.get(i.group);
  }
  const batteries = items.filter((i) => i.kind === 'battery').length;
  const label = `${PRESET_LABEL[inp.topo.preset]} · ${blk.rows === 1 ? `1 row of ${blk.cols}` : `${blk.rows} rows × ${blk.cols}`}`;
  return {
    id: `aqua4|${inp.topo.preset}|${blk.rows}x${blk.cols}`,
    recommended: true,
    pattern: 'aqua-rows',
    label,
    rows: blk.rows,
    cols: blk.cols,
    angle: at?.angle ?? 0,
    items,
    fits: !!at && batteries >= inp.n,
    stats: {
      batteries,
      needed: inp.n,
      pcs: 0,
      transformers: items.filter((i) => i.kind === 'transformer').length,
      footprintM2: (blk.x1 - blk.x0) * (blk.y1 - blk.y0),
      dcProxyM: 0,
    },
  };
}

/** Most cabinets the plot can hold in this topology (custom grids: their rows × columns, if it fits). */
export function maxFitAqua4(base: Omit<AquaInput, 'n'>, cap = 400): number {
  const fits = (n: number) => packAqua4({ ...base, n }).fits;
  if (base.topo.preset === 'custom') {
    const n = Math.max(1, Math.round(base.topo.rows)) * Math.max(1, Math.round(base.topo.cols));
    return fits(n) ? n : 0;
  }
  if (!fits(1)) return 0;
  let lo = 1;
  let hi = cap + 1;
  if (fits(cap)) return cap;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}
