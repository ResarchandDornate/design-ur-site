/**
 * Low-poly yard models in item-local metres: x along the item's length `l`,
 * y along its width `w`, z up, origin at the footprint centre on the ground.
 */
import * as THREE from 'three';
import type { Item } from '../../engine/layout/types';
import { tex } from './textures';

const mat = (() => {
  const m = new Map<string, THREE.Material>();
  return (key: string, make: () => THREE.Material) => {
    let x = m.get(key);
    if (!x) m.set(key, (x = make()));
    return x;
  };
})();

const std = (color: string, rough = 0.7, metal = 0.05) =>
  mat(`c:${color}:${rough}:${metal}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
const texMat = (key: string, w: number, h: number) =>
  mat(`t:${key}:${w}x${h}`, () => new THREE.MeshStandardMaterial({ map: tex(key, w, h), roughness: 0.55, metalness: 0.05 }));

type Faces = { px?: THREE.Material; nx?: THREE.Material; py?: THREE.Material; ny?: THREE.Material; top?: THREE.Material; bottom?: THREE.Material };

/** Box from z0 to z0 + h. Face keys are world directions in item-local axes (py = +y side). */
function box(l: number, w: number, h: number, z0: number, faces: Faces | THREE.Material, x = 0, y = 0): THREE.Mesh {
  const g = new THREE.BoxGeometry(l, h, w); // y-up geometry, turned so its height runs along z
  const f = faces instanceof THREE.Material ? null : faces;
  const d = faces instanceof THREE.Material ? faces : std('#dddddd');
  // BoxGeometry face order: +x, −x, +y(top), −y(bottom), +z(→ −y after the turn), −z(→ +y)
  const m = f ? [f.px ?? d, f.nx ?? d, f.top ?? d, f.bottom ?? d, f.ny ?? d, f.py ?? d].map((x) => x ?? std('#ddd')) : d;
  const mesh = new THREE.Mesh(g, m as THREE.Material | THREE.Material[]);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z0 + h / 2);
  return mesh;
}

function cyl(r: number, h: number, color: string, x: number, y: number, z0: number, axis: 'z' | 'x' = 'z') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 16), std(color, 0.5, 0.2));
  if (axis === 'z') {
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z0 + h / 2);
  } else {
    m.rotation.z = Math.PI / 2;
    m.position.set(x, y, z0);
  }
  return m;
}

const CONCRETE = () => std('#c9c5bd', 0.95);

function plinth(i: Item, g: THREE.Group, pad = 0.15) {
  if (i.base > 0.01) g.add(box(i.l + pad * 2, i.w + pad * 2, i.base, 0, CONCRETE()));
}

/** Which local face points at the item's front (fan end / door). */
export function frontFace(i: Item): keyof Faces | null {
  if (i.frontDeg === undefined) return null;
  const rel = (((i.frontDeg - i.rot) % 360) + 360) % 360;
  if (rel < 45 || rel >= 315) return 'px';
  if (rel < 135) return 'py';
  if (rel < 225) return 'nx';
  return 'ny';
}
const opposite: Record<string, keyof Faces> = { px: 'nx', nx: 'px', py: 'ny', ny: 'py' };

/**
 * Ultima foundation (site photo, 11.11.26): two RCC plinth beams under the long sides of the
 * container, each standing on four pillars, open between the pillars.
 */
function ultimaFoundation(i: Item, g: THREE.Group) {
  if (i.base < 0.05) return;
  const longX = i.l >= i.w;
  const L = Math.max(i.l, i.w);
  const Wd = Math.min(i.l, i.w);
  const beamH = Math.min(0.3, i.base * 0.4);
  const pillarH = i.base - beamH;
  const beamW = 0.45;
  const pillarL = 0.75;
  const c = CONCRETE();
  const at = (u: number, v: number, l: number, w: number, h: number, z0: number) =>
    g.add(longX ? box(l, w, h, z0, c, u, v) : box(w, l, h, z0, c, v, u));
  for (const sgn of [-1, 1]) {
    const v = sgn * (Wd / 2 - beamW / 2 + 0.05);
    at(0, v, L + 0.1, beamW, beamH, pillarH); // plinth beam
    for (let k = 0; k < 4; k++) at(-L / 2 + pillarL / 2 + (k * (L - pillarL)) / 3, v, pillarL, beamW + 0.15, pillarH, 0); // pillars
  }
}

function container(i: Item): THREE.Group {
  const g = new THREE.Group();
  if (i.product === 'ultima_350') ultimaFoundation(i, g);
  else plinth(i, g);
  const longX = i.l >= i.w;
  const side = texMat('cside', 1024, 490);
  const front = frontFace(i) ?? (longX ? 'px' : 'py');
  const faces: Faces = {
    top: texMat('croof', longX ? 1024 : 412, longX ? 412 : 1024),
    bottom: std('#888'),
  };
  if (longX) Object.assign(faces, { py: side, ny: side });
  else Object.assign(faces, { px: side, nx: side });
  faces[front] = texMat('cfan', 412, 490);
  faces[opposite[front]!] = texMat('cdoor', 412, 490);
  g.add(box(i.l, i.w, i.h, i.base, faces));
  return g;
}

function cabinet(i: Item): THREE.Group {
  const g = new THREE.Group();
  const front = frontFace(i) ?? 'ny';
  if (i.product === 'aqua_4_261') {
    // Aqua 4 (manual §3.1.2): two RCC strip beams, 250 mm wide, 1270 mm c/c across the
    // depth, running the cabinet's width; open between them for bottom cable entry
    const pw = 0.25, c = 0.635;
    const alongX = front === 'ny' || front === 'py';
    for (const s of [-1, 1])
      g.add(alongX ? box(i.l, pw, i.base, 0, CONCRETE(), 0, s * c) : box(pw, i.w, i.base, 0, CONCRETE(), s * c, 0));
    g.add(box(i.l, i.w, 0.1, i.base, std('#2b2f33', 0.8))); // dark base frame
    const side = texMat('k4side', 300, 600);
    const faces: Faces = { px: side, nx: side, py: side, ny: side, top: texMat('k4roof', 300, 360) };
    faces[front] = texMat('k4front', 270, 600);
    g.add(box(i.l, i.w, i.h - 0.1, i.base + 0.1, faces));
    return g;
  }
  plinth(i, g, 0.1);
  g.add(box(i.l + 0.04, i.w + 0.04, 0.12, i.base, std('#2b2f33', 0.8))); // dark base frame, as in the renders
  const side = texMat('kside', 256, 512);
  const faces: Faces = { px: side, nx: side, py: side, ny: side, top: std('#e3e7ea', 0.6) };
  faces[front] = texMat('kfront', 256, 600);
  g.add(box(i.l, i.w, i.h - 0.12, i.base + 0.12, faces));
  return g;
}

function pcs(i: Item): THREE.Group {
  const g = new THREE.Group();
  plinth(i, g);
  const f = texMat('pfront', 256, 512); // louvred both sides; reads as a PCS from any angle
  g.add(box(i.l, i.w, i.h, i.base, { px: f, nx: f, py: f, ny: f, top: std('#dfe4e8', 0.6) }));
  return g;
}

function transformer(i: Item, small = false): THREE.Group {
  const g = new THREE.Group();
  g.add(box(i.l + 0.6, i.w + 0.6, Math.max(0.1, i.base), 0, CONCRETE())); // oil pit kerb
  const body = std('#77836f', 0.6, 0.25);
  const bl = i.l * 0.62;
  const bw = i.w * 0.55;
  const bh = i.h * 0.72;
  const z0 = Math.max(0.1, i.base);
  g.add(box(bl, bw, bh, z0, body));
  // radiator fins on both long sides
  const fins = small ? 4 : 8;
  for (let k = 0; k < fins; k++) {
    const x = -bl / 2 + (bl * (k + 0.5)) / fins;
    for (const sgn of [-1, 1]) g.add(box(0.06, (i.w - bw) / 2 - 0.05, bh * 0.85, z0 + 0.05, std('#6b7764', 0.6, 0.3), x, sgn * (bw / 2 + (i.w - bw) / 4)));
  }
  // conservator tank + bushings
  if (!small) g.add(cyl(0.22, bl * 0.8, '#77836f', 0, -bw * 0.25, z0 + bh + 0.35, 'x'));
  for (const x of [-bl * 0.3, 0, bl * 0.3]) g.add(cyl(0.07, i.h * 0.28, '#c9b79a', x, bw * 0.15, z0 + bh));
  return g;
}

function building(i: Item, roof = '#cfc6b5'): THREE.Group {
  const g = new THREE.Group();
  plinth(i, g, 0.2);
  const wl = texMat('wall', 1024, 400);
  const ws = texMat('wall', 512, 400);
  g.add(box(i.l, i.w, i.h, i.base, { px: ws, nx: ws, py: wl, ny: wl, top: std(roof, 0.9) }));
  g.add(box(i.l + 0.2, i.w + 0.2, 0.25, i.base + i.h, std('#bdb4a3', 0.9))); // parapet
  return g;
}

function substation(i: Item): THREE.Group {
  const g = new THREE.Group();
  g.add(box(i.l, i.w, 0.12, 0, texMat('gravel', 512, 512)));
  const post = std('#8d959b', 0.5, 0.6);
  const per = 2 * (i.l + i.w);
  const n = Math.max(8, Math.round(per / 3));
  for (let k = 0; k < n; k++) {
    const t = (k / n) * per;
    let x: number, y: number;
    if (t < i.l) [x, y] = [-i.l / 2 + t, -i.w / 2];
    else if (t < i.l + i.w) [x, y] = [i.l / 2, -i.w / 2 + (t - i.l)];
    else if (t < 2 * i.l + i.w) [x, y] = [i.l / 2 - (t - i.l - i.w), i.w / 2];
    else [x, y] = [-i.l / 2, i.w / 2 - (t - 2 * i.l - i.w)];
    g.add(cyl(0.04, 2.4, '#8d959b', x, y, 0));
  }
  // fence mesh (translucent)
  const fence = mat('fence', () => new THREE.MeshStandardMaterial({ color: '#9aa3a9', transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
  for (const [l, w, x, y] of [[i.l, 0.02, 0, -i.w / 2], [i.l, 0.02, 0, i.w / 2], [0.02, i.w, -i.l / 2, 0], [0.02, i.w, i.l / 2, 0]] as const)
    g.add(box(l, w, 2.4, 0, fence, x, y));
  // gantries
  const gh = Math.max(4, i.h);
  for (const fx of [-0.25, 0.25]) {
    const x = fx * i.l;
    g.add(box(0.3, 0.3, gh, 0, post, x, -i.w * 0.3));
    g.add(box(0.3, 0.3, gh, 0, post, x, i.w * 0.3));
    g.add(box(0.3, i.w * 0.6, 0.3, gh - 0.3, post, x, 0));
  }
  g.add(transformer({ ...i, l: Math.min(6, i.l * 0.25), w: Math.min(4.5, i.w * 0.3), h: 4, base: 0.3 }, false));
  return g;
}

export function buildModel(i: Item): THREE.Group | null {
  switch (i.kind) {
    case 'battery':
      return i.product === 'ultima_350' ? container(i) : cabinet(i);
    case 'pcs':
      return pcs(i);
    case 'transformer':
      return transformer(i);
    case 'aux_transformer':
      return transformer(i, true);
    case 'lt_panel':
    case 'ems_panel':
    case 'rmu': {
      const g = new THREE.Group();
      plinth(i, g);
      const side = texMat('kside', 256, 512);
      g.add(box(i.l, i.w, i.h, i.base, { px: side, nx: side, py: side, ny: side, top: std('#dfe4e8') }));
      g.add(box(i.l + 0.02, i.w + 0.02, 0.08, i.base + i.h * 0.62, std(i.kind === 'rmu' ? '#3a8f5a' : i.kind === 'ems_panel' ? '#2f6fb5' : '#1f4f86')));
      return g;
    }
    case 'plinth': {
      const g = new THREE.Group();
      g.add(box(i.l, i.w, i.h, 0, CONCRETE()));
      return g;
    }
    case 'firewall': {
      const g = new THREE.Group();
      g.add(box(i.l, i.w, i.h, 0, std('#b8b2a8', 0.95)));
      return g;
    }
    case 'mcr':
    case 'building':
      return building(i);
    case 'substation':
      return substation(i);
    default:
      return null; // roads, parking, zones are flat map layers
  }
}
