/**
 * Photo georeferencing — PURE.
 *
 * A drone shot or a Google Maps screenshot is (near enough) a top-down,
 * north-agnostic image, so a similarity transform (scale + rotation +
 * translation, no skew) maps it onto the ground. Two matching points
 * (photo pixel ↔ map location) fix it exactly.
 *
 * Maths in complex numbers: w = u − i·v (pixel, v flipped to point up),
 * z = x + i·y (local metres east/north). z = a·w + b, with
 * a = (z2 − z1) / (w2 − w1), b = z1 − a·w1.
 * |a| = metres per pixel, arg(a) = rotation (anticlockwise, radians).
 */
import { fromLocal, toLocal, type LngLat, type XY } from './geo';

export interface PhotoPlacement {
  center: LngLat; // ground position of the photo's centre pixel
  metresPerPx: number;
  rotationDeg: number; // anticlockwise, 0 = photo "up" is north
}

export interface ControlPair {
  px: XY; // [u, v] pixel, origin top-left
  geo: LngLat;
}

export function solveTwoPoint(p1: ControlPair, p2: ControlPair, imgW: number, imgH: number): PhotoPlacement {
  const origin = p1.geo;
  const z1 = toLocal(p1.geo, origin);
  const z2 = toLocal(p2.geo, origin);
  const w1: XY = [p1.px[0], -p1.px[1]];
  const w2: XY = [p2.px[0], -p2.px[1]];
  const dw: XY = [w2[0] - w1[0], w2[1] - w1[1]];
  const dz: XY = [z2[0] - z1[0], z2[1] - z1[1]];
  const den = dw[0] * dw[0] + dw[1] * dw[1];
  if (den < 1e-9) throw new Error('The two photo points must be different');
  if (Math.hypot(dz[0], dz[1]) < 1e-6) throw new Error('The two map points must be different');
  // a = dz / dw (complex division)
  const a: XY = [(dz[0] * dw[0] + dz[1] * dw[1]) / den, (dz[1] * dw[0] - dz[0] * dw[1]) / den];
  const b: XY = [z1[0] - (a[0] * w1[0] - a[1] * w1[1]), z1[1] - (a[0] * w1[1] + a[1] * w1[0])];
  const wc: XY = [imgW / 2, -imgH / 2];
  const zc: XY = [a[0] * wc[0] - a[1] * wc[1] + b[0], a[0] * wc[1] + a[1] * wc[0] + b[1]];
  return {
    center: fromLocal(zc, origin),
    metresPerPx: Math.hypot(a[0], a[1]),
    rotationDeg: (Math.atan2(a[1], a[0]) * 180) / Math.PI,
  };
}

/** Ground position of a photo pixel under a placement. */
export function pixelToLngLat(px: XY, pl: PhotoPlacement, imgW: number, imgH: number): LngLat {
  const t = (pl.rotationDeg * Math.PI) / 180;
  const s = pl.metresPerPx;
  const u = px[0] - imgW / 2;
  const v = -(px[1] - imgH / 2);
  const x = s * (u * Math.cos(t) - v * Math.sin(t));
  const y = s * (u * Math.sin(t) + v * Math.cos(t));
  return fromLocal([x, y], pl.center);
}

/** Corners in MapLibre image-source order: TL, TR, BR, BL. */
export function photoCorners(pl: PhotoPlacement, imgW: number, imgH: number): [LngLat, LngLat, LngLat, LngLat] {
  return [
    pixelToLngLat([0, 0], pl, imgW, imgH),
    pixelToLngLat([imgW, 0], pl, imgW, imgH),
    pixelToLngLat([imgW, imgH], pl, imgW, imgH),
    pixelToLngLat([0, imgH], pl, imgW, imgH),
  ];
}
