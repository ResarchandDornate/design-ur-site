/** Section-wise roll-up of a layout — PURE. */
import { product } from '../../data/catalog';
import { corners, rotatePoint, type ORect } from '../rect';
import { UNIT_MW } from './transformers';
import type { Item } from './types';

export interface SectionSummary {
  n: number;
  ids: string[];
  batteries: number;
  model: string;
  energyMwh: number; // nameplate
  pcs: number;
  powerMw: number;
  transformers: string[]; // labels
  mva: number;
  outline: ORect; // oriented box around the section's equipment
}

export function sectionSummaries(items: Item[]): SectionSummary[] {
  const by = new Map<number, Item[]>();
  for (const i of items) if (i.section) by.set(i.section, [...(by.get(i.section) ?? []), i]);
  return [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, its]) => {
      const bats = its.filter((i) => i.kind === 'battery');
      const p = bats[0]?.product ? product(bats[0].product) : null;
      const pcs = its.filter((i) => i.kind === 'pcs').length;
      const trfs = its.filter((i) => i.kind === 'transformer');
      const rot = (bats[0] ?? its[0]!).rot;
      // outline the section's blocks (containers, PCS, plinths); its transformers may sit outside them
      const core = its.filter((i) => i.kind === 'battery' || i.kind === 'pcs' || i.kind === 'plinth' || i.kind === 'lt_panel');
      const pts = (core.length ? core : its).flatMap((i) => corners(i)).map((q) => rotatePoint(q, [0, 0], -rot));
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      const pad = 1.5;
      const [x0, x1, y0, y1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...ys) - pad, Math.max(...ys) + pad];
      const c = rotatePoint([(x0 + x1) / 2, (y0 + y1) / 2], [0, 0], rot);
      return {
        n,
        ids: its.map((i) => i.id),
        batteries: bats.length,
        model: p?.label.replace('UnityESS ', '') ?? '',
        energyMwh: bats.reduce((a, i) => a + (i.product ? product(i.product).energy_mwh ?? 0 : 0), 0),
        pcs,
        powerMw: pcs ? pcs * UNIT_MW : bats.reduce((a, i) => a + (i.product ? (product(i.product).power_kw ?? 0) / 1000 : 0), 0),
        transformers: trfs.map((t) => t.label),
        mva: trfs.reduce((a, t) => a + (t.mva ?? 0), 0),
        outline: { cx: c[0], cy: c[1], l: x1 - x0, w: y1 - y0, rot },
      };
    });
}
