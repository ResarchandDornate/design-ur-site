/**
 * Snapshots of the live map for the report: a 3D "hero" view of the BESS and a top-down site
 * plan. The map is created with preserveDrawingBuffer so its canvas can be read back.
 */
import type maplibregl from 'maplibre-gl';
import type { LngLat } from '../engine/geo';

let map: maplibregl.Map | null = null;
export const registerMap = (m: maplibregl.Map | null) => {
  map = m;
};

const idle = (m: maplibregl.Map, ms = 9000) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    m.once('idle', () => {
      clearTimeout(t);
      setTimeout(resolve, 250); // one more frame for the 3D layer
    });
    m.triggerRepaint();
  });

function grab(m: maplibregl.Map, width = 1600): string | null {
  try {
    const src = m.getCanvas();
    const k = Math.min(1, width / src.width);
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * k);
    c.height = Math.round(src.height * k);
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } catch {
    return null; // tainted canvas or no WebGL read-back
  }
}

const bbox = (pts: LngLat[]): [[number, number], [number, number]] => [
  [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))],
  [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))],
];

export interface Snapshots {
  hero: string | null;
  plan: string | null;
  heroAspect: number;
  planAspect: number;
}

/** Frame the layout in 3D, then the plot from above; restores the user's camera afterwards. */
export async function captureViews(layoutPts: LngLat[], plot: LngLat[], hero = true): Promise<Snapshots> {
  const out: Snapshots = { hero: null, plan: null, heroAspect: 16 / 9, planAspect: 16 / 9 };
  if (!map || !layoutPts.length) return out;
  const m = map;
  const saved = { center: m.getCenter(), zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() };
  m.getContainer().classList.add('nolabels');
  try {
    const aspect = () => m.getCanvas().width / m.getCanvas().height;
    if (hero) {
      const cam = m.cameraForBounds(bbox(layoutPts), { padding: 70 });
      m.jumpTo({ center: cam?.center ?? saved.center, zoom: Math.min(19.3, (cam?.zoom ?? saved.zoom) + 0.25), pitch: 58, bearing: -28 });
      await idle(m);
      out.hero = grab(m);
      out.heroAspect = aspect();
    }
    const cam2 = m.cameraForBounds(bbox(plot.length ? plot : layoutPts), { padding: 50 });
    m.jumpTo({ center: cam2?.center ?? saved.center, zoom: cam2?.zoom ?? saved.zoom, pitch: 0, bearing: 0 });
    await idle(m);
    out.plan = grab(m);
    out.planAspect = aspect();
  } finally {
    m.jumpTo(saved);
    m.getContainer().classList.remove('nolabels');
  }
  return out;
}
