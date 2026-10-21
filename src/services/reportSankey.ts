/**
 * Sankey-style energy flow for the report (Aditya, 20.10.26): one band from the MV point of
 * connection, through the battery, back to the point of connection, with every loss and the
 * auxiliary supply peeling off below. Vector drawing in jsPDF; white and teal only. Only energies
 * are shown, never efficiencies.
 */
import type { jsPDF } from 'jspdf';
import type { EnergyFlow } from '../engine/energyFlow';

type RGB = [number, number, number];
// light palette (Aditya, 20.10.26): pale greys for the main flow, peach for auxiliary, blush for losses
const TEAL: RGB = [214, 214, 211]; // charging band
const DEEP: RGB = [178, 178, 174]; // discharging band
const MID: RGB = [238, 196, 172]; // auxiliary supply
const LIGHT: RGB = [244, 222, 210]; // losses
const INK: RGB = [17, 17, 17];
const NODE: RGB = [17, 17, 17];

/** Fill a band of thickness `t` along a cubic Bézier centre line. */
function band(doc: jsPDF, p: [number, number][], t: number, color: RGB) {
  const at = (u: number) => {
    const v = 1 - u;
    const [a, b, c, d] = p as [[number, number], [number, number], [number, number], [number, number]];
    const x = v * v * v * a[0] + 3 * v * v * u * b[0] + 3 * v * u * u * c[0] + u * u * u * d[0];
    const y = v * v * v * a[1] + 3 * v * v * u * b[1] + 3 * v * u * u * c[1] + u * u * u * d[1];
    const dx = 3 * v * v * (b[0] - a[0]) + 6 * v * u * (c[0] - b[0]) + 3 * u * u * (d[0] - c[0]);
    const dy = 3 * v * v * (b[1] - a[1]) + 6 * v * u * (c[1] - b[1]) + 3 * u * u * (d[1] - c[1]);
    const n = Math.hypot(dx, dy) || 1;
    return { x, y, nx: -dy / n, ny: dx / n };
  };
  const N = 36;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let k = 0; k <= N; k++) {
    const q = at(k / N);
    left.push([q.x + (q.nx * t) / 2, q.y + (q.ny * t) / 2]);
    right.push([q.x - (q.nx * t) / 2, q.y - (q.ny * t) / 2]);
  }
  const ring = [...left, ...right.reverse()];
  const deltas = ring.slice(1).map((q, k) => [q[0] - ring[k]![0], q[1] - ring[k]![1]]);
  doc.setFillColor(...color);
  doc.lines(deltas, ring[0]![0], ring[0]![1], [1, 1], 'F', true);
}

export function drawSankey(doc: jsPDF, f: EnergyFlow, x0: number, y0: number, width: number, opts: { unit: 'MWh' | 'kWh'; font: (size: number, bold?: boolean, color?: RGB) => void }) {
  const { font } = opts;
  const div = opts.unit === 'MWh' ? 1000 : 1;
  const fmt = (kwh: number) => `${(kwh / div).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${opts.unit}`;
  const T0 = 36; // band thickness at the point of connection, mm
  const k = T0 / f.fromGrid;
  const top = y0 + 22; // node labels above the band
  const xIn = x0 + 4;
  const xOut = x0 + width - 4;
  const xSt = x0 + width * 0.5;

  const charge: [string, number, RGB][] = [
    ['Auxiliary supply', f.aux, MID],
    ['Step-up transformer', f.chargeStepUp, LIGHT],
    ['Switchgear', f.chargeSwitchgear, LIGHT],
    ['Cables', f.chargeCables, LIGHT],
    ['Battery charging', f.chargeBattery, LIGHT],
  ];
  const discharge: [string, number, RGB][] = [
    ['Battery discharging', f.dischargeBattery, LIGHT],
    ['Cables', f.dischargeCables, LIGHT],
    ['Switchgear', f.dischargeSwitchgear, LIGHT],
    ['Step-up transformer', f.dischargeStepUp, LIGHT],
  ];
  const spread = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / Math.max(1, n - 1));
  const xs = [...spread(charge.length, xIn + 9, xSt - 17), ...spread(discharge.length, xSt + 9, xOut - 17)];
  const peels = [...charge, ...discharge];

  // branches first, so the main band covers their roots
  let bottom = top + T0;
  const R = 9;
  const ends: { x: number; y: number; label: string; v: number; color: RGB }[] = [];
  peels.forEach(([label, v, color], i) => {
    const tReal = v * k;
    const t = Math.max(tReal, 0.9); // the smallest losses are widened just enough to see
    const yc = bottom - tReal / 2;
    const xe = xs[i]! + R;
    const yEnd = top + T0 + 13 + (i % 2) * 13;
    band(doc, [[xs[i]!, yc], [xs[i]! + R * 0.55, yc], [xe, yc + R * 0.45], [xe, yEnd]], t, color);
    doc.setFillColor(...color);
    doc.triangle(xe - t / 2 - 0.8, yEnd, xe + t / 2 + 0.8, yEnd, xe, yEnd + 2.2, 'F');
    ends.push({ x: xe, y: yEnd + 2.2, label, v, color });
    bottom -= tReal;
  });

  // main band: piecewise, thinning after each peel
  const stops = [xIn, ...xs, xOut];
  let thick = T0;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    // charging side in teal, discharging side in deep teal, split exactly at the battery
    if (a < xSt && b > xSt) {
      doc.setFillColor(...TEAL);
      doc.rect(a, top, xSt - a, thick, 'F');
      doc.setFillColor(...DEEP);
      doc.rect(xSt, top, b - xSt + 0.05, thick, 'F');
    } else {
      doc.setFillColor(...(a < xSt ? TEAL : DEEP));
      doc.rect(a, top, b - a + 0.05, thick, 'F');
    }
    if (i < peels.length) thick -= peels[i]![1] * k;
  }
  // nodes: point of connection (in), battery, point of connection (out)
  const tSt = f.stored * k;
  const tOut = f.delivered * k;
  doc.setFillColor(...NODE);
  doc.rect(xIn - 1, top, 1, T0, 'F');
  doc.rect(xSt - 0.6, top - 1.5, 1.2, tSt + 3, 'F');
  doc.rect(xOut, top, 1, tOut, 'F');
  // in-band captions, letter-spaced
  font(7, false, INK);
  doc.setCharSpace(1.1);
  doc.text('CHARGING  →', xIn + 3, top + 6);
  doc.text('DISCHARGING  →', xSt + 4, top + 6);
  doc.setCharSpace(0);

  // node labels
  const node = (x: number, align: 'left' | 'center' | 'right', title: string, value: string, sub: string) => {
    font(7.5, false, INK);
    doc.text(title, x, y0 + 4, { align });
    font(17, false, INK);
    doc.text(value, x, y0 + 11.5, { align });
    font(6.8, false, [110, 110, 110]);
    doc.text(sub, x, y0 + 15.5, { align });
  };
  node(xIn - 2.5, 'left', 'Energy drawn to charge', fmt(f.fromGrid), 'from the MV point of connection');
  node(xSt, 'center', 'Energy stored', fmt(f.stored), 'in the batteries, per cycle');
  node(xOut + 2.5, 'right', 'Energy delivered', fmt(f.delivered), 'back to the MV point of connection');

  // branch labels
  for (const e of ends) {
    font(6.5, false, [110, 110, 110]);
    const lines = doc.splitTextToSize(e.label, 20) as string[];
    doc.text(lines, e.x, e.y + 3, { align: 'center' });
    font(7.2, false, INK);
    doc.text(fmt(e.v), e.x, e.y + 3 + lines.length * 2.7 + 0.6, { align: 'center' });
  }
  return top + T0 + 13 + 13 + 2.2 + 12;
}
