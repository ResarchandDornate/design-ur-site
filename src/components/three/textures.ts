/**
 * Procedural canvas textures for the yard models, styled on the UnityESS
 * product renders (white corrugated container, light-grey cabinets with a
 * blue band). The logo is the canonical UnityESS-Logo-Latest.png.
 */
import * as THREE from 'three';
import logoUrl from '../../assets/brand/unityess-logo.png';

const cache = new Map<string, THREE.CanvasTexture>();
let logoImg: HTMLImageElement | null = null;
const waiting: (() => void)[] = [];

/** Calls `onReady` once the logo has loaded so textures can redraw with it. */
export function loadLogo(onReady: () => void) {
  if (logoImg?.complete) return;
  waiting.push(onReady);
  if (logoImg) return;
  logoImg = new Image();
  logoImg.src = logoUrl;
  logoImg.onload = () => {
    cache.forEach((t, key) => {
      const draw = DRAW[key.split('|')[0]!];
      if (draw) draw(t.image as HTMLCanvasElement);
      t.needsUpdate = true;
    });
    waiting.splice(0).forEach((f) => f());
  };
}

/** True once the logo image has loaded (textures then carry it). */
export const logoIsReady = () => !!logoImg?.complete && !!logoImg.naturalWidth;

// The logo PNG carries wide transparent margins; draw only the artwork so `w` is the
// printed width of the wordmark itself (content box of UnityESS-Logo-Latest.png).
const CROP = { x: 169 / 2500, y: 325 / 1000, w: 2152 / 2500, h: 294 / 1000 };

function logo(g: CanvasRenderingContext2D, x: number, y: number, w: number, rotate = 0) {
  if (!logoImg?.complete || !logoImg.naturalWidth) return;
  const { naturalWidth: N, naturalHeight: M } = logoImg;
  const sw = CROP.w * N, sh = CROP.h * M;
  const h = (w * sh) / sw;
  g.save();
  g.translate(x, y);
  g.rotate(rotate);
  g.drawImage(logoImg, CROP.x * N, CROP.y * M, sw, sh, -w / 2, -h / 2, w, h);
  g.restore();
}

function corrugate(g: CanvasRenderingContext2D, W: number, H: number, pitch: number, vertical = true) {
  for (let p = 0; p < (vertical ? W : H); p += pitch) {
    const grad = vertical ? g.createLinearGradient(p, 0, p + pitch, 0) : g.createLinearGradient(0, p, 0, p + pitch);
    grad.addColorStop(0, 'rgba(0,0,0,0.00)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.07)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.10)');
    grad.addColorStop(1, 'rgba(0,0,0,0.00)');
    g.fillStyle = grad;
    if (vertical) g.fillRect(p, 0, pitch, H);
    else g.fillRect(0, p, W, pitch);
  }
}

function hazard(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = '#f2c230';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#222';
  for (let i = -h; i < w + h; i += h * 1.2) {
    g.beginPath();
    g.moveTo(x + i, y + h);
    g.lineTo(x + i + h * 0.6, y + h);
    g.lineTo(x + i + h * 1.2, y);
    g.lineTo(x + i + h * 0.6, y);
    g.fill();
  }
  g.restore();
}

function frame(g: CanvasRenderingContext2D, W: number, H: number, t: number, color = '#dfe3e6') {
  g.strokeStyle = color;
  g.lineWidth = t;
  g.strokeRect(t / 2, t / 2, W - t, H - t);
}

type Draw = (c: HTMLCanvasElement) => void;

const DRAW: Record<string, Draw> = {
  // 20 ft container long side
  cside(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#f3f5f6';
    g.fillRect(0, 0, W, H);
    corrugate(g, W, H, W / 34);
    g.fillStyle = '#d9dee2';
    g.fillRect(0, 0, W, H * 0.05);
    g.fillRect(0, H * 0.95, W, H * 0.05);
    frame(g, W, H, W * 0.012, '#e3e7ea');
    hazard(g, W * 0.06, H * 0.055, W * 0.06, H * 0.03);
    hazard(g, W * 0.88, H * 0.055, W * 0.06, H * 0.03);
    logo(g, W * 0.5, H * 0.5, W * 0.56);
  },
  // container end with the cooling-fan grid (the connection / front end)
  cfan(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#eef1f3';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.04, '#d5dade');
    g.fillStyle = '#c9cfd4';
    g.fillRect(W * 0.08, H * 0.08, W * 0.84, H * 0.5);
    const r = W * 0.11;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) {
        const x = W * (0.24 + i * 0.26);
        const y = H * (0.2 + j * 0.25);
        g.fillStyle = '#5b646c';
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#8e979e';
        g.lineWidth = 2;
        for (let k = 0; k < 6; k++) {
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + r * Math.cos((k * Math.PI) / 3), y + r * Math.sin((k * Math.PI) / 3));
          g.stroke();
        }
      }
    g.fillStyle = '#dde2e6';
    g.fillRect(W * 0.12, H * 0.64, W * 0.34, H * 0.3);
    g.fillRect(W * 0.54, H * 0.64, W * 0.34, H * 0.3);
    g.fillStyle = '#016297';
    g.fillRect(W * 0.08, H * 0.6, W * 0.84, H * 0.018);
  },
  // container rear end: cargo doors
  cdoor(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#f1f3f5';
    g.fillRect(0, 0, W, H);
    corrugate(g, W, H, W / 10);
    frame(g, W, H, W * 0.04, '#d5dade');
    g.strokeStyle = '#c3c9ce';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(W / 2, H * 0.04);
    g.lineTo(W / 2, H * 0.96);
    for (const x of [0.2, 0.38, 0.62, 0.8]) {
      g.moveTo(W * x, H * 0.06);
      g.lineTo(W * x, H * 0.94);
    }
    g.stroke();
    g.fillStyle = '#f1f3f5';
    g.fillRect(W * 0.1, H * 0.12, W * 0.8, H * 0.16);
    logo(g, W / 2, H * 0.2, W * 0.74);
  },
  // container roof; the logo runs along the long side
  croof(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    const along = H > W;
    g.fillStyle = '#e9edf0';
    g.fillRect(0, 0, W, H);
    corrugate(g, W, H, (along ? H : W) / 30, !along);
    frame(g, W, H, Math.min(W, H) * 0.03, '#d3d8dc');
    logo(g, W / 2, H / 2, (along ? H : W) * 0.62, along ? -Math.PI / 2 : 0);
  },
  // cabinet door face: light grey, blue band, logo
  kfront(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#eceff1';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.03, '#d6dbdf');
    g.fillStyle = '#1f4f86';
    g.fillRect(W * 0.36, H * 0.03, W * 0.05, H * 0.94);
    g.fillStyle = '#c4cbd1';
    for (let y = H * 0.18; y < H * 0.55; y += H * 0.022) g.fillRect(W * 0.08, y, W * 0.2, H * 0.01);
    g.fillStyle = '#e04a3a';
    g.beginPath();
    g.arc(W * 0.12, H * 0.08, W * 0.025, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3ab45a';
    g.beginPath();
    g.arc(W * 0.2, H * 0.08, W * 0.025, 0, Math.PI * 2);
    g.fill();
    logo(g, W * 0.68, H * 0.55, H * 0.5, -Math.PI / 2);
  },
  // Aqua 4 (261 kWh) front, after the product render: one door over a louvred intake,
  // e-stop window, warning sign, LEDs and the wordmark running up the right of the face
  k4front(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#f3f4f5';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.025, '#d9dde0');
    g.strokeStyle = '#c9ced2';
    g.lineWidth = 2;
    g.strokeRect(W * 0.04, H * 0.03, W * 0.92, H * 0.94); // the single door
    g.beginPath();
    g.moveTo(W * 0.04, H * 0.62);
    g.lineTo(W * 0.96, H * 0.62);
    g.stroke();
    g.fillStyle = '#b4bbc1';
    for (let y = H * 0.66; y < H * 0.93; y += H * 0.018) g.fillRect(W * 0.1, y, W * 0.66, H * 0.008);
    g.fillStyle = '#9aa2a8';
    g.fillRect(W * 0.06, H * 0.33, W * 0.035, H * 0.07); // handle
    g.fillStyle = '#d5d9dc';
    g.fillRect(W * 0.32, H * 0.1, W * 0.14, H * 0.065); // e-stop window
    g.fillStyle = '#d23b2e';
    g.fillRect(W * 0.36, H * 0.115, W * 0.06, H * 0.035);
    g.fillStyle = '#f2c230';
    g.beginPath();
    g.moveTo(W * 0.39, H * 0.24);
    g.lineTo(W * 0.44, H * 0.275);
    g.lineTo(W * 0.34, H * 0.275);
    g.closePath();
    g.fill();
    g.fillStyle = '#d23b2e';
    g.beginPath();
    g.arc(W * 0.39, H * 0.36, W * 0.03, 0, Math.PI * 2);
    g.fill();
    for (const [x, col] of [[0.56, '#e04a3a'], [0.66, '#3ab45a']] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(W * x, H * 0.045, W * 0.022, 0, Math.PI * 2);
      g.fill();
    }
    logo(g, W * 0.76, H * 0.32, H * 0.46, -Math.PI / 2);
  },
  // Aqua 4 sides: plain panels, wordmark up the middle so the unit reads from any angle
  k4side(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#eef0f2';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.025, '#d6dade');
    logo(g, W * 0.5, H * 0.42, H * 0.5, -Math.PI / 2);
  },
  // Aqua 4 roof: wordmark for the aerial view
  k4roof(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#e8ebee';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.04, '#d3d8dc');
    logo(g, W / 2, H / 2, W * 0.8);
  },
  kside(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#e6eaed';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.03, '#d3d8dc');
  },
  // PCS front: louvres + blue band
  pfront(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#e8ecef';
    g.fillRect(0, 0, W, H);
    frame(g, W, H, W * 0.03, '#cfd5da');
    g.fillStyle = '#b9c1c8';
    for (let y = H * 0.6; y < H * 0.92; y += H * 0.03) g.fillRect(W * 0.12, y, W * 0.76, H * 0.014);
    g.fillStyle = '#1f4f86';
    g.fillRect(W * 0.05, H * 0.52, W * 0.9, H * 0.035);
    g.fillStyle = '#1f4f86';
    logo(g, W / 2, H * 0.14, W * 0.8);
    g.font = `bold ${Math.round(W * 0.14)}px Chivo, sans-serif`;
    g.textAlign = 'center';
    g.fillText('PCS', W / 2, H * 0.33);
    g.font = `${Math.round(W * 0.07)}px Chivo, sans-serif`;
    g.fillStyle = '#4a5560';
    g.fillText('2.5 MW', W / 2, H * 0.42);
  },
  // MCR / building walls with windows and a door
  wall(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#e4ddcf';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#5d6e7a';
    for (let x = W * 0.08; x < W * 0.9; x += W * 0.18) g.fillRect(x, H * 0.3, W * 0.09, H * 0.28);
    g.fillStyle = '#7a5b45';
    g.fillRect(W * 0.86, H * 0.25, W * 0.08, H * 0.75);
    g.fillStyle = '#cfc6b5';
    g.fillRect(0, H * 0.9, W, H * 0.1);
  },
  gravel(c) {
    const g = c.getContext('2d')!;
    const { width: W, height: H } = c;
    g.fillStyle = '#b9b4aa';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(${90 + Math.random() * 80},${90 + Math.random() * 70},${80 + Math.random() * 60},0.5)`;
      g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
  },
};

export function tex(key: string, w: number, h: number): THREE.CanvasTexture {
  const k = `${key}|${w}x${h}`;
  let t = cache.get(k);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    DRAW[key]!(c);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    cache.set(k, t);
  }
  return t;
}
