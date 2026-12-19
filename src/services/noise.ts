/**
 * Noise results for the panel and the map (18.12.26): nearby buildings from OpenStreetMap
 * (fetched once per site and radius) and the level at each of them.
 * The site centre and a radius are sent to the public Overpass servers.
 */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { fromLocal, toLocal, type LngLat, type XY } from '../engine/geo';
import { boundaryMax, fadeDbPerM, levelAt, nearestSourceM, noiseSources, sourceDb } from '../engine/noise';
import { pointInPolygon } from '../engine/rect';
import { useSettledItems } from '../store/derived';
import { useProject } from '../store/project';

export interface Receptor {
  id: number;
  ll: LngLat;
  kind: string; // House, Apartments, School, Hospital, Building…
  name: string | null;
}

interface RxState {
  key: string;
  list: Receptor[] | null;
  busy: boolean;
  failed: boolean;
}
const useRx = create<RxState>(() => ({ key: '', list: null, busy: false, failed: false }));

const KIND: Record<string, string> = {
  house: 'House', detached: 'House', semidetached_house: 'House', residential: 'Residential', apartments: 'Apartments',
  bungalow: 'House', hut: 'House', farm: 'Farmhouse', dormitory: 'Dormitory', hotel: 'Hotel',
  school: 'School', college: 'College', university: 'University', hospital: 'Hospital', clinic: 'Clinic',
  temple: 'Place of worship', mosque: 'Place of worship', church: 'Place of worship', place_of_worship: 'Place of worship',
};

async function overpass(q: string): Promise<{ elements?: { id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[] } | null> {
  const servers = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
  return new Promise((resolve) => {
    let left = servers.length;
    for (const u of servers) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      fetch(`${u}?data=${encodeURIComponent(q)}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((j) => {
          clearTimeout(t);
          if (j?.elements) resolve(j);
          else if (--left === 0) resolve(null);
        });
    }
  });
}

/** Buildings and noise-sensitive places within `radiusM` of `centre` (cached per site and radius). */
export async function loadReceptors(centre: LngLat, radiusM: number) {
  const r = Math.min(2000, Math.ceil(radiusM / 100) * 100);
  const key = `${centre[1].toFixed(4)},${centre[0].toFixed(4)}:${r}`;
  const st = useRx.getState();
  if (st.key === key && (st.list || st.busy)) return;
  useRx.setState({ key, busy: true, failed: false });
  const at = `around:${r},${centre[1]},${centre[0]}`;
  const j = await overpass(
    `[out:json][timeout:20];(way["building"](${at});node["amenity"~"school|college|hospital|clinic|place_of_worship"](${at}););out center tags 600;`,
  );
  if (useRx.getState().key !== key) return; // the site moved on meanwhile
  if (!j?.elements) return useRx.setState({ busy: false, failed: true, list: null });
  const list: Receptor[] = j.elements
    .map((e) => {
      const lat = e.center?.lat ?? e.lat;
      const lon = e.center?.lon ?? e.lon;
      if (typeof lat !== 'number' || typeof lon !== 'number') return null;
      const t = e.tags ?? {};
      const k = KIND[t.amenity ?? ''] ?? KIND[t.building ?? ''] ?? 'Building';
      return { id: e.id, ll: [lon, lat] as LngLat, kind: k, name: t.name ?? null };
    })
    .filter((x): x is Receptor => !!x);
  useRx.setState({ busy: false, list });
}

export interface RxLevel extends Receptor {
  db: number;
  distM: number; // to the nearest source
  local: XY;
}

export interface NoiseResult {
  on: boolean;
  db: number; // source level used, dB(A) at 1 m
  sources: number;
  boundary: { db: number; at: LngLat | null } | null;
  receptors: RxLevel[]; // loudest first, outside the plot only
  busy: boolean;
  failed: boolean;
  radiusM: number;
  fadeM: number;
  alpha: number; // display attenuation, dB per metre
}

/** Everything the noise panel and map need, recomputed when the layout settles. */
export function useNoise(): NoiseResult {
  const items = useSettledItems();
  const noise = useProject((s) => s.noise);
  const origin = useProject((s) => s.origin);
  const boundary = useProject((s) => s.boundary);
  const closed = useProject((s) => s.boundaryClosed);
  const rx = useRx();
  const db = sourceDb(noise);
  const src = useMemo(() => noiseSources(items, db), [items, db]);
  const fadeM = noise.fadeM ?? 125;
  const alpha = useMemo(() => fadeDbPerM(src, fadeM), [src, fadeM]);
  // look for buildings a little beyond where the map reaches 0 dB(A)
  const radiusM = Math.max(300, Math.min(2000, fadeM * 2));
  const centre = useMemo<LngLat | null>(() => {
    if (!origin || !src.length) return null;
    const cx = src.reduce((a, s) => a + s.x, 0) / src.length;
    const cy = src.reduce((a, s) => a + s.y, 0) / src.length;
    return fromLocal([cx, cy], origin);
  }, [src, origin]);
  const centreKey = centre ? `${centre[0].toFixed(4)},${centre[1].toFixed(4)}` : '';
  useEffect(() => {
    if (noise.on && centre) loadReceptors(centre, radiusM);
  }, [noise.on, centreKey, Math.round(radiusM / 100)]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => {
    const base = { on: noise.on, db, sources: src.length, busy: rx.busy, failed: rx.failed, radiusM, fadeM, alpha };
    if (!origin || !src.length) return { ...base, boundary: null, receptors: [] };
    const ring = closed && boundary.length >= 3 ? boundary.map((p) => toLocal(p, origin)) : null;
    const bm = ring ? boundaryMax(src, ring, 4, alpha) : null;
    const receptors = (rx.list ?? [])
      .map((r) => {
        const local = toLocal(r.ll, origin);
        return { ...r, local, db: levelAt(src, local[0], local[1], alpha), distM: nearestSourceM(src, local) };
      })
      .filter((r) => !ring || !pointInPolygon(r.local, ring)) // the site's own buildings are not neighbours
      .sort((a, b) => b.db - a.db);
    return { ...base, boundary: bm ? { db: bm.db, at: bm.at ? fromLocal(bm.at, origin) : null } : null, receptors };
  }, [noise.on, db, src, origin, boundary, closed, rx.list, rx.busy, rx.failed, radiusM, fadeM, alpha]);
}
