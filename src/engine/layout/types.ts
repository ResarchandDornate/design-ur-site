import type { XY } from '../geo';

export type Kind =
  | 'battery'
  | 'pcs'
  | 'transformer'
  | 'firewall'
  | 'lt_panel'
  | 'rmu'
  | 'mcr'
  | 'aux_transformer'
  | 'road'
  | 'substation'
  | 'building'
  | 'parking'
  | 'zone'
  | 'plinth' // shared concrete pedestal under a row of PCS
  | 'ems_panel'; // master EMS / communication panel (Aqua 4, 19.12.26)

/** One placed thing, in local metres (x east, y north) around the layout origin. */
export interface Item {
  id: string;
  kind: Kind;
  product?: string;
  label: string;
  group?: string; // generated block id: items of a block move together
  cx: number;
  cy: number;
  l: number;
  w: number;
  h: number;
  base: number;
  rot: number; // degrees anticlockwise from east
  frontDeg?: number; // direction the fan end / door faces, degrees
  generated: boolean;
  offset?: number; // exclusion zone clearance
  section?: number; // 1-based section (one transformer's worth of blocks, ≤ 7 PCS)
  mva?: number; // transformers: rating
  serves?: string[]; // transformers: ids of the PCS / AC combiners they collect
  ltIn?: number; // LT panels: cabinets (250 A 4P input breakers) on this panel
  ltOutA?: number; // LT panels: output breaker, A
}

/** Item geometry inside a cell, before placement: axis-aligned box, front direction in cell frame. */
export interface CellItem {
  kind: Kind;
  product?: string;
  label: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  h: number;
  base: number;
  front?: XY; // unit vector
  battery?: boolean;
}

export type PatternId = 'u11-f2f' | 'u11-plinth' | 'u21-f2f' | 'u11-row' | 'u11-b2b' | 'u21-p1' | 'u21-p1-b2b' | 'u21-p2' | 'aqua-rows';

/** A repeating unit: one PCS (Ultima) or one cabinet group (Aqua). Front is the y = 0 edge. */
export interface Cell {
  pattern: PatternId;
  w: number;
  d: number;
  gapX: number; // clear gap between neighbouring cells in a row
  items: CellItem[];
  batteries: number;
  road: number; // road width in front of each row group
  frontGap: number; // clear band in front of a row (≥ road; ≥ transformer clearance when the road alone would be too narrow)
  mirrorPairs: boolean; // back-to-back: rows paired rear to rear
  pairGap: number; // rear-to-rear gap for mirrored pairs
}

export interface LayoutStats {
  batteries: number;
  needed: number;
  pcs: number;
  transformers: number;
  footprintM2: number;
  dcProxyM: number;
}

export interface LayoutOption {
  id: string;
  recommended?: boolean;
  pattern: PatternId;
  label: string;
  rows: number;
  cols: number;
  angle: number;
  items: Item[];
  stats: LayoutStats;
  fits: boolean;
}
