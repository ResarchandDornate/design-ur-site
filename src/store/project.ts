/**
 * The store holds only facts the user chose. Everything else (areas, unit
 * counts, fit) is derived on demand in selectors — same rule as the Sizer.
 */
import { DEFAULT_NOISE, type NoiseSettings } from '../engine/noise';
import { DEFAULT_TOPO, type AquaTopology, type Connection } from '../engine/layout/aqua';
import { create } from 'zustand';
import { DEFAULT_GRID, type GridSettings } from '../engine/gridBehaviour';
import { persist, type PersistStorage } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { batteriesOf, type Family } from '../data/catalog';
import { PRESETS, UNITYESS_STANDARD, type RuleKey, type RuleValues } from '../data/rules';
import type { LngLat, XY } from '../engine/geo';
import type { PhotoPlacement } from '../engine/georef';
import type { Basis, Coupling } from '../engine/sizing';
import type { Item, Kind, LayoutOption } from '../engine/layout/types';
import { corners, polyDistance, rotatePoint } from '../engine/rect';
import type { Spacing } from '../engine/layout/blocks';
import { DEFAULT_TRF, type TrfSettings } from '../engine/layout/transformers';
import type { Contact } from '../services/leads';
import { DEFAULT_CABLES, type CableSettings } from '../engine/cables';

export type Mode = 'idle' | 'draw' | 'calib-photo' | 'calib-map';
export type Basemap = 'satellite' | 'streets';

export interface PhotoMeta {
  name: string;
  w: number;
  h: number;
  placement: PhotoPlacement | null;
  opacity: number;
  visible: boolean;
}

interface State {
  projectName: string;
  customer: string;
  view: { center: LngLat; zoom: number };
  basemap: Basemap;
  boundary: LngLat[];
  boundaryClosed: boolean;
  mode: Mode;
  photo: PhotoMeta | null;
  photoUrl: string | null; // object URL, not persisted (photo lives in IndexedDB)
  calibPx: XY[]; // photo pixels picked so far
  calibGeo: LngLat[]; // map points picked so far
  family: Family;
  skuKey: string;
  requiredMwh: number;
  /** how the user sizes the site (18.12.26): fill the drawn plot, or place a target number of batteries / MWh / MW */
  sizeBy: 'plot' | 'target';
  powerMw: number | null;
  basis: Basis;
  presetId: string;
  rules: RuleValues;
  flyTo: { center: LngLat; zoom: number; seq: number } | null;
  coupling: Coupling;
  groupSize: number;
  aquaTopo: AquaTopology; // Aqua 4 cabinet topology (19.12.26)
  connection: Connection; // Aqua 4 grid connection: 415 V LT direct or step-up to 11 / 33 kV
  origin: LngLat | null; // local metre frame of `items`
  items: Item[];
  options: LayoutOption[]; // generated alternatives (not persisted)
  optionId: string | null;
  selected: string | null; // primary item id (drives the edit panel)
  multi: string[]; // further selected items (shift-click / box select / a whole section)
  view3d: boolean;
  modelStyle: 'detailed' | 'simple'; // simple = plain map extrusions (works in every browser)
  modelFail: string | null;
  dragging: boolean; // a map drag is in progress (checks and side panels wait for the drop)
  notice: { text: string; seq: number } | null; // short message with Undo (tab-local)
  auxRun: number | null; // start time (ms) of the auxiliary-analysis run on the map (tab-local)
  gridRun: number | null; // start time (ms) of the grid-behaviour run on the map (tab-local)
  grid: GridSettings; // grid screening inputs (11.11.26)
  noise: NoiseSettings; // noise map (18.12.26)
  spinSeq: number; // bump to start the slow 3D orbit around the layout (any interaction stops it)
  contact: Contact | null; // who started this project (session only until the lead database exists) // why detailed models were disabled in this browser (not persisted)
  spacing: Spacing | null; // null = the rule-set minimums
  trf: TrfSettings;
  cable: CableSettings; // version 2 cable schedule settings
  cableView: { show: boolean; dc: boolean; lvac: boolean; aux: boolean };
  secLabels: boolean; // show the "Section n" tags on the map
  past: Item[][]; // undo stack (items snapshots), not persisted
  future: Item[][];
}

interface Actions {
  set: (p: Partial<State>) => void;
  setFamily: (f: Family) => void;
  setRule: (k: RuleKey, v: number) => void;
  applyPreset: (id: string) => void;
  addVertex: (p: LngLat) => void;
  moveVertex: (i: number, p: LngLat) => void;
  deleteVertex: (i: number) => void;
  closeBoundary: () => void;
  clearBoundary: () => void;
  startCalibration: () => void;
  pickPhotoPoint: (px: XY) => void;
  pickMapPoint: (p: LngLat) => void;
  fly: (center: LngLat, zoom?: number) => void;
  setOptions: (options: LayoutOption[], origin: LngLat, preferId?: string | null) => void;
  applyOption: (id: string) => void;
  select: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  selectMany: (ids: string[]) => void;
  moveSelection: (dx: number, dy: number) => void;
  rotateSelection: (deg: number) => void;
  deleteSelection: () => void;
  moveIds: (ids: string[], dx: number, dy: number) => void; // no checkpoint: call checkpoint() at drag start
  deleteIds: (ids: string[]) => void;
  updateItem: (id: string, patch: Partial<Item>) => void;
  addItem: (item: Omit<Item, 'id'>, origin: LngLat) => void;
  clearLayout: () => void;
  /** contact null = Bypass: a new project without customer details */
  newProject: (contact: Contact | null, projectName: string) => void;
  rotateLayout: (deg: number) => void;
  checkpoint: () => void;
  /** Remove every BESS section the given site objects sit on, so they slot into that space. */
  makeRoom: (ids: string[]) => void;
  undo: () => void;
  redo: () => void;
  resizeEdge: (id: string, edge: 'l+' | 'l-' | 'w+' | 'w-', toLocal: [number, number]) => void;
}

/** Ids moved together: each selected item expands to its whole generated block. */
export function selectionIds(items: Item[], id: string | null, multi: string[] = []): Set<string> {
  const out = new Set<string>();
  for (const one of [id, ...multi]) {
    if (!one) continue;
    const it = items.find((i) => i.id === one);
    if (!it) continue;
    if (it.group && it.kind !== 'road') items.filter((i) => i.group === it.group).forEach((i) => out.add(i.id));
    else out.add(one);
  }
  return out;
}

let seq = 0;
/** Site objects that clear BESS sections when dropped on them. */
const MAKES_ROOM = new Set<Kind>(['parking', 'building', 'mcr', 'substation']);

let lastEdit = 0;
const newId = (k: Kind) => `${k.toUpperCase()}-${Date.now().toString(36)}${(seq++).toString(36)}`;

const firstSku = (f: Family) => batteriesOf(f)[0]!.key;

const DEFAULTS = {
  projectName: 'New site',
  customer: '',
  view: { center: [78.9629, 22.5937], zoom: 4.2 },
  basemap: 'satellite',
  boundary: [],
  boundaryClosed: false,
  mode: 'idle',
  photo: null,
  photoUrl: null,
  calibPx: [],
  calibGeo: [],
  family: 'Ultima',
  skuKey: firstSku('Ultima'),
  requiredMwh: 20,
  sizeBy: 'plot',
  powerMw: null,
  basis: 'delivered',
  presetId: 'unityess',
  rules: UNITYESS_STANDARD,
  flyTo: null,
  coupling: '1:1',
  groupSize: 6,
  aquaTopo: DEFAULT_TOPO,
  connection: 'lt' as Connection,
  origin: null,
  items: [],
  options: [],
  optionId: null,
  selected: null,
  multi: [],
  view3d: false,
  modelStyle: 'detailed',
  modelFail: null,
  dragging: false,
  notice: null,
  auxRun: null as number | null,
  gridRun: null as number | null,
  grid: DEFAULT_GRID,
  noise: DEFAULT_NOISE,
  spinSeq: 0,
  spacing: null,
  trf: DEFAULT_TRF,
  cable: DEFAULT_CABLES,
  cableView: { show: true, dc: true, lvac: true, aux: true },
  secLabels: true,
  past: [],
  future: [],
  contact: null as Contact | null,
} satisfies State;

/**
 * localStorage writes are debounced: persisting on every drag step serialised the whole
 * project dozens of times a second. Pending state is flushed when the page closes.
 */
let pending: [string, unknown] | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const flush = () => {
  clearTimeout(timer);
  if (!pending) return;
  try {
    localStorage.setItem(pending[0], JSON.stringify(pending[1]));
  } catch {
    /* storage full or blocked: keep working in memory */
  }
  pending = null;
};
if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);
const storage: PersistStorage<unknown> = {
  getItem: (n) => {
    try {
      const v = localStorage.getItem(n);
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  },
  setItem: (n, v) => {
    pending = [n, v];
    clearTimeout(timer);
    timer = setTimeout(flush, 500);
  },
  removeItem: (n) => localStorage.removeItem(n),
};

export const useProject = create<State & Actions>()(
  persist(
    (set, get) => ({
      ...DEFAULTS,

      set: (p) => set(p),
      setFamily: (family) => set({ family, skuKey: firstSku(family) }),
      setRule: (k, v) => set({ rules: { ...get().rules, [k]: v }, presetId: 'custom' }),
      applyPreset: (id) => {
        const p = PRESETS.find((x) => x.id === id);
        if (p) set({ presetId: id, rules: { ...p.values } });
      },
      addVertex: (p) => set({ boundary: [...get().boundary, p] }),
      moveVertex: (i, p) => set({ boundary: get().boundary.map((q, j) => (j === i ? p : q)) }),
      deleteVertex: (i) => {
        const b = get().boundary.filter((_, j) => j !== i);
        set({ boundary: b, boundaryClosed: get().boundaryClosed && b.length >= 3 });
      },
      closeBoundary: () => {
        if (get().boundary.length >= 3) set({ boundaryClosed: true, mode: 'idle' });
      },
      clearBoundary: () => set({ boundary: [], boundaryClosed: false }),
      startCalibration: () => set({ mode: 'calib-photo', calibPx: [], calibGeo: [] }),
      pickPhotoPoint: (px) => set({ calibPx: [...get().calibPx, px], mode: 'calib-map' }),
      pickMapPoint: (p) => {
        const calibGeo = [...get().calibGeo, p];
        set({ calibGeo, mode: calibGeo.length >= 2 ? 'idle' : 'calib-photo' });
      },
      fly: (center, zoom = 17) => set({ flyTo: { center, zoom, seq: (get().flyTo?.seq ?? 0) + 1 } }),
      checkpoint: () => {
        const past = [...get().past, get().items].slice(-60);
        set({ past, future: [] });
      },
      makeRoom: (ids) => {
        const items = get().items;
        const objs = items.filter((i) => ids.includes(i.id) && MAKES_ROOM.has(i.kind));
        if (!objs.length) return;
        // whole sections only, so the rest of the topology stays intact (Aditya, 20.10.26)
        const hit = new Set<number>();
        for (const o of objs) {
          const po = corners(o);
          for (const i of items) if (i.section !== undefined && i.generated && polyDistance(po, corners(i)) <= 0) hit.add(i.section);
        }
        if (!hit.size) return;
        const gone = items.filter((i) => i.section !== undefined && hit.has(i.section));
        const bats = gone.filter((i) => i.kind === 'battery').length;
        get().checkpoint(); // Undo brings the section back and keeps the object where it was dropped
        set({
          items: items.filter((i) => !(i.section !== undefined && hit.has(i.section))),
          notice: {
            text: `Removed section${hit.size > 1 ? 's' : ''} ${[...hit].sort((a, b) => a - b).join(', ')} (${bats} ${bats === 1 ? 'battery' : 'batteries'}) to make room for the ${objs[0]!.label.split(' · ')[0]!.toLowerCase()}.`,
            seq: (get().notice?.seq ?? 0) + 1,
          },
        });
      },
      undo: () => {
        const { past, items, future } = get();
        if (!past.length) return;
        set({ items: past[past.length - 1]!, past: past.slice(0, -1), future: [items, ...future].slice(0, 60), selected: null, multi: [] });
      },
      redo: () => {
        const { past, items, future } = get();
        if (!future.length) return;
        set({ items: future[0]!, future: future.slice(1), past: [...past, items].slice(-60), selected: null, multi: [] });
      },
      setOptions: (options, origin, preferId) => {
        get().checkpoint();
        const manual = get().items.filter((i) => !i.generated);
        const first = options.find((o) => o.fits && o.id === preferId) ?? options.find((o) => o.fits);
        set({
          options,
          origin,
          optionId: first?.id ?? null,
          items: first ? [...manual, ...first.items] : manual,
          selected: null,
          multi: [],
        });
      },
      applyOption: (id) => {
        const o = get().options.find((x) => x.id === id);
        if (!o) return;
        get().checkpoint();
        set({ optionId: id, items: [...get().items.filter((i) => !i.generated), ...o.items], selected: null, multi: [] });
      },
      select: (selected) => set({ selected, multi: [] }),
      toggleSelect: (id) => {
        const { selected, multi, items } = get();
        if (!selected) return set({ selected: id, multi: [] });
        const ids = selectionIds(items, selected, multi);
        if (ids.has(id)) {
          // drop the block containing `id`
          const g = items.find((i) => i.id === id)?.group;
          const keep = [selected, ...multi].filter((x) => x !== id && (!g || items.find((i) => i.id === x)?.group !== g));
          return set({ selected: keep[0] ?? null, multi: keep.slice(1) });
        }
        set({ multi: [...multi, id] });
      },
      selectMany: (ids) => set({ selected: ids[0] ?? null, multi: ids.slice(1) }),
      moveSelection: (dx, dy) => {
        const ids = selectionIds(get().items, get().selected, get().multi);
        set({ items: get().items.map((i) => (ids.has(i.id) ? { ...i, cx: i.cx + dx, cy: i.cy + dy } : i)) });
      },
      rotateSelection: (deg) => {
        get().checkpoint();
        const items = get().items;
        const ids = selectionIds(items, get().selected, get().multi);
        const sel = items.filter((i) => ids.has(i.id));
        if (!sel.length) return;
        const c: [number, number] = [sel.reduce((a, i) => a + i.cx, 0) / sel.length, sel.reduce((a, i) => a + i.cy, 0) / sel.length];
        set({
          items: items.map((i) => {
            if (!ids.has(i.id)) return i;
            const [cx, cy] = rotatePoint([i.cx, i.cy], c, deg);
            return { ...i, cx, cy, rot: (i.rot + deg + 360) % 360, frontDeg: i.frontDeg === undefined ? undefined : (i.frontDeg + deg + 360) % 360 };
          }),
        });
      },
      moveIds: (ids, dx, dy) => {
        const pick = new Set(ids);
        set({ items: get().items.map((i) => (pick.has(i.id) ? { ...i, cx: i.cx + dx, cy: i.cy + dy } : i)) });
      },
      deleteIds: (ids) => {
        get().checkpoint();
        const pick = new Set(ids);
        set({ items: get().items.filter((i) => !pick.has(i.id)), selected: null, multi: [] });
      },
      deleteSelection: () => {
        get().checkpoint();
        const ids = selectionIds(get().items, get().selected, get().multi);
        set({ items: get().items.filter((i) => !ids.has(i.id)), selected: null, multi: [] });
      },
      updateItem: (id, patch) => {
        // typing into a field: one undo step per burst of edits
        const now = Date.now();
        if (now - lastEdit > 1000) get().checkpoint();
        lastEdit = now;
        set({ items: get().items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
      },
      addItem: (item, origin) => {
        get().checkpoint();
        const id = newId(item.kind);
        set({ items: [...get().items, { ...item, id }], origin: get().origin ?? origin, selected: id, multi: [] });
      },
      rotateLayout: (deg) => {
        // spin every generated item about the layout's centre ("rotate on its axis")
        get().checkpoint();
        const items = get().items;
        const gen = items.filter((i) => i.generated);
        if (!gen.length) return;
        const xs = gen.flatMap((i) => [i.cx - i.l / 2, i.cx + i.l / 2]);
        const ys = gen.flatMap((i) => [i.cy - i.w / 2, i.cy + i.w / 2]);
        const c: [number, number] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
        set({
          items: items.map((i) => {
            if (!i.generated) return i;
            const [cx, cy] = rotatePoint([i.cx, i.cy], c, deg);
            return { ...i, cx, cy, rot: (i.rot + deg + 360) % 360, frontDeg: i.frontDeg === undefined ? undefined : (i.frontDeg + deg + 360) % 360 };
          }),
        });
      },
      resizeEdge: (id, edge, p) => {
        // drag one edge; the opposite edge stays put
        set({
          items: get().items.map((i) => {
            if (i.id !== id) return i;
            const t = (i.rot * Math.PI) / 180;
            const u: [number, number] = edge[0] === 'l' ? [Math.cos(t), Math.sin(t)] : [-Math.sin(t), Math.cos(t)];
            const half = edge[0] === 'l' ? i.l / 2 : i.w / 2;
            const sign = edge[1] === '+' ? 1 : -1;
            const fixed = [i.cx - sign * u[0] * half, i.cy - sign * u[1] * half];
            const along = Math.max(0.5, sign * ((p[0] - fixed[0]!) * u[0] + (p[1] - fixed[1]!) * u[1]));
            const cx = fixed[0]! + sign * u[0] * (along / 2);
            const cy = fixed[1]! + sign * u[1] * (along / 2);
            return edge[0] === 'l' ? { ...i, l: along, cx, cy } : { ...i, w: along, cx, cy };
          }),
        });
      },
      newProject: (contact, projectName) => {
        const keep = { basemap: get().basemap, modelStyle: get().modelStyle, modelFail: get().modelFail };
        if (get().photoUrl) URL.revokeObjectURL(get().photoUrl!);
        set({ ...DEFAULTS, ...keep, contact, projectName, customer: contact?.name ?? '', flyTo: null });
      },
      clearLayout: () => {
        get().checkpoint();
        set({ items: get().items.filter((i) => !i.generated), options: [], optionId: null, selected: null, multi: [] });
      },
    }),
    {
      name: 'unityess-site-designer/v2',
      storage: storage as PersistStorage<Partial<State>>,
      // rules saved before a key existed pick up its default
      merge: (saved, cur) => {
        const p = (saved ?? {}) as Partial<State>;
        return { ...cur, ...p, rules: { ...cur.rules, ...(p.rules ?? {}) }, cable: { ...cur.cable, ...(p.cable ?? {}) }, grid: { ...cur.grid, ...(p.grid ?? {}) }, noise: { ...cur.noise, ...(p.noise ?? {}) }, aquaTopo: { ...cur.aquaTopo, ...(p.aquaTopo ?? {}) } };
      },
      partialize: (s) => ({
        projectName: s.projectName,
        customer: s.customer,
        view: s.view,
        basemap: s.basemap,
        boundary: s.boundary,
        boundaryClosed: s.boundaryClosed,
        photo: s.photo,
        family: s.family,
        skuKey: s.skuKey,
        requiredMwh: s.requiredMwh,
        sizeBy: s.sizeBy,
        powerMw: s.powerMw,
        basis: s.basis,
        presetId: s.presetId,
        rules: s.rules,
        coupling: s.coupling,
        groupSize: s.groupSize,
        aquaTopo: s.aquaTopo,
        connection: s.connection,
        origin: s.origin,
        items: s.items,
        view3d: s.view3d,
        modelStyle: s.modelStyle,
        spacing: s.spacing,
        trf: s.trf,
        cable: s.cable,
        grid: s.grid,
        noise: s.noise,
        cableView: s.cableView,
        secLabels: s.secLabels,
      }),
    },
  ),
);

/** Fields that change on every drag or pan; panels that do not show them should not re-render. */
const VOLATILE = new Set<string>(['items', 'past', 'future', 'selected', 'multi', 'view', 'options', 'flyTo']);
/** Whole store minus the volatile fields — for side panels. */
export function useProjectUI() {
  return useProject(useShallow((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !VOLATILE.has(k))) as Omit<State & Actions, 'items' | 'past' | 'future' | 'selected' | 'multi' | 'view' | 'options' | 'flyTo'>));
}
