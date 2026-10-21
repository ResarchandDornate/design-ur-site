/**
 * Geo helpers — PURE, no React / MapLibre imports.
 *
 * Sites are small (≤ a few km), so we work in a local east/north plane in
 * metres around an origin (equirectangular). Error over 2 km is well under
 * 0.1 %, far below what a screening layout cares about.
 */
export type LngLat = [number, number];
export type XY = [number, number];

const R = 6371008.8; // mean Earth radius, m
const D2R = Math.PI / 180;

export function toLocal(p: LngLat, origin: LngLat): XY {
  const k = Math.cos(origin[1] * D2R);
  return [(p[0] - origin[0]) * D2R * R * k, (p[1] - origin[1]) * D2R * R];
}

export function fromLocal(p: XY, origin: LngLat): LngLat {
  const k = Math.cos(origin[1] * D2R);
  return [origin[0] + p[0] / (D2R * R * k), origin[1] + p[1] / (D2R * R)];
}

export function centroidLngLat(ring: LngLat[]): LngLat {
  const n = ring.length;
  return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
}

/** Shoelace area of a polygon in local metres (absolute value). */
export function areaXY(ring: XY[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

export function areaM2(ring: LngLat[]): number {
  if (ring.length < 3) return 0;
  const o = centroidLngLat(ring);
  return areaXY(ring.map((p) => toLocal(p, o)));
}

export function perimeterM(ring: LngLat[]): number {
  if (ring.length < 2) return 0;
  const o = centroidLngLat(ring);
  const xy = ring.map((p) => toLocal(p, o));
  let s = 0;
  for (let i = 0; i < xy.length; i++) {
    const p = xy[i]!;
    const q = xy[(i + 1) % xy.length]!;
    s += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return s;
}

export function distanceM(a: LngLat, b: LngLat): number {
  const p = toLocal(b, a);
  return Math.hypot(p[0], p[1]);
}

/**
 * Parse "lat, lon" as pasted from Google Maps ("28.5355, 77.2910").
 * Returns [lng, lat] or null.
 */
export function parseLatLon(text: string): LngLat | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lng, lat];
}
