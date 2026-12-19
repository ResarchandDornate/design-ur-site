/**
 * The satellite map: boundary drawing/editing, usable-area preview, the
 * georeferenced site photo and the photo-alignment clicks.
 *
 * MapLibre is imperative, so the map lives in a ref and effects push store
 * changes into it. Event handlers read the store with getState() so they
 * never go stale.
 */
import maplibregl, { type GeoJSONSource, type ImageSource, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, FeatureCollection } from 'geojson';
import { closeRing } from '../engine/usable';
import { corners, pointInPolygon } from '../engine/rect';
import { fromLocal, toLocal, type XY } from '../engine/geo';
import { NOISE_BANDS, noiseGrid, noiseSources, sourceDb } from '../engine/noise';
import { useNoise } from '../services/noise';
import type { Item } from '../engine/layout/types';
import { useChecks, useSettledItems } from '../store/derived';
import { selectionIds } from '../store/project';
import { YardLayer } from './three/YardLayer';
import { registerMap } from '../services/mapCapture';
import { sectionSummaries } from '../engine/layout/sections';
import { photoCorners } from '../engine/georef';
import type { LngLat } from '../engine/geo';
import { useSite } from '../store/derived';
import { useProject } from '../store/project';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    sat: {
      type: 'raster',
      tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`],
      tileSize: 256,
      // Esri serves a "Map data not yet available" image above z17 in much of rural India; over-zoom z17 instead.
      maxzoom: 17,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    labels: {
      type: 'raster',
      tiles: [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`],
      tileSize: 256,
      maxzoom: 19,
    },
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    { id: 'osm', type: 'raster', source: 'osm', layout: { visibility: 'none' } },
    { id: 'sat', type: 'raster', source: 'sat' },
    { id: 'labels', type: 'raster', source: 'labels' },
  ],
};

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

function fc(features: Feature[]): FeatureCollection {
  return { type: 'FeatureCollection', features };
}

function src(map: maplibregl.Map, id: string): GeoJSONSource | undefined {
  return map.getSource(id) as GeoJSONSource | undefined;
}

const COLOR: Record<string, string> = {
  battery: '#EEF2F5',
  pcs: '#4F7A90',
  transformer: '#7C8A63',
  firewall: '#B5ADA2',
  lt_panel: '#9FB2C0',
  ems_panel: '#CFD8E3',
  rmu: '#8E9BA8',
  mcr: '#D8D1C2',
  aux_transformer: '#7C8A63',
  substation: '#9C8F7A',
  building: '#C9B79C',
  road: '#3B3F44',
  parking: '#5F6870',
  zone: '#E5645A',
  plinth: '#C9C5BD',
};
const FLAT = new Set(['road', 'parking', 'zone']);
const RESIZABLE = new Set(['road', 'parking', 'zone', 'substation', 'building', 'firewall', 'mcr']);

function itemFeatures(items: Item[], origin: LngLat, bad: Set<string>, sel: Set<string>) {
  const ring = (i: Item) => {
    const c = corners(i).map((p) => fromLocal(p, origin));
    return [...c, c[0]!];
  };
  const flat: Feature[] = [];
  const solid: Feature[] = [];
  const outline: Feature[] = [];
  const centre: Feature[] = [];
  for (const i of items) {
    const color = bad.has(i.id) ? '#E5645A' : COLOR[i.kind] ?? '#999';
    const f: Feature = {
      type: 'Feature',
      properties: { id: i.id, kind: i.kind, color, height: i.base + i.h, base: 0, label: i.label },
      geometry: { type: 'Polygon', coordinates: [ring(i)] },
    };
    (FLAT.has(i.kind) ? flat : solid).push(f); // `solid` is only drawn in the Simple style
    if (i.kind === 'road') {
      // dashed centre line along the road's long axis
      const t = (i.rot * Math.PI) / 180;
      const alongL = i.l >= i.w;
      const u = alongL ? [Math.cos(t), Math.sin(t)] : [-Math.sin(t), Math.cos(t)];
      const half = (alongL ? i.l : i.w) / 2;
      centre.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [fromLocal([i.cx - u[0]! * half, i.cy - u[1]! * half], origin), fromLocal([i.cx + u[0]! * half, i.cy + u[1]! * half], origin)],
        },
      });
    }
    if (sel.has(i.id)) outline.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(i)] } });
  }
  return { flat, solid, outline, centre };
}

export default function MapView() {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const handles = useRef<maplibregl.Marker[]>([]);
  const yard = useRef(new YardLayer());
  const cursor = useRef<LngLat | null>(null);
  const loaded = useRef(false);
  const [, setReady] = useState(false); // re-render once the style has loaded

  const boundary = useProject((s) => s.boundary);
  const closed = useProject((s) => s.boundaryClosed);
  const mode = useProject((s) => s.mode);
  const basemap = useProject((s) => s.basemap);
  const photo = useProject((s) => s.photo);
  const photoUrl = useProject((s) => s.photoUrl);
  const calibGeo = useProject((s) => s.calibGeo);
  const flyTo = useProject((s) => s.flyTo);
  const items = useProject((s) => s.items);
  const origin = useProject((s) => s.origin);
  const selected = useProject((s) => s.selected);
  const multi = useProject((s) => s.multi);
  const modelStyle = useProject((s) => s.modelStyle);
  const modelFail = useProject((s) => s.modelFail);
  const auxRun = useProject((s) => s.auxRun);
  const gridRun = useProject((s) => s.gridRun);
  const sectionMarkers = useRef<maplibregl.Marker[]>([]);
  const rxMarkers = useRef<maplibregl.Marker[]>([]);
  const noise = useProject((s) => s.noise);
  const settled = useSettledItems();
  const noiseRes = useNoise();
  const beginDrag = useRef<(clientX: number, clientY: number) => void>(() => {});
  const [areaTool, setAreaTool] = useState(false); // plain drag on empty ground draws a selection box
  const areaRef = useRef(false);
  areaRef.current = areaTool;
  const view3d = useProject((s) => s.view3d);
  const findings = useChecks();
  const site = useSite();

  // ---- create the map once
  useEffect(() => {
    const { view } = useProject.getState();
    loaded.current = false; // a fresh map (or a hot reload) must wait for its own style
    const map = new maplibregl.Map({
      container: el.current!,
      style: STYLE,
      center: view.center,
      zoom: view.zoom,
      maxZoom: 20, // closer than this, the camera near plane clips the 3D roofs
      attributionControl: { compact: true },
      boxZoom: false, // shift-drag is box select here
      preserveDrawingBuffer: true, // the report reads the canvas back (hero image, site plan)
    });
    mapRef.current = map;
    registerMap(map);
    if (import.meta.env.DEV) Object.assign(window, { __map: map, __yard: yard.current });
    yard.current.onFail = (reason) => useProject.getState().set({ modelFail: reason });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-right');

    map.once('style.load', () => {
      for (const id of ['boundary', 'usable', 'draft', 'calib']) map.addSource(id, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundary', paint: { 'fill-color': '#39C2E0', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundary', paint: { 'line-color': '#39C2E0', 'line-width': 2.5 } });
      map.addLayer({
        id: 'usable-line', type: 'line', source: 'usable',
        paint: { 'line-color': '#E0A23A', 'line-width': 1.6, 'line-dasharray': [3, 2] },
      });
      map.addLayer({
        id: 'draft-line', type: 'line', source: 'draft',
        paint: { 'line-color': '#FFFFFF', 'line-width': 2, 'line-dasharray': [2, 1.5] },
      });
      for (const id of ['items-flat', 'items-simple', 'items-sel', 'roads-cl', 'sections']) map.addSource(id, { type: 'geojson', data: EMPTY });
      map.addLayer({
        id: 'items-flat', type: 'fill', source: 'items-flat',
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': ['match', ['get', 'kind'], 'zone', 0.35, 'road', 0.9, 0.8],
          'fill-outline-color': ['match', ['get', 'kind'], 'zone', '#E5645A', '#222'],
        },
      });
      // Simple style / fallback: plain extrusions drawn by MapLibre itself
      map.addLayer({
        id: 'items-simple', type: 'fill-extrusion', source: 'items-simple',
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-opacity': 0.95,
        },
      });
      map.addLayer({
        id: 'roads-cl', type: 'line', source: 'roads-cl',
        paint: { 'line-color': '#F2F2F2', 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 0.5, 20, 2], 'line-dasharray': [4, 4] },
      });
      map.addLayer({ id: 'items-sel-fill', type: 'fill', source: 'items-sel', paint: { 'fill-color': '#0e5f6b', 'fill-opacity': 0.55 } });
      map.addLayer({ id: 'items-sel', type: 'line', source: 'items-sel', paint: { 'line-color': '#0a4a54', 'line-width': 2.5 } });
      map.addLayer({
        id: 'sections', type: 'line', source: 'sections',
        paint: {
          'line-color': ['case', ['get', 'sel'], '#0a4a54', '#E0A23A'],
          'line-width': ['case', ['get', 'sel'], 3.5, 1.5],
          'line-dasharray': [4, 3],
          'line-opacity': 0.95,
        },
      });
      map.addLayer(yard.current);
      map.addLayer({
        id: 'calib-pt', type: 'circle', source: 'calib',
        paint: { 'circle-radius': 7, 'circle-color': '#E0A23A', 'circle-stroke-color': '#000', 'circle-stroke-width': 2 },
      });
      loaded.current = true;
      setReady(true); // re-render so the effects paint the persisted state
    });

    map.on('moveend', () => {
      if (spinning.current) return; // the orbit moves the camera every frame
      const c = map.getCenter();
      useProject.getState().set({ view: { center: [c.lng, c.lat], zoom: map.getZoom() } });
    });

    map.on('click', (e) => {
      const s = useProject.getState();
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
      if (s.mode === 'draw') {
        const first = s.boundary[0];
        if (first && s.boundary.length >= 3) {
          const fp = map.project(first);
          if (Math.hypot(fp.x - e.point.x, fp.y - e.point.y) < 12) return s.closeBoundary();
        }
        s.addVertex(p);
      } else if (s.mode === 'calib-map') {
        s.pickMapPoint(p);
      } else if (!dragged.current && !boxed.current && !e.originalEvent.shiftKey && !onMarker(e) && !hitItem(e.point)) {
        s.select(null);
      }
    });

    const dragged = { current: false };
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'tip', offset: 14 });
    let dragging: [number, number] | null = null;
    /**
     * Geometric picking on item footprints. (An invisible fill-extrusion layer used to do this, but
     * it still wrote depth exactly on the model surfaces and hid the 3D models on some GPUs.)
     * Equipment wins over roads / parking / zones; among equipment the smallest footprint wins.
     */
    function pickAt(pt: maplibregl.PointLike): Item | null {
      const s = useProject.getState();
      if (!s.origin || !s.items.length) return null;
      const ll = map.unproject(pt);
      const p = toLocal([ll.lng, ll.lat], s.origin);
      const hits = s.items.filter((i) => pointInPolygon(p, corners(i)));
      hits.sort((a, b) => Number(FLAT.has(a.kind)) - Number(FLAT.has(b.kind)) || a.l * a.w - b.l * b.w);
      return hits[0] ?? null;
    }
    function hitItem(pt: maplibregl.PointLike): string | null {
      return pickAt(pt)?.id ?? null;
    }
    const onMarker = (e: maplibregl.MapMouseEvent) => !!(e.originalEvent.target as HTMLElement | null)?.closest?.('.maplibregl-marker');
    const boxed = { current: false };
    let boxStart: maplibregl.Point | null = null;
    let boxAdd = false; // shift held: add to the current selection instead of replacing it
    const boxEl = document.createElement('div');
    boxEl.className = 'selbox';
    map.getCanvasContainer().appendChild(boxEl);
    map.on('mousedown', (e) => {
      const s = useProject.getState();
      dragged.current = false;
      boxed.current = false;
      if (onMarker(e)) return; // resize handles and boundary corners drag themselves
      if (s.mode !== 'idle' || !s.origin) return;
      const id = hitItem(e.point);
      const shift = e.originalEvent.shiftKey;
      if (shift && id) {
        e.preventDefault();
        s.toggleSelect(id); // shift-click adds / removes a block
        boxed.current = true;
        return;
      }
      if (!id && (shift || areaRef.current)) {
        e.preventDefault();
        boxStart = e.point; // drag on empty ground: box select
        boxAdd = shift;
        map.dragPan.disable();
        return;
      }
      if (!id) return;
      e.preventDefault();
      // grabbing anything already selected drags the whole selection
      if (!selectionIds(s.items, s.selected, s.multi).has(id)) s.select(id);
      startDrag(e.originalEvent.clientX, e.originalEvent.clientY);
    });
    map.on('mousemove', (e) => {
      if (!boxStart) return;
      const [a, b] = [boxStart, e.point];
      Object.assign(boxEl.style, {
        display: 'block', left: `${Math.min(a.x, b.x)}px`, top: `${Math.min(a.y, b.y)}px`,
        width: `${Math.abs(a.x - b.x)}px`, height: `${Math.abs(a.y - b.y)}px`,
      });
    });
    map.on('mouseup', (e) => {
      if (!boxStart) return;
      const a = boxStart;
      boxStart = null;
      boxEl.style.display = 'none';
      map.dragPan.enable();
      boxed.current = true;
      if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 4) return;
      const s = useProject.getState();
      const [x0, x1, y0, y1] = [Math.min(a.x, e.point.x), Math.max(a.x, e.point.x), Math.min(a.y, e.point.y), Math.max(a.y, e.point.y)];
      // everything whose centre falls inside the box
      const keep = s.items
        .filter((i) => {
          if (i.kind === 'zone' || i.kind === 'road' || !s.origin) return false; // roads stay put; click one to move it
          const q = map.project(fromLocal([i.cx, i.cy], s.origin));
          return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
        })
        .map((i) => i.id);
      s.selectMany([...new Set([...(boxAdd && s.selected ? [s.selected] : []), ...(boxAdd ? s.multi : []), ...keep])]);
    });
    map.on('mousemove', (e) => {
      const s = useProject.getState();
      if (dragging || boxStart) return;
      if (s.mode !== 'idle') return;
      const f = pickAt(e.point);
      map.getCanvas().style.cursor = f ? 'move' : areaRef.current ? 'crosshair' : '';
      if (f) tip.setLngLat(e.lngLat).setText(f.label + (f.section ? ` · Section ${f.section}` : '')).addTo(map);
      else tip.remove();
    });
    /**
     * Drag the current selection. Window listeners (so a drag that starts on a section label or
     * leaves the canvas keeps working) and at most one store update per animation frame.
     */
    let target: [number, number] | null = null;
    let raf = 0;
    const localAt = (cx: number, cy: number) => {
      const r = map.getCanvas().getBoundingClientRect();
      const ll = map.unproject([cx - r.left, cy - r.top]);
      return toLocal([ll.lng, ll.lat], useProject.getState().origin!);
    };
    const step = () => {
      raf = 0;
      const s = useProject.getState();
      if (!dragging || !target) return;
      const dx = target[0] - dragging[0];
      const dy = target[1] - dragging[1];
      if (Math.hypot(dx, dy) < 0.05) return;
      if (!s.dragging) s.set({ dragging: true });
      s.moveSelection(dx, dy);
      dragging = target;
      dragged.current = true;
    };
    const onMove = (ev: MouseEvent) => {
      target = localAt(ev.clientX, ev.clientY);
      if (!raf) raf = requestAnimationFrame(step);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (raf) cancelAnimationFrame(raf), step();
      dragging = null;
      target = null;
      map.dragPan.enable();
      tip.remove();
      const st = useProject.getState();
      if (st.dragging) st.set({ dragging: false });
      if (dragged.current) st.makeRoom([...(st.selected ? [st.selected] : []), ...st.multi]);
    };
    function startDrag(clientX: number, clientY: number) {
      const s = useProject.getState();
      if (!s.origin) return;
      s.checkpoint(); // one undo step per drag
      dragged.current = false;
      dragging = localAt(clientX, clientY);
      map.dragPan.disable();
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
    beginDrag.current = startDrag;
    map.on('dblclick', (e) => {
      const s = useProject.getState();
      if (s.mode === 'draw') {
        e.preventDefault();
        s.closeBoundary();
      }
    });
    map.on('mousemove', (e) => {
      if (useProject.getState().mode !== 'draw') return;
      cursor.current = [e.lngLat.lng, e.lngLat.lat];
      paintDraft();
    });

    function paintDraft() {
      const s = useProject.getState();
      const m = mapRef.current;
      if (!m || !loaded.current) return;
      const pts = s.mode === 'draw' && cursor.current ? [...s.boundary, cursor.current] : [];
      src(m, 'draft')?.setData(
        pts.length >= 2 ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } }]) : EMPTY,
      );
    }

    const onKey = (ev: KeyboardEvent) => {
      const s = useProject.getState();
      const typing = (ev.target as HTMLElement | null)?.closest?.('input, textarea, select');
      if (!typing && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (ev.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (!typing && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'y') {
        ev.preventDefault();
        s.redo();
        return;
      }
      if (!typing && s.mode === 'idle' && s.selected && (ev.key === 'Delete' || ev.key === 'Backspace')) {
        ev.preventDefault();
        s.deleteSelection();
        return;
      }
      if (ev.key === 'Escape' && s.mode !== 'idle') s.set({ mode: 'idle' });
      if (ev.key === 'Enter' && s.mode === 'draw') s.closeBoundary();
      if (ev.key === 'Backspace' && s.mode === 'draw' && s.boundary.length) s.deleteVertex(s.boundary.length - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      map.remove();
    };
  }, []);

  // ---- boundary, usable, draft
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    const geom: Feature[] =
      closed && boundary.length >= 3
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [closeRing(boundary)] } }]
        : boundary.length >= 2
          ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: boundary } }]
          : [];
    src(map, 'boundary')?.setData(fc(geom));
    src(map, 'usable')?.setData(site.usable ? fc([site.usable]) : EMPTY);
    if (mode !== 'draw') src(map, 'draft')?.setData(EMPTY);
  });

  // ---- vertex handles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markers.current.forEach((m) => m.remove());
    markers.current = boundary.map((p, i) => {
      const dot = document.createElement('div');
      dot.className = 'vertex' + (i === 0 && mode === 'draw' ? ' vertex-first' : '');
      dot.title = 'Drag to move · right-click to delete';
      dot.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        useProject.getState().deleteVertex(i);
      });
      if (i === 0 && mode === 'draw')
        dot.addEventListener('click', (ev) => {
          ev.stopPropagation();
          useProject.getState().closeBoundary();
        });
      const m = new maplibregl.Marker({ element: dot, draggable: true }).setLngLat(p).addTo(map);
      m.on('drag', () => {
        const ll = m.getLngLat();
        useProject.getState().moveVertex(i, [ll.lng, ll.lat]);
      });
      return m;
    });
  }, [boundary.length, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    boundary.forEach((p, i) => markers.current[i]?.setLngLat(p));
  }, [boundary]);

  // ---- cursor + double-click zoom per mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const picking = mode === 'draw' || mode === 'calib-map';
    map.getCanvas().style.cursor = picking ? 'crosshair' : '';
    if (picking) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    if (mode !== 'draw') cursor.current = null;
  }, [mode]);

  // ---- basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    const sat = basemap === 'satellite' ? 'visible' : 'none';
    map.setLayoutProperty('sat', 'visibility', sat);
    map.setLayoutProperty('labels', 'visibility', sat);
    map.setLayoutProperty('osm', 'visibility', basemap === 'streets' ? 'visible' : 'none');
  });

  // ---- photo overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    const show = photo && photoUrl && photo.placement;
    const existing = map.getSource('photo') as ImageSource | undefined;
    if (!show) {
      if (map.getLayer('photo')) map.removeLayer('photo');
      if (existing) map.removeSource('photo');
      return;
    }
    const coordinates = photoCorners(photo.placement!, photo.w, photo.h);
    if (!existing) {
      map.addSource('photo', { type: 'image', url: photoUrl, coordinates });
      map.addLayer({ id: 'photo', type: 'raster', source: 'photo', paint: { 'raster-fade-duration': 0 } }, 'boundary-fill');
    } else if ((existing as unknown as { url: string }).url !== photoUrl) {
      existing.updateImage({ url: photoUrl, coordinates });
    } else {
      existing.setCoordinates(coordinates);
    }
    map.setPaintProperty('photo', 'raster-opacity', photo.opacity);
    map.setLayoutProperty('photo', 'visibility', photo.visible ? 'visible' : 'none');
  });

  // ---- noise map (18.12.26): banded levels as an image under the yard, the loudest buildings pinned
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    rxMarkers.current.forEach((m) => m.remove());
    rxMarkers.current = [];
    const drop = () => {
      for (const id of ['noise', 'noise-far']) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
    };
    drop(); // replaced rather than updated: updateImage aborts (and logs) a load still in flight
    if (!noise.on || !origin) return;
    const src = noiseSources(settled, sourceDb(noise));
    if (!src.length) return;
    // fades to 0 dB(A) `fadeM` outside the yard (display calibration, see engine/noise.ts)
    const g = noiseGrid(src, 300, noiseRes.fadeM + 20, noiseRes.alpha);
    const paint = (id: string, g: NonNullable<ReturnType<typeof noiseGrid>>, keep: (db: number) => boolean) => {
      const cv = document.createElement('canvas');
      cv.width = g.nx;
      cv.height = g.ny;
      const ctx = cv.getContext('2d')!;
      const img = ctx.createImageData(g.nx, g.ny);
      for (let k = 0; k < g.db.length; k++) {
        const v = g.db[k]!;
        if (!keep(v)) continue;
        const b = NOISE_BANDS.find((x) => v >= x.min);
        if (!b) continue;
        img.data[k * 4] = b.rgb[0];
        img.data[k * 4 + 1] = b.rgb[1];
        img.data[k * 4 + 2] = b.rgb[2];
        img.data[k * 4 + 3] = 190;
      }
      ctx.putImageData(img, 0, 0);
      const x1 = g.x0 + g.nx * g.cell;
      const y1 = g.y0 + g.ny * g.cell;
      const coordinates = ([[g.x0, y1], [x1, y1], [x1, g.y0], [g.x0, g.y0]] as XY[]).map((q) => fromLocal(q, origin)) as [LngLat, LngLat, LngLat, LngLat];
      map.addSource(id, { type: 'image', url: cv.toDataURL(), coordinates });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0.72, 'raster-fade-duration': 0 } }, 'boundary-fill');
    };
    if (g) paint('noise', g, () => true);
    for (const r of noiseRes.receptors.slice(0, 6)) {
      if (!Number.isFinite(r.db) || r.db < 1) continue;
      const el = document.createElement('div');
      el.className = 'rxpin';
      el.textContent = `${r.db.toFixed(1)} dB`;
      el.title = `${r.name ?? r.kind}: ${r.db.toFixed(1)} dB(A), ${Math.round(r.distM)} m from the nearest battery or PCS`;
      rxMarkers.current.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(r.ll).addTo(map));
    }
  }, [noise.on, noise.state, noise.peakDb, noise.idleDb, settled, origin, noiseRes.receptors, noiseRes.fadeM, noiseRes.alpha, loaded.current]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- placed equipment
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    const bad = new Set(findings.filter((f) => f.level === 'error').flatMap((f) => f.ids));
    const sel = selectionIds(items, selected, multi);
    yard.current.update(items, origin, bad, sel);
    if (!origin || !items.length) {
      for (const id of ['items-flat', 'items-simple', 'items-sel', 'roads-cl']) src(map, id)?.setData(EMPTY);
      return;
    }
    const feats = itemFeatures(items, origin, bad, sel);
    src(map, 'items-flat')?.setData(fc(feats.flat));
    src(map, 'items-sel')?.setData(fc(feats.outline));
    const simple = modelStyle === 'simple' || !!modelFail;
    src(map, 'items-simple')?.setData(simple ? fc(feats.solid) : EMPTY);
    map.setLayoutProperty('items-simple', 'visibility', simple ? 'visible' : 'none');
    yard.current.enabled = !simple;
    map.triggerRepaint();
    src(map, 'roads-cl')?.setData(fc(feats.centre));
  }, [items, origin, findings, selected, multi, modelStyle, modelFail, loaded.current]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- auxiliary-analysis run (31.10.26): the containers shade through the thermal spectrum
  useEffect(() => {
    if (auxRun === null) return;
    let raf = 0;
    const tick = () => {
      yard.current.heat((performance.now() - auxRun) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      yard.current.heat(null);
    };
  }, [auxRun]);

  // ---- grid-behaviour run (11.11.26): pulses radiate from the transformers through the yard
  useEffect(() => {
    if (gridRun === null) return;
    let raf = 0;
    const tick = () => {
      yard.current.grid((performance.now() - gridRun) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      yard.current.grid(null);
    };
  }, [gridRun]);

  // ---- section outlines + "Section n" labels (click selects the section, drag moves it)
  const sections = useMemo(() => sectionSummaries(items), [items]);
  const secRef = useRef(sections);
  secRef.current = sections;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    const selIds = selectionIds(items, selected, multi);
    if (!origin || sections.length < 1) {
      sectionMarkers.current.forEach((m) => m.remove());
      sectionMarkers.current = [];
      src(map, 'sections')?.setData(EMPTY);
      return;
    }
    src(map, 'sections')?.setData(
      fc(sections.map((sec) => {
        const c = corners(sec.outline).map((p) => fromLocal(p, origin));
        const on = sec.ids.some((id) => selIds.has(id) && items.find((i) => i.id === id)?.kind === 'battery');
        return { type: 'Feature', properties: { sel: on }, geometry: { type: 'LineString', coordinates: [...c, c[0]!] } } as Feature;
      })),
    );
    // markers are kept between updates (a drag moves them every frame); only the count changes them
    while (sectionMarkers.current.length > sections.length) sectionMarkers.current.pop()!.remove();
    while (sectionMarkers.current.length < sections.length) {
      const k = sectionMarkers.current.length;
      const el = document.createElement('button');
      el.className = 'seclabel';
      el.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        const sec = secRef.current[k];
        if (!sec) return;
        useProject.getState().selectMany(sec.ids);
        beginDrag.current(ev.clientX, ev.clientY);
      });
      el.addEventListener('click', (ev) => ev.stopPropagation());
      sectionMarkers.current.push(new maplibregl.Marker({ element: el, anchor: 'bottom-left' }).setLngLat([0, 0]).addTo(map));
    }
    sections.forEach((sec, k) => {
      const m = sectionMarkers.current[k]!;
      const el = m.getElement();
      const text = `Section ${sec.n}`;
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('on', sec.ids.some((id) => selIds.has(id)));
      el.title = `${sec.batteries} × ${sec.model} · ${sec.energyMwh.toFixed(2)} MWh · ${sec.powerMw.toFixed(1)} MW${sec.mva ? ` · ${sec.mva} MVA` : ''} — click to select, drag to move the whole section`;
      m.setLngLat(fromLocal(corners(sec.outline)[3]!, origin)); // label on the outline corner
    });
  }, [sections, origin, selected, multi]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- edge handles: drag an edge of a road / substation / building / parking / zone to resize it
  const sel1 = multi.length ? undefined : items.find((i) => i.id === selected);
  const resizable = sel1 && RESIZABLE.has(sel1.kind) ? sel1 : null;
  useEffect(() => {
    const map = mapRef.current;
    handles.current.forEach((m) => m.remove());
    handles.current = [];
    if (!map || !resizable || !origin) return;
    const id = resizable.id;
    handles.current = (['l+', 'l-', 'w+', 'w-'] as const).map((edge) => {
      const el = document.createElement('div');
      el.className = `handle ${edge[0]}`;
      el.title = 'Drag to resize';
      const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([0, 0]).addTo(map);
      m.on('dragstart', () => useProject.getState().checkpoint());
      m.on('dragend', () => useProject.getState().makeRoom([id]));
      m.on('drag', () => {
        const s = useProject.getState();
        if (!s.origin) return;
        const ll = m.getLngLat();
        s.resizeEdge(id, edge, toLocal([ll.lng, ll.lat], s.origin));
      });
      return m;
    });
  }, [resizable?.id, origin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!resizable || !origin || handles.current.length !== 4) return;
    const t = (resizable.rot * Math.PI) / 180;
    const ux = [Math.cos(t), Math.sin(t)];
    const uy = [-Math.sin(t), Math.cos(t)];
    const at = (u: number[], d: number) => fromLocal([resizable.cx + u[0]! * d, resizable.cy + u[1]! * d], origin);
    const pos = [at(ux, resizable.l / 2), at(ux, -resizable.l / 2), at(uy, resizable.w / 2), at(uy, -resizable.w / 2)];
    handles.current.forEach((m, k) => {
      // don't fight the handle the user is dragging
      if (!(m as unknown as { _isDragging?: boolean })._isDragging) m.setLngLat(pos[k]!);
    });
  });

  useEffect(() => {
    if (!view3d) stopSpin();
    mapRef.current?.easeTo({ pitch: view3d ? 60 : 0, bearing: view3d ? -20 : 0, duration: 700 });
  }, [view3d]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- slow 3D orbit (Aditya, 20.10.26): starts when a layout is first generated and whenever the
  // 3D button is pressed; any click, drag, scroll, touch or key press stops it
  const spinSeq = useProject((s) => s.spinSeq);
  const secLabels = useProject((s) => s.secLabels);
  useEffect(() => {
    mapRef.current?.getContainer().classList.toggle('nolabels', !secLabels);
  }, [secLabels]);
  const spinRaf = useRef(0);
  const spinning = useRef(false);
  function stopSpin() {
    mapRef.current?.getContainer().classList.remove('spinning');
    spinning.current = false;
    cancelAnimationFrame(spinRaf.current);
    spinRaf.current = 0;
  }
  useEffect(() => {
    const stop = () => spinning.current && stopSpin();
    const opts = { capture: true } as const;
    window.addEventListener('pointerdown', stop, opts);
    window.addEventListener('wheel', stop, opts);
    window.addEventListener('keydown', stop, opts);
    window.addEventListener('touchstart', stop, opts);
    return () => {
      window.removeEventListener('pointerdown', stop, opts);
      window.removeEventListener('wheel', stop, opts);
      window.removeEventListener('keydown', stop, opts);
      window.removeEventListener('touchstart', stop, opts);
    };
  }, []);
  useEffect(() => {
    const map = mapRef.current;
    if (!spinSeq || !map) return;
    stopSpin();
    const s = useProject.getState();
    const gen = s.items.filter((i) => i.generated);
    if (!s.origin || !gen.length) return;
    // frame the layout, tilted, then orbit about its centre
    const pts = gen.flatMap((i) => corners(i)).map((p) => fromLocal(p, s.origin!));
    const lons = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    const bounds: [[number, number], [number, number]] = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
    const cam = map.cameraForBounds(bounds, { padding: 90 });
    const center = cam?.center ?? map.getCenter();
    const zoom = Math.min(19.2, (cam?.zoom ?? map.getZoom()) + 0.4);
    spinning.current = true;
    map.getContainer().classList.add('spinning'); // section labels hide while the view orbits
    map.easeTo({ center, zoom, pitch: 60, bearing: map.getBearing(), duration: 1200 });
    const begin = performance.now() + 1250;
    let last = 0;
    const step = (t: number) => {
      if (!spinning.current) return;
      if (t >= begin) {
        if (last) map.setBearing(map.getBearing() + (t - last) * 0.006); // ≈ 6° a second
        last = t;
      }
      spinRaf.current = requestAnimationFrame(step);
    };
    spinRaf.current = requestAnimationFrame(step);
  }, [spinSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // first time a layout appears (generate / fill the plot): switch to 3D and start the orbit
  const hadLayout = useRef<boolean | null>(null);
  useEffect(() => {
    const has = items.some((i) => i.generated);
    if (hadLayout.current === false && has) useProject.getState().set({ view3d: true, spinSeq: useProject.getState().spinSeq + 1 });
    hadLayout.current = has;
  }, [items]);

  // ---- calibration points on the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded.current) return;
    src(map, 'calib')?.setData(
      fc(calibGeo.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }))),
    );
  });

  // ---- fly-to requests
  useEffect(() => {
    if (flyTo) mapRef.current?.flyTo({ center: flyTo.center, zoom: flyTo.zoom, essential: true });
  }, [flyTo]);

  return (
    <>
      <div ref={el} className="map" />
      <div className="viewtoggle seltool">
        <button className={secLabels ? 'on' : ''} title="Show or hide the Section labels on the map" onClick={() => useProject.getState().set({ secLabels: !secLabels })}>
          Section labels
        </button>
        <button
          className={areaTool ? 'on' : ''}
          title="Drag a box on the map to select any number of units (hold Shift to add to the selection). Shift-click a unit to add or remove it."
          onClick={() => setAreaTool(!areaTool)}
        >
          ⬚ Select area
        </button>
      </div>
    </>
  );
}
