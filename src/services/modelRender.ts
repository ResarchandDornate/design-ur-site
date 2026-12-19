/**
 * Clean drawings of the layout for the report (21.10.26): the same 3D models as the map, rendered
 * off-screen with an orthographic camera on a white background, so views are true isometric /
 * plan / elevation with no perspective, satellite or labels.
 *
 * Frame: items in local metres (x east, y north, z up), like the map layer.
 */
import * as THREE from 'three';
import { toLocal, type LngLat } from '../engine/geo';
import type { Item } from '../engine/layout/types';
import { buildModel, frontFace } from '../components/three/models';
import { loadLogo, logoIsReady } from '../components/three/textures';
import { corners as rectCorners } from '../engine/rect';

export type ViewName = 'iso' | 'top' | 'front' | 'side';
export interface Drawing {
  data: string; // JPEG data URL
  aspect: number; // width / height
  widthM: number; // real-world width shown across the image, for scale bars
}

const FLAT: Record<string, string> = { road: '#4a4f55', parking: '#8d9298', zone: '#cfe6e3' };

/** Camera direction (from the yard towards the camera) and up vector; elevations follow the layout's own axes. */
function camDir(v: ViewName, rotDeg: number): { dir: THREE.Vector3; up: THREE.Vector3 } {
  const zUp = new THREE.Vector3(0, 0, 1);
  const a = (rotDeg * Math.PI) / 180;
  const along = new THREE.Vector3(Math.cos(a), Math.sin(a), 0); // the rows' long axis
  const across = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
  if (v === 'top') return { dir: zUp.clone(), up: new THREE.Vector3(0, 1, 0) }; // north up
  if (v === 'front') return { dir: across.clone().negate(), up: zUp }; // looking across the rows
  if (v === 'side') return { dir: along.clone().negate(), up: zUp }; // looking along the rows
  // isometric from the south-west: equal foreshortening on all three axes
  return { dir: new THREE.Vector3(-1, -1, Math.SQRT2 * Math.tan((35.264 * Math.PI) / 180)).normalize(), up: zUp };
}

/** The layout's dominant row angle (the most common battery rotation, folded to 0–180°). */
function rowAngle(items: Item[]): number {
  const n = new Map<number, number>();
  for (const i of items) if (i.kind === 'battery') n.set(Math.round(((i.rot % 180) + 180) % 180), (n.get(Math.round(((i.rot % 180) + 180) % 180)) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

const logoReady = () =>
  new Promise<void>((resolve) => {
    if (logoIsReady()) return resolve();
    const t = setTimeout(resolve, 1500);
    loadLogo(() => (clearTimeout(t), resolve()));
  });

function buildScene(items: Item[], plot: [number, number][]) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffffff');
  const hemi = new THREE.HemisphereLight(0xffffff, 0x9a958a, 1.7);
  hemi.position.set(0, 0, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xe6eefc, 0.7);
  fill.position.set(80, 60, 60);
  scene.add(fill);

  const box = new THREE.Box3();
  // frame on the plot and what sits on it: an object left far outside (21.10.26 bug) used to
  // shrink the whole yard into a corner of the picture
  const px = plot.map((p) => p[0]);
  const py = plot.map((p) => p[1]);
  const slack = 20;
  const inFrame = (it: Item) =>
    plot.length < 3 || (it.cx >= Math.min(...px) - slack && it.cx <= Math.max(...px) + slack && it.cy >= Math.min(...py) - slack && it.cy <= Math.max(...py) + slack);
  const protos = new Map<string, THREE.Group | null>();
  for (const it of items) {
    if (FLAT[it.kind]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(it.l, it.w), new THREE.MeshLambertMaterial({ color: FLAT[it.kind] }));
      m.position.set(it.cx, it.cy, it.kind === 'zone' ? 0.01 : 0.02);
      m.rotation.z = (it.rot * Math.PI) / 180;
      m.receiveShadow = true;
      scene.add(m);
      // the true corners: a long road counted as a square (half its length each way) padded every
      // view with empty ground (31.10.26)
      if (inFrame(it)) for (const [x, y] of rectCorners(it)) box.expandByPoint(new THREE.Vector3(x, y, 0));
      continue;
    }
    const sig = `${it.kind}|${it.product}|${it.l}|${it.w}|${it.h}|${it.base}|${frontFace(it) ?? ''}`;
    if (!protos.has(sig)) protos.set(sig, buildModel(it));
    const p = protos.get(sig);
    if (!p) continue;
    const g = p.clone(); // shares geometry and materials
    g.position.set(it.cx, it.cy, 0);
    g.rotation.z = (it.rot * Math.PI) / 180;
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    scene.add(g);
    g.updateMatrixWorld(true);
    if (inFrame(it)) box.expandByObject(g);
  }
  // ground: the plot in light grey with a teal outline; the views frame the equipment, not the plot
  if (plot.length >= 3) {
    const shape = new THREE.Shape(plot.map(([x, y]) => new THREE.Vector2(x, y)));
    const ground = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ color: '#dde2df' }));
    ground.receiveShadow = true;
    scene.add(ground);
    const ring = [...plot, plot[0]!].map(([x, y]) => new THREE.Vector3(x, y, 0.03));
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), new THREE.LineBasicMaterial({ color: '#125F6B' })));
  }
  // no plot (a section on its own): a thin ground slab so elevations show the ground line
  if (plot.length < 3 && !box.isEmpty()) {
    const sz = box.getSize(new THREE.Vector3());
    const c0 = box.getCenter(new THREE.Vector3());
    const slab = new THREE.Mesh(new THREE.BoxGeometry(sz.x + 6, sz.y + 6, 0.15), new THREE.MeshLambertMaterial({ color: '#9fb8bb' }));
    slab.position.set(c0.x, c0.y, -0.075);
    slab.receiveShadow = true;
    scene.add(slab);
  }
  // shadows from a high sun in the south-west, sized to the yard
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2 + 10;
  sun.position.set(c.x - r * 0.5, c.y - r * 0.7, r * 1.4);
  sun.target.position.copy(c);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -r * 1.4, right: r * 1.4, top: r * 1.4, bottom: -r * 1.4, near: 1, far: r * 5 });
  sun.shadow.bias = -0.0005;
  return { scene, box, sun };
}

/** Renders each view at up to `px` wide. Returns null for a view if WebGL is unavailable. */
export async function drawViews(items: Item[], origin: LngLat, plotLL: LngLat[], views: ViewName[], px = 2000): Promise<Partial<Record<ViewName, Drawing>>> {
  const out: Partial<Record<ViewName, Drawing>> = {};
  const solid = items.filter((i) => i.kind !== 'zone');
  if (!solid.length) return out;
  await logoReady();
  const plot = plotLL.map((p) => toLocal(p, origin) as [number, number]);
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  } catch {
    return out;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const { scene, box, sun } = buildScene(solid, plot);
  const corners: THREE.Vector3[] = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
  // the plan shows the whole plot; the isometric (the report's cover, 31.10.26) and the elevations
  // frame the equipment, so the yard fills the picture instead of sitting small in the plot
  const withPlot = [...corners, ...plot.map(([x, y]) => new THREE.Vector3(x, y, 0))];
  const rot = rowAngle(solid);
  const centre = box.getCenter(new THREE.Vector3());
  try {
    for (const v of views) {
      const { dir, up } = camDir(v, rot);
      const cam = new THREE.OrthographicCamera();
      cam.up.copy(up);
      cam.position.copy(centre).addScaledVector(dir, 1000);
      cam.lookAt(centre);
      cam.updateMatrixWorld(true);
      // fit the frustum to the yard's corners in camera space, with a margin
      const inv = cam.matrixWorldInverse;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of v === 'top' ? withPlot : corners) {
        const q = p.clone().applyMatrix4(inv);
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      const px0 = 0.02 * (x1 - x0) + 1;
      const py0 = v === 'front' || v === 'side' ? 0.15 * (y1 - y0) + 0.5 : px0;
      x0 -= px0; x1 += px0; y0 -= py0; y1 += py0;
      Object.assign(cam, { left: x0, right: x1, top: y1, bottom: y0, near: 1, far: 3000 });
      cam.updateProjectionMatrix();
      const aspect = (x1 - x0) / (y1 - y0);
      const w = Math.round(aspect >= 1 ? px : px * aspect);
      const h = Math.round(w / aspect);
      sun.castShadow = v !== 'top'; // shadows read as clutter in plan
      renderer.setSize(w, h, false);
      renderer.render(scene, cam);
      out[v] = { data: renderer.domElement.toDataURL('image/jpeg', 0.86), aspect, widthM: x1 - x0 };
    }
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return out;
}
