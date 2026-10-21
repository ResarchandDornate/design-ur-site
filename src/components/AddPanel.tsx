/**
 * Add site components. Sizes are editable starting envelopes, not
 * engineering values; the user resizes them to the real thing.
 */
import { centroidLngLat, toLocal, type LngLat } from '../engine/geo';
import type { Item, Kind } from '../engine/layout/types';
import { product } from '../data/catalog';
import { corners, rotatePoint } from '../engine/rect';
import { findFreeSpot, type Obstacle } from '../engine/layout/freeSpot';
import { useProject } from '../store/project';

interface Def {
  kind: Kind;
  label: string;
  l: number;
  w: number;
  h: number;
  product?: string;
  offset?: number;
}

const DEFS: Def[] = [
  { kind: 'substation', label: 'Substation / switchyard', l: 30, w: 20, h: 6 },
  { kind: 'building', label: 'Building', l: 20, w: 12, h: 8 },
  { kind: 'parking', label: 'Parking', l: 20, w: 12, h: 0.05 },
  { kind: 'road', label: 'Road', l: 40, w: 6, h: 0.05 },
  { kind: 'zone', label: 'Exclusion zone', l: 20, w: 20, h: 0.02, offset: 0 },
  { kind: 'transformer', label: 'Transformer · 3 MVA', product: 'trf_3mva', l: 0, w: 0, h: 0 },
  { kind: 'firewall', label: 'Fire wall', product: 'firewall', l: 0, w: 0, h: 0 },
  { kind: 'rmu', label: 'RMU', product: 'rmu_33kv', l: 0, w: 0, h: 0 },
  { kind: 'mcr', label: 'Control room', product: 'mcr', l: 0, w: 0, h: 0 },
];

export function useMapCentre(): () => LngLat {
  return () => useProject.getState().view.center;
}

export default function AddPanel() {
  const add = useProject((s) => s.addItem);
  const centre = useMapCentre();

  function place(d: Def) {
    const s = useProject.getState();
    const origin = s.origin ?? (s.boundary.length >= 3 ? centroidLngLat(s.boundary) : centre());
    const [cx, cy] = toLocal(centre(), origin);
    // square to the layout grid (or to the plot's longest edge) so new parts line up with the blocks
    const ref = s.items.find((i) => i.generated && i.kind === 'battery');
    let rot = ref ? ref.rot % 180 : 0;
    if (!ref && s.boundary.length >= 3) {
      const ring = s.boundary.map((q) => toLocal(q, origin));
      let best = 0;
      ring.forEach((a, k) => {
        const b = ring[(k + 1) % ring.length]!;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len > best) {
          best = len;
          rot = ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 360) % 180;
        }
      });
    }
    const p = d.product ? product(d.product) : null;
    const l = p ? p.l : d.l;
    const w = p ? p.w : d.w;
    // never on top of the batteries: keep clear of everything placed, and of the whole generated block
    const clearOf = (i: Item) => (i.kind === 'road' || i.kind === 'zone' ? 1 : i.generated ? s.rules.exposure_m : 2);
    const obstacles: Obstacle[] = s.items.map((i) => ({ poly: corners(i), clear: clearOf(i) }));
    const gen = s.items.filter((i) => i.generated);
    if (gen.length) {
      const g = gen[0]!.rot;
      const pts = gen.flatMap((i) => corners(i)).map((q) => rotatePoint(q, [0, 0], -g));
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      const c = rotatePoint([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], [0, 0], g);
      obstacles.push({ poly: corners({ cx: c[0], cy: c[1], l: Math.max(...xs) - Math.min(...xs), w: Math.max(...ys) - Math.min(...ys), rot: g }), clear: 2 });
    }
    const plot = s.boundary.length >= 3 ? s.boundary.map((q) => toLocal(q, origin)) : null;
    const [px, py] = findFreeSpot({ l, w, rot }, [cx, cy], obstacles, plot);
    const item: Omit<Item, 'id'> = {
      kind: d.kind,
      product: d.product,
      label: d.label,
      cx: px,
      cy: py,
      l,
      w,
      h: p ? p.h : d.h,
      base: 0,
      rot,
      generated: false,
      offset: d.offset,
      mva: d.kind === 'transformer' ? 3 : undefined,
    };
    add(item, origin);
  }

  return (
    <section className="panel">
      <h2>
        <span className="step">5</span>Add components
      </h2>
      <div className="adds">
        {DEFS.map((d) => (
          <button key={d.label} onClick={() => place(d)}>
            + {d.label}
          </button>
        ))}
      </div>
      <p className="hint">Each item is dropped at the nearest free spot to the map centre, outside the battery block. Drag it into place and set its size in the panel on the map.</p>
    </section>
  );
}
