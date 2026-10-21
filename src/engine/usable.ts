/**
 * Usable area = plot boundary shrunk inwards by the boundary setback — PURE.
 */
import buffer from '@turf/buffer';
import { polygon } from '@turf/helpers';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { areaM2, type LngLat } from './geo';

export function closeRing(ring: LngLat[]): LngLat[] {
  const a = ring[0]!;
  const b = ring[ring.length - 1]!;
  return a[0] === b[0] && a[1] === b[1] ? ring : [...ring, a];
}

export function insetBoundary(ring: LngLat[], setbackM: number): Feature<Polygon | MultiPolygon> | null {
  if (ring.length < 3) return null;
  const poly = polygon([closeRing(ring)]);
  if (setbackM <= 0) return poly;
  const out = buffer(poly, -setbackM / 1000, { units: 'kilometers', steps: 4 });
  return out && out.geometry ? (out as Feature<Polygon | MultiPolygon>) : null;
}

export function featureAreaM2(f: Feature<Polygon | MultiPolygon> | null): number {
  if (!f) return 0;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let a = 0;
  for (const rings of polys) {
    rings.forEach((r, i) => {
      const ar = areaM2(r.slice(0, -1) as LngLat[]);
      a += i === 0 ? ar : -ar;
    });
  }
  return a;
}
