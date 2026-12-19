/**
 * UnityESS block library — PURE.
 *
 * Patterns are Aditya's sketch (13.10.26), dimensioned with the skill's
 * worked examples:
 *  - 1:1 (0.5C, 2 h): one PCSHV 2500 facing the fan end of each Ultima. Single
 *    row of containers side by side, or back-to-back rows (rear to rear). Godavari
 *    layout: container long axis across the row, PCS in front of its fan end.
 *  - 2:1 (0.25C, 4 h), pattern 1: two containers side by side, one PCS in front of
 *    both fan ends.
 *  - 2:1 pattern 2: container – PCS – container in a line, fan ends facing the PCS
 *    (Suryalata Option 2).
 *  - Aqua: two rows of cabinets facing a shared aisle, LT panel / AC combiner at the
 *    aisle end (aqua_ci_6x261_lt).
 * A cell's front (PCS side) is its y = 0 edge. Step-up transformers are shared and
 * placed separately (transformers.ts).
 */
import { product } from '../../data/catalog';
import type { RuleValues } from '../../data/rules';
import type { Cell, CellItem, PatternId } from './types';

const DOWN: [number, number] = [0, -1];

/**
 * Ultima foundation (Aditya, 11.11.26, from site photo): two RCC plinth beams under the long sides,
 * each on four pillars (eight pillars in all), open between the pillars. Indicative height to the
 * container underside; visual only, the civil design fixes it.
 */
export const ULTIMA_FOUNDATION_H = 0.8;

function box(
  kind: CellItem['kind'], key: string | undefined, label: string,
  x0: number, y0: number, l: number, w: number, h: number, base = 0, extra: Partial<CellItem> = {},
): CellItem {
  return { kind, product: key, label, x0, x1: x0 + l, y0, y1: y0 + w, h, base, ...extra };
}

/** One container + its PCS + its transformer, long axis across the row (y). */
/** One container + its PCS, long axis across the row (y), fan end facing the row front (y = 0). */
function ultimaColumn(xc: number, r: RuleValues, pcsX?: number) {
  const U = product('ultima_350');
  const P = product('pcs_hv_2500');
  const yB = P.w + r.battery_to_pcs_m; // PCS at the row front, container 2 m behind it
  return {
    items: [
      box('pcs', 'pcs_hv_2500', 'PCSHV 2500', (pcsX ?? xc) - P.l / 2, 0, P.l, P.w, P.h, 0.3),
      box('battery', 'ultima_350', 'Ultima 350', xc - U.w / 2, yB, U.w, U.l, U.h, ULTIMA_FOUNDATION_H, { front: DOWN, battery: true }),
    ] as CellItem[],
    depth: yB + U.l,
  };
}

/** Design spacing chosen by the user (defaults to the rule minimums; checks still use the rules). */
export interface Spacing {
  unit: number; // gap between neighbouring containers / cabinets in a row
  b2b: number; // rear-to-rear gap for back-to-back rows
}

export function defaultSpacing(r: RuleValues, cabinet: boolean): Spacing {
  return { unit: cabinet ? r.battery_gap_cabinet_m : r.battery_gap_container_m, b2b: r.battery_gap_container_m };
}

/**
 * Transformers are NOT part of a cell (Aditya, 13.10.26): one shared step-up transformer
 * serves the whole block, up to 7 PCS each — see transformers.ts.
 */
export function buildCell(pattern: PatternId, r: RuleValues, cabinetKey = 'aqua_4_261', groupSize = 6, sp?: Spacing): Cell {
  const U = product('ultima_350');
  const road = r.road_container_width_m;
  const cabinet = pattern === 'aqua-rows';
  const spacing = sp ?? defaultSpacing(r, cabinet);
  const base = { road, pairGap: spacing.b2b, frontGap: road };

  if (pattern === 'u11-f2f' || pattern === 'u11-plinth') return buildCell('u11-row', r, cabinetKey, groupSize, sp);
  if (pattern === 'u21-f2f') return buildCell('u21-p1', r, cabinetKey, groupSize, sp);

  if (pattern === 'u11-row' || pattern === 'u11-b2b') {
    const col = ultimaColumn(U.w / 2, r);
    return { ...base, pattern, w: U.w, d: col.depth, items: col.items, batteries: 1, gapX: spacing.unit, mirrorPairs: pattern === 'u11-b2b' };
  }

  if (pattern === 'u21-p1' || pattern === 'u21-p1-b2b') {
    const g = spacing.unit;
    const w = 2 * U.w + g;
    const a = ultimaColumn(U.w / 2, r, w / 2);
    const b = ultimaColumn(U.w + g + U.w / 2, r, w / 2);
    // one shared PCS in front of both fan ends
    const items = [...a.items.filter((i) => i.kind === 'battery'), ...b.items];
    items.find((i) => i.kind === 'pcs')!.label = 'PCSHV 2500 (2 DC inputs)';
    return { ...base, pattern, w, d: a.depth, items, batteries: 2, gapX: g, mirrorPairs: pattern === 'u21-p1-b2b' };
  }

  if (pattern === 'u21-p2') {
    // Suryalata Option 2 line along x: BESS (fans E) | PCS | BESS (fans W)
    const P = product('pcs_hv_2500');
    const g = r.battery_to_pcs_m;
    const d = U.w;
    const items: CellItem[] = [];
    let x = 0;
    items.push(box('battery', 'ultima_350', 'Ultima 350', x, 0, U.l, U.w, U.h, ULTIMA_FOUNDATION_H, { front: [1, 0], battery: true }));
    x += U.l + g;
    items.push(box('pcs', 'pcs_hv_2500', 'PCSHV 2500 (2 DC inputs)', x, d / 2 - P.w / 2, P.l, P.w, P.h, 0.3));
    x += P.l + g;
    items.push(box('battery', 'ultima_350', 'Ultima 350', x, 0, U.l, U.w, U.h, ULTIMA_FOUNDATION_H, { front: [-1, 0], battery: true }));
    x += U.l;
    return { ...base, pattern, w: x, d, items, batteries: 2, gapX: spacing.unit, mirrorPairs: false };
  }

  // Aqua: two rows facing a shared aisle, LT panel / AC combiner at the aisle end
  const C = product(cabinetKey);
  const LT = product('lt_panel_415');
  const k = Math.ceil(groupSize / 2);
  const gap = spacing.unit;
  const aisle = r.cabinet_front_clear_m;
  const rowLen = k * C.l + (k - 1) * gap;
  const items: CellItem[] = [];
  for (let i = 0; i < k; i++) {
    const x0 = i * (C.l + gap);
    items.push(box('battery', cabinetKey, C.label.replace('UnityESS ', ''), x0, 0, C.l, C.w, C.h, 0.2, { front: [0, 1], battery: true }));
    items.push(box('battery', cabinetKey, C.label.replace('UnityESS ', ''), x0, C.w + aisle, C.l, C.w, C.h, 0.2, { front: [0, -1], battery: true }));
  }
  const d = 2 * C.w + aisle;
  const ltX = rowLen + Math.max(r.lt_front_clearance_m, gap);
  const is800 = (C.ac_v ?? 0) >= 690;
  items.push(box('lt_panel', 'lt_panel_415', is800 ? 'AC combiner (800 V)' : 'LT panel / AC combiner (415 V)', ltX, d / 2 - LT.l / 2, LT.w, LT.l, LT.h, 0.3, { front: [-1, 0] }));
  return {
    pattern, w: ltX + LT.w, d, items, batteries: 2 * k,
    gapX: r.battery_gap_container_m, // between cabinet groups
    road: r.road_min_width_m, frontGap: r.road_min_width_m, mirrorPairs: false, pairGap: 0,
  };
}

export const PATTERN_LABEL: Record<PatternId, string> = {
  'u11-f2f': '1:1 · sections, PCS rows face to face, central transformer',
  'u21-f2f': '2:1 · sections, PCS rows face to face, central transformer',
  'u11-plinth': '1:1 · sections of 4, PCS on a shared plinth, transformer ahead',
  'u11-row': '1:1 · single row',
  'u11-b2b': '1:1 · back-to-back rows',
  'u21-p1': '2:1 · pattern 1 (2 side by side + PCS)',
  'u21-p1-b2b': '2:1 · pattern 1, back-to-back',
  'u21-p2': '2:1 · pattern 2 (BESS–PCS–BESS)',
  'aqua-rows': 'Cabinet rows on a shared aisle',
};

export function patternsFor(family: string, coupling: '1:1' | '2:1'): PatternId[] {
  if (family !== 'Ultima') return ['aqua-rows'];
  // the face-to-face sectional layout (Aditya's reference sketch, 13.10.26) is always offered first
  return coupling === '1:1' ? ['u11-f2f', 'u11-plinth', 'u11-row', 'u11-b2b'] : ['u21-f2f', 'u21-p1', 'u21-p1-b2b', 'u21-p2'];
}
