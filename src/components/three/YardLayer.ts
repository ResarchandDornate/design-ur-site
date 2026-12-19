/**
 * MapLibre custom layer that draws the yard with three.js in the map's own
 * GL context, so models sit on the satellite map in both 2D and 3D views.
 *
 * Frames: items are in local metres (x east, y north, z up) around `origin`.
 * The projection scales y by −s (north → mercator's south-pointing y); MapLibre's
 * own matrix carries the matching reflection, so triangle winding is preserved.
 *
 * Speed: identical items (same kind, product, size and front side) share one
 * template, drawn with InstancedMesh — one draw call per template part, not per
 * item. Moving items only rewrites instance matrices; nothing is rebuilt.
 */
import maplibregl, { type CustomLayerInterface } from 'maplibre-gl';
import * as THREE from 'three';
import type { LngLat } from '../../engine/geo';
import type { Item } from '../../engine/layout/types';
import { buildModel, frontFace } from './models';
import { loadLogo } from './textures';

interface Part {
  geo: THREE.BufferGeometry;
  mat: THREE.Material | THREE.Material[];
  local: THREE.Matrix4; // part placement inside the item frame
}
interface Template {
  parts: Part[];
  inst: THREE.InstancedMesh[];
  cap: number;
  items: Item[]; // what the instance matrices were last written from
}
interface Overlay {
  item: Item;
  flag: string;
  obj: THREE.Object3D;
}

const mm = (n: number) => Math.round(n * 1000);
const signature = (i: Item) => [i.kind, i.product ?? '', mm(i.l), mm(i.w), mm(i.h), mm(i.base), frontFace(i) ?? ''].join('|');

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_EDGES = new THREE.EdgesGeometry(UNIT_BOX);
const BAD_MAT = new THREE.MeshBasicMaterial({ color: '#e5645a', transparent: true, opacity: 0.38, depthWrite: false });
// selection: dark teal shading (Aditya, 20.10.26: selections must stand out on big sites)
const SEL_MAT = new THREE.LineBasicMaterial({ color: '#0a4a54' });
const SEL_FILL = new THREE.MeshBasicMaterial({ color: '#0e5f6b', transparent: true, opacity: 0.55, depthWrite: false });

// auxiliary-analysis run (31.10.26): each battery glows through a thermal spectrum, a wave sweeping across the yard
const HEAT_STOPS = ['#1f4fbf', '#1fb5d0', '#8fd3f4', '#f4d03f', '#f08c28', '#d63027'].map((c) => new THREE.Color(c));
const HEAT_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.62, depthWrite: false });
function heatColor(f: number, out: THREE.Color) {
  const x = Math.max(0, Math.min(1, f)) * (HEAT_STOPS.length - 1);
  const k = Math.min(HEAT_STOPS.length - 2, Math.floor(x));
  return out.copy(HEAT_STOPS[k]!).lerp(HEAT_STOPS[k + 1]!, x - k);
}

// grid-behaviour run (11.11.26): voltage-event pulses radiate from each step-up transformer through
// the PCS to the containers, deep navy at rest, teal to cyan at the front, a white flash at its edge
const GRID_STOPS = ['#0b2545', '#0e6f7c', '#19b6c9', '#7fe7f2', '#ffffff'].map((c) => new THREE.Color(c));
const GRID_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false });
function gridColor(f: number, out: THREE.Color) {
  const x = Math.max(0, Math.min(1, f)) * (GRID_STOPS.length - 1);
  const k = Math.min(GRID_STOPS.length - 2, Math.floor(x));
  return out.copy(GRID_STOPS[k]!).lerp(GRID_STOPS[k + 1]!, x - k);
}

export class YardLayer implements CustomLayerInterface {
  id = 'yard-3d';
  type = 'custom' as const;
  renderingMode = '3d' as const;
  private map?: maplibregl.Map;
  renderer?: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private root = new THREE.Group();
  private overlays = new Map<string, Overlay>();
  private protos = new Map<string, Part[] | null>(); // template geometry cache (null = flat item, no model)
  private tpls = new Map<string, Template>();
  private origin: LngLat | null = null;
  private count = 0;
  private batteries: Item[] = [];
  private heatMesh: THREE.InstancedMesh | null = null;
  private elec: Item[] = [];
  private elecDist: number[] = [];
  private gridMesh: THREE.InstancedMesh | null = null;

  constructor() {
    this.scene.add(this.root);
    // lights in the model frame: x east, y north, z up
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8170, 1.6);
    hemi.position.set(0, 0, 1); // sky is +z here, not three's default +y
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(-60, -80, 120); // from the south-west, high
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6);
    fill.position.set(80, 60, 60);
    this.scene.add(fill);
  }

  /** Called once if the detailed models cannot render in this browser (the map then falls back to simple blocks). */
  onFail: (reason: string) => void = () => {};
  failed: string | null = null;
  private fail(reason: string) {
    if (this.failed) return;
    this.failed = reason;
    console.error('[UnityESS YardLayer] 3D models disabled:', reason);
    this.onFail(reason);
  }

  onAdd(map: maplibregl.Map, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      this.renderer.autoClear = false;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      // shader compile failures do not throw in three.js: catch them here
      this.renderer.debug.onShaderError = (_gl, _prog, vs, fs) => {
        const log = (sh: WebGLShader) => (gl.getShaderInfoLog(sh) || '').trim().split('\n')[0];
        this.fail(`shader error: ${log(vs) || log(fs) || 'unknown'}`);
      };
      loadLogo(() => map.triggerRepaint());
    } catch (e) {
      this.fail(`WebGL renderer could not start (${(e as Error).message})`);
    }
  }

  onRemove() {
    this.clear();
    this.renderer?.dispose();
  }

  private clear() {
    for (const t of this.tpls.values()) t.inst.forEach((m) => (this.root.remove(m), m.dispose()));
    this.tpls.clear();
    for (const o of this.overlays.values()) this.root.remove(o.obj);
    this.overlays.clear();
  }

  private proto(it: Item, sig: string): Part[] | null {
    if (this.protos.has(sig)) return this.protos.get(sig)!;
    const model = buildModel(it);
    let parts: Part[] | null = null;
    if (model) {
      model.updateMatrixWorld(true);
      parts = [];
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          parts!.push({ geo: m.geometry, mat: m.material, local: m.matrixWorld.clone() });
        }
      });
    }
    this.protos.set(sig, parts);
    return parts;
  }

  /** Sync models with the store. Only templates whose items changed get new instance matrices. */
  update(items: Item[], origin: LngLat | null, bad: Set<string>, selected: Set<string>) {
    if (!origin || origin[0] !== this.origin?.[0] || origin[1] !== this.origin?.[1]) {
      this.clear();
      this.origin = origin;
    }
    // group by template
    const groups = new Map<string, Item[]>();
    for (const it of items) {
      const sig = signature(it);
      if (!this.proto(it, sig)) continue;
      const g = groups.get(sig);
      if (g) g.push(it);
      else groups.set(sig, [it]);
    }
    let n = 0;
    const M = new THREE.Matrix4();
    const P = new THREE.Matrix4();
    for (const [sig, list] of groups) {
      n += list.length;
      const parts = this.protos.get(sig)!;
      let t = this.tpls.get(sig);
      if (!t || list.length > t.cap) {
        if (t) t.inst.forEach((m) => (this.root.remove(m), m.dispose()));
        const cap = Math.max(list.length, Math.ceil((t?.cap ?? 0) * 1.5));
        const inst = parts.map((p) => {
          const m = new THREE.InstancedMesh(p.geo, p.mat, cap);
          m.frustumCulled = false; // custom projection; a yard is small anyway
          this.root.add(m);
          return m;
        });
        t = { parts, inst, cap, items: [] };
        this.tpls.set(sig, t);
      }
      const same = t.items.length === list.length && list.every((it, k) => t!.items[k] === it);
      if (same) continue;
      list.forEach((it, k) => {
        M.makeRotationZ((it.rot * Math.PI) / 180).setPosition(it.cx, it.cy, 0);
        t!.parts.forEach((p, j) => t!.inst[j]!.setMatrixAt(k, P.multiplyMatrices(M, p.local)));
      });
      for (const m of t.inst) {
        m.count = list.length;
        m.instanceMatrix.needsUpdate = true;
      }
      t.items = list;
    }
    for (const [sig, t] of this.tpls)
      if (!groups.has(sig)) {
        t.inst.forEach((m) => (this.root.remove(m), m.dispose()));
        this.tpls.delete(sig);
      }
    this.count = n;
    this.batteries = items.filter((i) => i.kind === 'battery');
    if (this.heatMesh) this.heat(null);
    this.elec = items.filter((i) => i.kind === 'battery' || i.kind === 'pcs' || i.kind === 'transformer');
    const srcs = items.filter((i) => i.kind === 'transformer');
    const cx = this.elec.reduce((a, i) => a + i.cx, 0) / Math.max(1, this.elec.length);
    const cy = this.elec.reduce((a, i) => a + i.cy, 0) / Math.max(1, this.elec.length);
    const from = srcs.length ? srcs.map((t) => [t.cx, t.cy]) : [[cx, cy]];
    this.elecDist = this.elec.map((i) => Math.min(...from.map(([x, y]) => Math.hypot(i.cx - x!, i.cy - y!))));
    if (this.gridMesh) this.grid(null);
    this.syncOverlays(items, bad, selected);
    this.map?.triggerRepaint();
  }

  /**
   * Thermal shading of every battery for the auxiliary-analysis run. `t` in seconds since the run
   * started; null removes it. Colours oscillate blue → cyan → light blue → yellow → orange → red
   * and back, phase-shifted along the yard so the change reads as a wave.
   */
  heat(t: number | null) {
    if (t === null) {
      if (this.heatMesh) {
        this.root.remove(this.heatMesh);
        this.heatMesh.dispose();
        this.heatMesh = null;
      }
      this.map?.triggerRepaint();
      return;
    }
    const list = this.batteries;
    if (!list.length) return;
    if (!this.heatMesh || this.heatMesh.count !== list.length) {
      if (this.heatMesh) (this.root.remove(this.heatMesh), this.heatMesh.dispose());
      const m = new THREE.InstancedMesh(UNIT_BOX, HEAT_MAT, list.length);
      m.frustumCulled = false;
      m.renderOrder = 2;
      const M = new THREE.Matrix4();
      list.forEach((it, k) => {
        const h = it.base + it.h + 0.06;
        M.compose(new THREE.Vector3(it.cx, it.cy, h / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (it.rot * Math.PI) / 180), new THREE.Vector3(it.l + 0.12, it.w + 0.12, h));
        m.setMatrixAt(k, M);
      });
      m.instanceMatrix.needsUpdate = true;
      this.heatMesh = m;
      this.root.add(m);
    }
    const xs = list.map((i) => i.cx + i.cy * 0.35);
    const lo = Math.min(...xs);
    const span = Math.max(1, Math.max(...xs) - lo);
    const c = new THREE.Color();
    list.forEach((_, k) => {
      const phase = ((xs[k]! - lo) / span) * Math.PI * 0.9;
      const f = 0.5 - 0.5 * Math.cos(t * 2.4 - phase); // 0..1..0, about 2.6 s a swing
      this.heatMesh!.setColorAt(k, heatColor(f, c));
    });
    this.heatMesh.instanceColor!.needsUpdate = true;
    this.map?.triggerRepaint();
  }

  /**
   * Grid-behaviour run: pulses travel out from every step-up transformer through its PCS to the
   * containers, as if each were a voltage event the plant rides through. `t` in seconds; null removes it.
   */
  grid(t: number | null) {
    if (t === null) {
      if (this.gridMesh) {
        this.root.remove(this.gridMesh);
        this.gridMesh.dispose();
        this.gridMesh = null;
      }
      this.map?.triggerRepaint();
      return;
    }
    const list = this.elec;
    if (!list.length) return;
    if (!this.gridMesh || this.gridMesh.count !== list.length) {
      if (this.gridMesh) (this.root.remove(this.gridMesh), this.gridMesh.dispose());
      const m = new THREE.InstancedMesh(UNIT_BOX, GRID_MAT, list.length);
      m.frustumCulled = false;
      m.renderOrder = 2;
      const M = new THREE.Matrix4();
      list.forEach((it, k) => {
        const h = it.base + it.h + 0.06;
        M.compose(new THREE.Vector3(it.cx, it.cy, h / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (it.rot * Math.PI) / 180), new THREE.Vector3(it.l + 0.12, it.w + 0.12, h));
        m.setMatrixAt(k, M);
      });
      m.instanceMatrix.needsUpdate = true;
      this.gridMesh = m;
      this.root.add(m);
    }
    const far = Math.max(20, ...this.elecDist);
    const period = 1.5; // s per pulse
    const c = new THREE.Color();
    list.forEach((_, k) => {
      const s = (t / period) * (far + 25) - this.elecDist[k]!; // metres behind the front
      const back = ((s % (far + 25)) + far + 25) % (far + 25);
      const f = t < 0.15 ? 0 : back < 2 ? 1 - back * 0.08 : Math.max(0, 0.84 * Math.exp(-(back - 2) / 9));
      this.gridMesh!.setColorAt(k, gridColor(f, c));
    });
    this.gridMesh.instanceColor!.needsUpdate = true;
    this.map?.triggerRepaint();
  }

  /** Red boxes on clearance problems and cyan edges on the selection (shared unit geometry, scaled). */
  private syncOverlays(items: Item[], bad: Set<string>, selected: Set<string>) {
    const seen = new Set<string>();
    for (const it of items) {
      const flag = `${bad.has(it.id) ? 'b' : ''}${selected.has(it.id) ? 's' : ''}`;
      if (!flag) continue;
      seen.add(it.id);
      const o = this.overlays.get(it.id);
      if (o && o.item === it && o.flag === flag) continue;
      if (o) this.root.remove(o.obj);
      const g = new THREE.Group();
      const h = it.base + it.h + 0.05;
      if (flag.includes('b')) {
        const m = new THREE.Mesh(UNIT_BOX, BAD_MAT);
        m.scale.set(it.l + 0.3, it.w + 0.3, h);
        m.position.z = h / 2;
        g.add(m);
      }
      if (flag.includes('s')) {
        const f = new THREE.Mesh(UNIT_BOX, SEL_FILL);
        f.scale.set(it.l + 0.35, it.w + 0.35, h + 0.15);
        f.position.z = (h + 0.15) / 2;
        g.add(f);
        const e = new THREE.LineSegments(UNIT_EDGES, SEL_MAT);
        e.scale.set(it.l + 0.25, it.w + 0.25, h + 0.1);
        e.position.z = (h + 0.1) / 2;
        g.add(e);
      }
      g.position.set(it.cx, it.cy, 0);
      g.rotation.z = (it.rot * Math.PI) / 180;
      this.root.add(g);
      this.overlays.set(it.id, { item: it, flag, obj: g });
    }
    for (const [id, o] of this.overlays)
      if (!seen.has(id)) {
        this.root.remove(o.obj);
        this.overlays.delete(id);
      }
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, matrix: ArrayLike<number>) {
    if (!this.renderer || !this.origin || this.failed || !this.enabled) return;
    try {
      const mc = maplibregl.MercatorCoordinate.fromLngLat(this.origin, 0);
      const s = mc.meterInMercatorCoordinateUnits();
      const local = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z ?? 0).scale(new THREE.Vector3(s, -s, s));
      this.camera.projectionMatrix = new THREE.Matrix4().fromArray(Array.from(matrix)).multiply(local);
      this.renderer.resetState();
      this.renderer.render(this.scene, this.camera);
      // health check: models exist but nothing was drawn → this browser blocks the renderer
      if (this.count && this.renderer.info.render.calls === 0 && ++this.emptyFrames > 5)
        this.fail('the renderer drew nothing (the browser may be blocking WebGL features, e.g. Brave Shields fingerprinting protection)');
      const err = gl.getError();
      if (err && err !== gl.CONTEXT_LOST_WEBGL) this.fail(`WebGL error 0x${err.toString(16)}`);
    } catch (e) {
      this.fail(`render error: ${(e as Error).message}`);
    }
  }
  private emptyFrames = 0;
  enabled = true;
}
