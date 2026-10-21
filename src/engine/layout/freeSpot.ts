/**
 * Where to drop a newly added component — PURE.
 * Aditya, 15.10.26: never on top of the batteries; always outside the battery sections.
 * Searches outward from `start` (rings of candidate centres, grid-aligned at `rot`) for the
 * nearest spot where the footprint keeps `clear` metres from every obstacle, preferring
 * spots inside the plot boundary.
 */
import type { XY } from '../geo';
import { corners, insidePolygon, polyDistance, rotatePoint } from '../rect';

export interface Obstacle {
  poly: XY[];
  clear: number;
}

export function findFreeSpot(
  size: { l: number; w: number; rot: number }, start: XY, obstacles: Obstacle[], within: XY[] | null, maxR = 600, step = 2,
): XY {
  const ok = (c: XY, inside: boolean) => {
    const poly = corners({ cx: c[0], cy: c[1], l: size.l, w: size.w, rot: size.rot });
    if (inside && within && !insidePolygon(poly, within)) return false;
    return obstacles.every((o) => polyDistance(poly, o.poly) >= o.clear);
  };
  for (const inside of within ? [true, false] : [false]) {
    if (ok(start, inside)) return start;
    for (let r = step; r <= maxR; r += step) {
      // square ring of side 2r in the grid frame, nearest points first
      const pts: XY[] = [];
      for (let t = -r; t < r; t += step) pts.push([t, -r], [r, t], [-t, r], [-r, -t]);
      pts.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
      for (const q of pts) {
        const d = rotatePoint(q, [0, 0], size.rot);
        const c: XY = [start[0] + d[0], start[1] + d[1]];
        if (ok(c, inside)) return c;
      }
    }
  }
  return start;
}
