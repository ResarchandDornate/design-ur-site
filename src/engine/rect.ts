/**
 * 2D geometry on the local metre plane — PURE.
 * Equipment is an oriented rectangle: centre, length along its own x, width
 * along its own y, rotation in degrees (anticlockwise from east).
 */
import type { XY } from './geo';

export interface ORect {
  cx: number;
  cy: number;
  l: number;
  w: number;
  rot: number;
}

const D2R = Math.PI / 180;

export function corners(r: ORect): XY[] {
  const c = Math.cos(r.rot * D2R);
  const s = Math.sin(r.rot * D2R);
  const hl = r.l / 2;
  const hw = r.w / 2;
  return ([[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]] as XY[]).map(([x, y]) => [
    r.cx + x * c - y * s,
    r.cy + x * s + y * c,
  ]);
}

export function rotatePoint(p: XY, about: XY, deg: number): XY {
  const c = Math.cos(deg * D2R);
  const s = Math.sin(deg * D2R);
  const x = p[0] - about[0];
  const y = p[1] - about[1];
  return [about[0] + x * c - y * s, about[1] + x * s + y * c];
}

export function pointInPolygon(p: XY, poly: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function cross(o: XY, a: XY, b: XY): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

export function segmentsIntersect(p1: XY, p2: XY, q1: XY, q2: XY): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function pointSegDist(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  let t = L > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** True if two convex polygons overlap (separating axis theorem). */
export function convexOverlap(A: XY[], B: XY[]): boolean {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const p = P[i]!;
      const q = P[(i + 1) % P.length]!;
      const nx = q[1] - p[1];
      const ny = p[0] - q[0];
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const v of A) { const d = v[0] * nx + v[1] * ny; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
      for (const v of B) { const d = v[0] * nx + v[1] * ny; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
      if (aMax <= bMin + 1e-9 || bMax <= aMin + 1e-9) return false;
    }
  }
  return true;
}

/** Clear distance between two convex polygons (0 if they overlap). */
export function polyDistance(A: XY[], B: XY[]): number {
  if (convexOverlap(A, B)) return 0;
  let d = Infinity;
  for (const [P, Q] of [[A, B], [B, A]] as const) {
    for (const p of P) {
      for (let i = 0; i < Q.length; i++) d = Math.min(d, pointSegDist(p, Q[i]!, Q[(i + 1) % Q.length]!));
    }
  }
  return d;
}

/** A convex shape lies fully inside a (possibly concave) polygon ring. */
export function insidePolygon(shape: XY[], ring: XY[]): boolean {
  for (const p of shape) if (!pointInPolygon(p, ring)) return false;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    for (let j = 0; j < ring.length; j++) if (segmentsIntersect(a, b, ring[j]!, ring[(j + 1) % ring.length]!)) return false;
  }
  return true;
}

export function segmentCrossesPoly(a: XY, b: XY, poly: XY[]): boolean {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return true;
  for (let i = 0; i < poly.length; i++) if (segmentsIntersect(a, b, poly[i]!, poly[(i + 1) % poly.length]!)) return true;
  return false;
}
