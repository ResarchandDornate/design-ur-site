/**
 * Free site report (Level 1). UnityESS-branded, white and teal, 1–2 MB.
 * 20.10.26 first version; 21.10.26 redesign on the PVsyst report pattern (cover, boxed summary with
 * contents, equipment boxes side by side, energy flow, CO2 balance):
 *  1 Cover: isometric hero + headline figures
 *  2 Project summary + table of contents
 *  3 Layout drawings: plan + typical section elevations + equipment counts
 *  4 Site and plot: areas, open-data findings, satellite context, monthly temperatures
 *  5 Equipment and cables
 *  6 Energy flow (Sankey) at the MV point of connection
 *  7 CO2 balance, what comes next, contact
 * No prices, no cable layout, no efficiencies printed (Aditya, 20.10.26).
 * Style (Aditya, 20.10.26 evening): C-suite reader, black and white, thin Chivo Light, no bold,
 * spaced small-caps labels, dotted rules, light chart palette; modelled on the MNRE executive debrief.
 */
import { jsPDF } from 'jspdf';
import logoUrl from '../assets/brand/unityess-logo.png';
import { CHIVO_LIGHT_B64, CHIVO_REG_B64 } from '../assets/fonts/chivo-light-pdf';
import { product } from '../data/catalog';
import { PRESETS } from '../data/rules';
import type { CableSpec } from '../engine/cables';
import { EF_G_PER_KWH, FLOW_BASIS, energyFlow, netImpactT } from '../engine/energyFlow';
import { areaM2, centroidLngLat, fromLocal, type LngLat } from '../engine/geo';
import { PATTERN_LABEL } from '../engine/layout/blocks';
import { AUX_KW_PER_CONTAINER } from '../engine/layout/packer';
import { sectionSummaries } from '../engine/layout/sections';
import { corners, rotatePoint } from '../engine/rect';
import { featureAreaM2, insetBoundary } from '../engine/usable';
import { sectionMix } from '../PlanApp';
import { useProject } from '../store/project';
import { captureViews } from './mapCapture';
import { drawViews, type Drawing } from './modelRender';
import { drawSankey } from './reportSankey';
import { siteInfo, type SiteInfo } from './siteInfo';

export const UNITYESS_CONTACT = { email: 'unity@ornatesolar.com', phone: '+91 98736 02232' };

type RGB = [number, number, number];
// monochrome: TEAL/DEEP kept as names for the strong ink, INK for body, GREY for captions
const TEAL: RGB = [17, 17, 17];
const INK: RGB = [34, 34, 34];
const GREY: RGB = [110, 110, 110];
const PALE: RGB = [245, 244, 241];
const LINE: RGB = [205, 205, 205];
const WHITE: RGB = [255, 255, 255];
const PEACH: RGB = [240, 214, 199]; // light highlight, as in the dashboard reference
const W = 210;
const H = 297;
const M = 16;
const CW = W - 2 * M;

const SQFT = 10.7639;
const spec = (c: CableSpec, extra = '') => `${c.mm2} mm² ${c.material === 'Cu' ? 'copper' : 'aluminium'}${extra}`; 
const nf = (n: number, d = 0) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const mwh = (kwh: number) => `${nf(kwh / 1000, 1)} MWh`;
const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function loadImage(url: string): Promise<{ data: string; w: number; h: number }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return { data: c.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight };
}

export interface ReportProgress {
  (step: string): void;
}

export async function downloadFreeReport(progress: ReportProgress = () => {}): Promise<string> {
  const s = useProject.getState();
  const gen = s.items.filter((i) => i.generated);
  if (!s.origin || !gen.length || s.boundary.length < 3) throw new Error('Generate a layout first.');
  const origin = s.origin;

  // ---------- facts
  const p = product(gen.find((i) => i.kind === 'battery')?.product ?? s.skuKey);
  const isUltima = p.kind === 'container20';
  const bats = s.items.filter((i) => i.kind === 'battery');
  const pcs = s.items.filter((i) => i.kind === 'pcs');
  const trfs = s.items.filter((i) => i.kind === 'transformer');
  const auxs = s.items.filter((i) => i.kind === 'aux_transformer');
  const secs = sectionSummaries(s.items);
  const opt = s.options.find((o) => o.id === s.optionId);
  const pattern = opt?.pattern;
  const unitKwh = (p.energy_mwh ?? 0) * 1000;
  const nameplate = bats.reduce((a, b) => a + (b.product ? product(b.product).energy_mwh ?? 0 : 0), 0);
  const powerMw = pcs.length ? pcs.length * 2.5 : bats.reduce((a, b) => a + (b.product ? (product(b.product).power_kw ?? 0) / 1000 : 0), 0);
  // auxiliary basis: Ultima 36 / 6 kVA (Aditya, 20.10.26); cabinets from their datasheet entries
  const auxOp = isUltima ? FLOW_BASIS.ultimaAuxOperatingKw : (p.aux_kw_operating ?? 0);
  const auxIdle = isUltima ? FLOW_BASIS.ultimaAuxIdleKw : ((p as { aux_kw_idle?: number }).aux_kw_idle ?? 0);
  const flow = energyFlow(bats.length, unitKwh, auxOp, auxIdle);
  const flow1 = energyFlow(1, unitKwh, auxOp, auxIdle);
  const co2Grid = netImpactT(flow, EF_G_PER_KWH.coal);
  const co2Solar = netImpactT(flow, EF_G_PER_KWH.solar);
  const plotM2 = areaM2(s.boundary);
  const usableFeat = insetBoundary(s.boundary, s.rules.boundary_setback_m);
  const usableM2 = usableFeat ? featureAreaM2(usableFeat) : 0;
  const grid = bats[0]?.rot ?? 0;
  const fp = gen.flatMap((i) => corners(i)).map((q) => rotatePoint(q, [0, 0], -grid));
  const blockL = Math.max(...fp.map((q) => q[0])) - Math.min(...fp.map((q) => q[0]));
  const blockW = Math.max(...fp.map((q) => q[1])) - Math.min(...fp.map((q) => q[1]));
  const blockM2 = blockL * blockW;
  const centre = centroidLngLat(s.boundary);
  const preset = PRESETS.find((x) => x.id === s.presetId);
  const tallest = Math.max(...s.items.filter((i) => !['road', 'parking', 'zone'].includes(i.kind)).map((i) => i.base + i.h));
  const byMva = new Map<string, number>();
  trfs.forEach((t) => byMva.set(`${t.mva} MVA`, (byMva.get(`${t.mva} MVA`) ?? 0) + 1));
  const byAux = new Map<string, number>();
  auxs.forEach((a) => {
    const k = `${(a.serves?.length ?? 0) * AUX_KW_PER_CONTAINER} kW`;
    byAux.set(k, (byAux.get(k) ?? 0) + 1);
  });
  const mix = (m: Map<string, number>) => [...m].map(([k, n]) => `${n} x ${k}`).join(', ');

  progress('Looking up the site (elevation, climate, map features)…');
  const infoP: Promise<SiteInfo> = siteInfo(centre, s.boundary);
  progress('Drawing the isometric, plan and elevation views…');
  const views = await drawViews(s.items, origin, s.boundary, ['iso', 'top']);
  const typical = [...secs].sort((a, b) => b.batteries - a.batteries)[0];
  const secView = typical ? await drawViews(s.items.filter((i) => i.section === typical.n), origin, [], ['front', 'side']) : {};
  progress('Capturing the satellite view…');
  const layoutPts: LngLat[] = gen.flatMap((i) => corners(i)).map((q) => fromLocal(q, origin));
  const shots = await captureViews(layoutPts, s.boundary, !views.iso);
  const info = await infoP;
  progress('Building the PDF…');

  // ---------- document
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  // "bold" maps to Chivo Regular: nothing in the report is heavier than 400
  doc.addFileToVFS('Chivo-Light.ttf', CHIVO_LIGHT_B64);
  doc.addFileToVFS('Chivo-Regular.ttf', CHIVO_REG_B64);
  doc.addFont('Chivo-Light.ttf', 'Chivo', 'normal');
  doc.addFont('Chivo-Regular.ttf', 'Chivo', 'bold');
  const logo = await loadImage(logoUrl);
  const site = s.projectName || 'BESS site';
  const who = [s.customer, s.contact?.company].filter(Boolean).join('  |  ');

  const font = (size: number, bold = false, color: RGB = INK) => {
    doc.setFont('Chivo', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  /** debrief-style running header: date left, logo right; page number centred at the foot */
  const header = (n: number) => {
    const lh = 6.5;
    const lw = (lh * logo.w) / logo.h;
    doc.addImage(logo.data, 'PNG', W - M - lw, 11, lw, lh);
    font(7, false, INK);
    doc.text(`${site}  ·  ${today()}`, M, 15);
    footer(n);
  };
  const footer = (n: number) => {
    font(7.5, false, INK);
    doc.text(String(n), W / 2, H - 11, { align: 'center' });
    font(6, false, GREY);
    doc.text('Indicative screening layout generated with UnitySYST. Not for construction.', W / 2, H - 6.5, { align: 'center' });
  };
  /** letter-spaced small capitals, the debrief's label style */
  const kicker = (text: string, x: number, y: number, size = 7, color: RGB = INK, align: 'left' | 'right' = 'left') => {
    font(size, false, color);
    const t = text.toUpperCase();
    const cs = size * 0.16;
    // jsPDF does not count character spacing when aligning, so right-align by hand
    const w = doc.getTextWidth(t) + cs * (t.length - 1);
    doc.setCharSpace(cs);
    doc.text(t, align === 'right' ? x - w : x, y);
    doc.setCharSpace(0);
  };
  const rule = (y: number, x0 = M, x1 = W - M, dotted = false, w = 0.25) => {
    doc.setDrawColor(...(dotted ? GREY : TEAL));
    doc.setLineWidth(dotted ? 0.15 : w);
    if (dotted) doc.setLineDashPattern([0.3, 0.6], 0);
    doc.line(x0, y, x1, y);
    if (dotted) doc.setLineDashPattern([], 0);
  };
  /** section block: spaced-caps title over a thin black rule (height kept for call compatibility) */
  const box = (title: string, y: number, _h?: number, x = M, w = CW) => {
    kicker(title, x, y);
    rule(y + 2.5, x, x + w);
    return y + 9;
  };
  /** a small titled column of label / value pairs inside a box */
  const column = (title: string, list: [string, string][], x: number, y: number, w: number, labelW = w * 0.45) => {
    font(8.5, true, TEAL);
    doc.text(title, x, y);
    y += 4.8;
    for (const [k, v] of list) {
      font(7.6, false, GREY);
      doc.text(k, x, y);
      font(7.6, false, INK);
      const lines = doc.splitTextToSize(v, w - labelW) as string[];
      doc.text(lines, x + labelW, y);
      y += Math.max(1, lines.length) * 3.6 + 0.6;
    }
    return y;
  };
  /** debrief-style heading: Regular weight, sentence case, thin full-width rule */
  const h2 = (text: string, y: number) => {
    font(13, true, TEAL);
    doc.text(text, M, y);
    rule(y + 3);
    return y + 9;
  };
  /** two-column parameter / value rows; returns the next y */
  const rows = (list: [string, string][], y: number, x = M, w = CW, labelW = 55) => {
    for (const [k, v] of list) {
      font(8.5, false, INK);
      const lines = doc.splitTextToSize(v, w - labelW - 2) as string[];
      const hgt = Math.max(1, lines.length) * 4.2 + 1.6;
      rule(y + hgt - 1.3, x, x + w, true);
      font(8.5, false, GREY);
      doc.text(k, x, y + 3);
      font(8.5, false, INK);
      doc.text(lines, x + labelW, y + 3);
      y += hgt;
    }
    return y + 2;
  };
  const image = (data: string | null, aspect: number, x: number, y: number, w: number, maxH: number, note: string) => {
    let h = w / aspect;
    let ww = w;
    if (h > maxH) {
      h = maxH;
      ww = h * aspect;
    }
    if (data) doc.addImage(data, 'JPEG', x + (w - ww) / 2, y, ww, h);
    else {
      doc.setFillColor(...PALE);
      doc.rect(x, y, w, h, 'F');
      font(9, false, TEAL);
      doc.text(note, x + w / 2, y + h / 2, { align: 'center' });
    }
    return y + h;
  };
  /** a drawing with a scale bar (and a north arrow on the plan); returns the bottom y */
  const drawing = (d: Drawing | undefined, x: number, y: number, w: number, maxH: number, opts: { north?: boolean; barBelow?: boolean; frame?: boolean } = {}) => {
    if (!d) return y;
    let h = w / d.aspect;
    let ww = w;
    if (h > maxH) {
      h = maxH;
      ww = h * d.aspect;
    }
    doc.addImage(d.data, 'JPEG', x + (w - ww) / 2, y, ww, h);
    if (opts.frame !== false) {
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.2);
      doc.rect(x, y, w, h);
    }
    const mPerMm = d.widthM / ww;
    const want = d.widthM / 5;
    const len = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].reduce((b, v) => (Math.abs(v - want) < Math.abs(b - want) ? v : b), 10);
    const bw = len / mPerMm;
    const bx = x + 4;
    const by = opts.barBelow ? y + h + 4.5 : y + h - 5;
    doc.setDrawColor(...TEAL);
    doc.setLineWidth(0.2);
    for (let k = 0; k < 4; k++) {
      if (k % 2) doc.setFillColor(...WHITE);
      else doc.setFillColor(...TEAL);
      doc.rect(bx + (k * bw) / 4, by, bw / 4, 1.4, 'FD');
    }
    font(6.5, false, INK);
    doc.text('0', bx, by - 1);
    doc.text(`${len} m`, bx + bw, by - 1, { align: 'center' });
    if (opts.north) {
      const nx = x + w - 8;
      const ny = y + 6;
      doc.setFillColor(...TEAL);
      doc.triangle(nx, ny - 3, nx - 2, ny + 2.5, nx + 2, ny + 2.5, 'F');
      font(7, true, TEAL);
      doc.text('N', nx, ny + 6.5, { align: 'center' });
    }
    return y + h + (opts.barBelow ? 7 : 0);
  };
  /** the debrief's signature block: rule, name line, details right, dotted rule */
  const contactBox = (y: number) => {
    rule(y);
    font(13, true, TEAL);
    doc.text('Reach out to us', M, y + 8);
    font(8.5, false, INK);
    // follow-up notice (Aditya, 21.10.26): said in the report, not on the contact form
    const note = doc.splitTextToSize('We will store these details and follow up on your project. Talk to the UnityESS team about a detailed design, a site survey and a proposal for this site.', 118) as string[];
    doc.text(note, M, y + 13.5, { lineHeightFactor: 1.25 });
    font(9, false, INK);
    doc.text(UNITYESS_CONTACT.email, W - M, y + 8, { align: 'right' });
    doc.text(UNITYESS_CONTACT.phone, W - M, y + 14, { align: 'right' });
    rule(y + 20, M, W - M, true);
    return y + 20;
  };
  /** headline figures, debrief style: big light numbers between thin rules, vertical dividers */
  const tiles = (list: [string, string, string][], y: number, perRow = list.length, th = 26) => {
    const tw = CW / perRow;
    rule(y);
    list.forEach(([big, label, sub], k) => {
      const x = M + (k % perRow) * tw;
      const ty = y + Math.floor(k / perRow) * th;
      if (k % perRow) {
        doc.setDrawColor(...TEAL);
        doc.setLineWidth(0.2);
        doc.line(x, ty + 4, x, ty + th - 4);
      }
      const px = k % perRow ? x + 5 : x;
      font(perRow > 3 ? 19 : 24, false, TEAL);
      doc.text(big, px, ty + 12);
      font(7.4, false, INK);
      const ll = doc.splitTextToSize(label, tw - 8) as string[];
      doc.text(ll, px, ty + 17.5);
      font(6.6, false, GREY);
      doc.text(doc.splitTextToSize(sub, tw - 8) as string[], px, ty + 17.5 + ll.length * 3.3 + 0.7);
    });
    const end = y + Math.ceil(list.length / perRow) * th;
    rule(end);
    return end;
  };
  /** grayscale copy of a JPEG data URL, for the black-and-white look */
  const gray = async (data: string | null): Promise<string | null> => {
    if (!data) return null;
    try {
      const img = new Image();
      img.src = data;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d')!;
      g.filter = 'grayscale(1) contrast(1.04)';
      g.drawImage(img, 0, 0);
      return c.toDataURL('image/jpeg', 0.85);
    } catch {
      return data;
    }
  };
  for (const v of [views, secView] as Partial<Record<string, Drawing>>[]) for (const d of Object.values(v)) if (d) d.data = (await gray(d.data)) ?? d.data;
  shots.plan = await gray(shots.plan);
  shots.hero = await gray(shots.hero);

  // ===== 1. cover (debrief page-one pattern: kicker, light headline, byline, stat strip, picture)
  {
    const lh = 9;
    const lw = (lh * logo.w) / logo.h;
    doc.addImage(logo.data, 'PNG', W - M - lw, 12, lw, lh);
    font(7, false, INK);
    doc.text(today(), M, 17);
    kicker('UnitySYST  ·  BESS site report', M, 36);
    font(30, false, TEAL);
    const headline = doc.splitTextToSize(`${nf(nameplate, 0)} MWh of battery storage for ${site}*`, CW * 0.86) as string[];
    doc.text(headline, M, 50, { lineHeightFactor: 1.12 });
    let y = 50 + (headline.length - 1) * 12 + 9;
    font(8.5, false, INK);
    const loc = info.address ? info.address.split(',').slice(0, 3).join(',').trim() : `${centre[1].toFixed(4)}, ${centre[0].toFixed(4)}`;
    doc.text([who ? `Prepared for ${who}` : null, 'UnityESS', loc, today()].filter(Boolean).join('  ·  '), M, y);
    y += 6;
    y = tiles(
      [
        [`${nf(nameplate, 1)} MWh`, 'installed energy', `${bats.length} x ${p.label.replace('UnityESS ', '')}`],
        [mwh(flow.delivered), 'delivered per cycle', 'at the MV point of connection'],
        [`${nf(powerMw, 1)} MW`, 'rated power', `${secs.length} sections`],
      ],
      y,
    );
    y += 6;
    y = views.iso
      ? drawing(views.iso, M, y, CW, H - 14 - 30 - y - 10, { frame: false })
      : image(shots.hero, shots.heroAspect, M, y, CW, H - 14 - 30 - y - 10, '3D view not available in this browser');
    // liability note (Aditya, 21.10.26), keyed to the asterisk on the headline
    font(7.5, false, INK);
    doc.text('* These are recommendations. Ornate Agencies Private Limited holds no liability for these.', M, H - 14 - 26 - 4);
    contactBox(H - 14 - 26);
    footer(1);
  }

  // ===== 2. project summary + contents
  doc.addPage();
  header(2);
  const cl = info.climate;
  {
    let y = box('Project summary', 32, 42);
    const cw = (CW - 8) / 3;
    column('Customer', [
      ['Customer', s.customer || '-'],
      ['Company', s.contact?.company || '-'],
      ['Contact', s.contact?.name || '-'],
      ['Phone', s.contact?.phone || '-'],
      ['Email', s.contact?.email || '-'],
    ], M, y, cw - 2, 17);
    column('Situation', [
      ['Latitude', `${Math.abs(centre[1]).toFixed(4)} ${centre[1] >= 0 ? 'N' : 'S'}`],
      ['Longitude', `${Math.abs(centre[0]).toFixed(4)} ${centre[0] >= 0 ? 'E' : 'W'}`],
      ['Altitude', info.elevationM !== null ? `${nf(info.elevationM)} m` : 'n/a'],
      ['Time zone', cl?.utcOffsetH !== null && cl?.utcOffsetH !== undefined ? `UTC${cl.utcOffsetH >= 0 ? '+' : ''}${cl.utcOffsetH}` : 'n/a'],
      ['Climate year', cl ? `${cl.year} (ERA5)` : 'n/a'],
    ], M + cw + 4, y, cw - 2, 22);
    column('Site', [
      ['Location', info.address ? info.address.split(',').slice(0, 3).join(',') : 'n/a'],
      ['Plot area', `${nf(plotM2)} m²`],
      ['', `${nf(plotM2 / 4046.86, 2)} acres`],
      ['Mean temp.', cl ? `${cl.meanC.toFixed(1)} °C` : 'n/a'],
    ], M + 2 * (cw + 4), y, cw - 2, 18);

    y = box('System summary', 84, 34);
    const half = (CW - 8) / 2;
    column('Battery system', [
      ['Battery', p.label],
      ['Units', `${bats.length} ${isUltima ? 'containers' : 'cabinets'}`],
      ['PCS', pcs.length ? `${pcs.length} x ${product('pcs_hv_2500').label.replace('UnityESS ', '')}` : 'built into the cabinets'],
      ['Sections', sectionMix(secs).split(': ').slice(1).join(': ') || '-'],
    ], M, y, half - 2, 22);
    column('Layout and grid', [
      ['Topology', pattern ? PATTERN_LABEL[pattern] : 'custom'],
      ['Step-up', trfs.length ? `${trfs.length} transformers (${mix(byMva)})` : 'LT connection'],
      ['Auxiliary', auxs.length ? `${auxs.length} transformers (${mix(byAux)})` : 'not required'],
      ['Spacing', preset ? preset.label : 'custom rules'],
    ], M + 8 + half, y, half - 8, 20);

    kicker('Results summary', M, 128);
    y = tiles(
      [
        [`${nf(nameplate, 1)}`, 'MWh installed', 'nameplate'],
        [`${nf(flow.delivered / 1000, 1)}`, 'MWh per cycle', 'delivered at MV'],
        [`${nf(powerMw, 1)}`, 'MW rated power', 'PCS nameplate'],
        [powerMw ? `${nf(flow.delivered / 1000 / powerMw, 1)} h` : '-', 'duration', 'at rated power'],
        [`${nf(-co2Solar * 365)}`, 't CO₂ avoided a year', 'if charged from solar'],
      ],
      131,
    );
    font(6.6, false, GREY);
    doc.text('Energy figures at standard conditions: 0.5C, 1 cycle per day, 25 ± 2 °C. Delivered energy is at the MV point of connection.', M, y + 5);

    y = box('Contents', 176, 62);
    const toc: [string, number][] = [
      ['Project and results summary', 2],
      ['Layout drawings: plan view and typical section elevations', 3],
      ['Site and plot: areas, nearby features, satellite view, monthly temperatures', 4],
      ['Equipment and cables', 5],
      ['Energy flow at the MV point of connection', 6],
      ['CO₂ emission balance', 7],
      ['What comes next and how to reach us', 7],
    ];
    toc.forEach(([t, n], i) => {
      const ty = y + 2 + i * 7;
      font(8.5, false, GREY);
      doc.text(`0${i + 1}`, M, ty);
      font(8.5, false, INK);
      doc.text(t, M + 10, ty);
      doc.text(String(n), W - M, ty, { align: 'right' });
      rule(ty + 2.6, M, W - M, true);
    });
  }

  // ===== 3. layout drawings
  doc.addPage();
  header(3);
  {
    let y = h2('Plan view', 33);
    y = views.top
      ? drawing(views.top, M, y, CW, 112, { north: true })
      : image(shots.plan, shots.planAspect, M, y, CW, 112, 'Plan view not available in this browser');
    font(7.5, false, INK);
    doc.text('Plot boundary as a thin outline; perimeter road in dark grey. Drawn to scale from the layout.', M, y + 4);
    if (typical && (secView.front || secView.side)) {
      y = h2(`Typical section: section ${typical.n}, ${typical.batteries} ${isUltima ? 'containers' : 'cabinets'}`, y + 12);
      const half = (CW - 6) / 2;
      font(8, true, TEAL);
      doc.text('Elevation A: looking across the rows', M, y);
      doc.text('Elevation B: looking along the rows', M + half + 6, y);
      const yA = drawing(secView.front, M, y + 2, half, 46, { barBelow: true });
      const yB = drawing(secView.side, M + half + 6, y + 2, half, 46, { barBelow: true });
      y = Math.max(yA, yB);
    }
    y = h2('Equipment in this layout', y + 6);
    const list: [string, number, string][] = [
      [p.label, bats.length, `${nf(p.l, 2)} x ${nf(p.w, 2)} x ${nf(p.h, 2)} m`],
    ];
    if (pcs.length) {
      const P = product('pcs_hv_2500');
      list.push([P.label, pcs.length, `${nf(P.l, 2)} x ${nf(P.w, 2)} x ${nf(P.h, 2)} m`]);
    }
    for (const [k, n] of byMva) list.push([`Step-up transformer, ${k}`, n, 'oil-filled, outdoor']);
    for (const [k, n] of byAux) list.push([`Auxiliary transformer, ${k}`, n, 'one per section']);
    const others = new Map<string, number>();
    for (const i of s.items) if (['mcr', 'building', 'substation', 'rmu', 'lt_panel', 'firewall'].includes(i.kind)) others.set(i.kind, (others.get(i.kind) ?? 0) + 1);
    const NAMES: Record<string, string> = { mcr: 'Main control room', building: 'Building', substation: 'Substation', rmu: 'Ring main unit', lt_panel: 'LT panel', firewall: 'Fire wall' };
    for (const [k, n] of others) list.push([NAMES[k] ?? k, n, '']);
    kicker('Item', M, y);
    kicker('Qty', M + 104, y);
    kicker('Size (L x W x H)', M + 120, y);
    y += 2;
    rule(y);
    for (const [n, q, d] of list) {
      y += 4;
      font(7.8, false, INK);
      doc.text(n, M, y);
      doc.text(String(q), M + 112, y, { align: 'right' });
      font(7.8, false, INK);
      doc.text(d, M + 120, y);
      y += 1.6;
      rule(y, M, W - M, true);
    }
    font(7, false, GREY);
    doc.text(`BESS block about ${nf(blockL)} x ${nf(blockW)} m including the perimeter road. Tallest equipment about ${nf(tallest, 1)} m above ground.`, M, y + 4);
  }

  // ===== 4. site and plot
  doc.addPage();
  header(4);
  {
    let y = h2('Plot', 33);
    const area = (m2: number) => `${nf(m2)} m²  |  ${nf(m2 * SQFT)} ft²  |  ${nf(m2 / 4046.86, 2)} acres`;
    y = rows([
      ['Plot area', area(plotM2)],
      [`Usable after ${s.rules.boundary_setback_m} m boundary setback`, area(usableM2)],
      ['Used by the BESS block', `${area(blockM2)} (incl. perimeter road)`],
      ['Free area remaining', area(Math.max(0, usableM2 - blockM2))],
    ], y, M, CW, 62);
    y = h2('On or near the plot', y + 6);
    font(8, false, INK);
    if (info.obstructions === null) {
      doc.text('OpenStreetMap could not be reached. Check the plot for trees, roads, water and power lines during the site survey.', M, y + 1);
      y += 6;
    } else if (!info.obstructions.length) {
      doc.text('Nothing is mapped on or within 30 m of the plot in OpenStreetMap. Confirm with a site survey.', M, y + 1);
      y += 6;
    } else {
      doc.text('Mapped in OpenStreetMap on or within 30 m of the plot. Check each one during the site survey:', M, y + 1);
      y = rows(info.obstructions.map((o) => [o.kind, `${o.count} mapped${o.names.length ? ` (${o.names.join(', ')})` : ''}`] as [string, string]), y + 4);
    }
    y = h2('Satellite view', y + 4);
    y = image(shots.plan, shots.planAspect, M, y, CW, 88, 'Satellite view not available in this browser');
    y = h2(`Monthly temperatures${cl ? `, ${cl.year}` : ''}`, y + 8);
    if (cl) {
      // bars: monthly mean; whiskers: mean daily max / min
      const ch = 44;
      const x0 = M + 10;
      const cw = CW - 12;
      const lo = Math.floor(Math.min(0, ...cl.monthly.min.filter(Number.isFinite)) / 10) * 10;
      const hi = Math.ceil(Math.max(...cl.monthly.max.filter(Number.isFinite)) / 10) * 10;
      const ty = (v: number) => y + ch - ((v - lo) / (hi - lo)) * ch;
      font(6.5, false, INK);
      for (let v = lo; v <= hi; v += 10) {
        doc.setDrawColor(...LINE);
        doc.setLineWidth(0.15);
        doc.line(x0, ty(v), x0 + cw, ty(v));
        doc.text(`${v}`, x0 - 2, ty(v) + 1, { align: 'right' });
      }
      doc.text('°C', x0 - 2, y - 2, { align: 'right' });
      const bw = cw / 12;
      const hot = cl.monthly.mean.indexOf(Math.max(...cl.monthly.mean.filter(Number.isFinite)));
      cl.monthly.mean.forEach((m, i) => {
        if (!Number.isFinite(m)) return;
        const bx = x0 + i * bw + bw * 0.22;
        // light palette: grey bars, the hottest month picked out in peach
        if (i === hot) doc.setFillColor(...PEACH);
        else doc.setFillColor(222, 222, 220);
        doc.rect(bx, ty(m), bw * 0.56, ty(lo) - ty(m), 'F');
        const mx = cl.monthly.max[i]!;
        const mn = cl.monthly.min[i]!;
        doc.setDrawColor(...GREY);
        doc.setLineWidth(0.2);
        doc.line(bx + bw * 0.28, ty(mx), bx + bw * 0.28, ty(mn));
        doc.line(bx + bw * 0.14, ty(mx), bx + bw * 0.42, ty(mx));
        doc.line(bx + bw * 0.14, ty(mn), bx + bw * 0.42, ty(mn));
        font(6.5, false, INK);
        doc.text(MONTHS[i]!, bx + bw * 0.28, y + ch + 4, { align: 'center' });
        font(5.8, false, INK);
        doc.text(m.toFixed(1), bx + bw * 0.28, ty(mx) - 1.2, { align: 'center' });
      });
      font(6.8, false, GREY);
      doc.text(`Bars: monthly mean; whiskers: average daily maximum and minimum. Year mean ${cl.meanC.toFixed(1)} °C. Source: Open-Meteo (ERA5 reanalysis).`, M, y + ch + 9);
    } else {
      font(8, false, INK);
      doc.text('Climate data not available.', M, y + 2);
    }
  }

  // ===== 5. equipment and cables
  doc.addPage();
  header(5);
  {
    const half = (CW - 6) / 2;
    const bat = p as typeof p & { cell?: string; dc_v?: string; cooling?: string; cycles?: number; standards?: string };
    const eqTop = 32;
    let y = eqTop + 9;
    const yL = column('Battery', [
      ['Model', p.label],
      ['Energy per unit', `${nf(unitKwh)} kWh`],
      ...(bat.cell ? [['Cells', bat.cell] as [string, string]] : []),
      ...(bat.dc_v ? [['DC voltage', `${bat.dc_v} V`] as [string, string]] : []),
      ...(bat.cooling ? [['Cooling', bat.cooling] as [string, string]] : []),
      ...(bat.cycles ? [['Cycle life', `${nf(bat.cycles)} cycles`] as [string, string]] : []),
      ['Size (L x W x H)', `${nf(p.l, 2)} x ${nf(p.w, 2)} x ${nf(p.h, 2)} m`],
      ...(bat.standards ? [['Standards', bat.standards] as [string, string]] : []),
      ['Units', `${bats.length}`],
    ], M, y, half - 4, 28);
    const P = product('pcs_hv_2500');
    const yR = pcs.length
      ? column('Power conversion (PCS)', [
          ['Model', P.label],
          ['Rated power', `${nf(P.power_kw ?? 0)} kW`],
          ['AC voltage', `${P.ac_v} V`],
          ['DC inputs', `${P.dc_inputs ?? '-'}`],
          ['Size (L x W x H)', `${nf(P.l, 2)} x ${nf(P.w, 2)} x ${nf(P.h, 2)} m`],
          ['Coupling', s.coupling === '1:1' ? '1 container : 1 PCS' : '2 containers : 1 PCS'],
          ['Units', `${pcs.length}`],
        ], M + 8 + half, y, half - 4, 26)
      : column('Power conversion', [['PCS', 'built into each cabinet'], ['Rated power', `${nf(p.power_kw ?? 0)} kW per cabinet`], ['AC voltage', `${p.ac_v ?? '-'} V`]], M + 8 + half, y, half - 4, 26);
    y = Math.max(yL, yR) + 4;
    rule(y - 3, M, W - M, true);
    const y2L = column('Step-up transformers', [
      ['Quantity', trfs.length ? `${trfs.length}` : 'none (LT connection)'],
      ...(trfs.length ? [['Ratings', mix(byMva)] as [string, string], ['Voltage', `${(P.ac_v ?? 690) / 1000} kV to MV (11 / 33 kV)`] as [string, string], ['Sizing', `${s.trf.factor} x the PCS power served`] as [string, string], ['Per section', 'one'] as [string, string]] : []),
    ], M, y, half - 4, 28);
    const y2R = column('Auxiliary transformers', [
      ['Quantity', auxs.length ? `${auxs.length}` : 'not required'],
      ...(auxs.length ? [['Ratings', mix(byAux)] as [string, string], ['Basis', `${AUX_KW_PER_CONTAINER} kW per container`] as [string, string], ['Fed from', 'the section transformer'] as [string, string], ['Per section', 'one'] as [string, string]] : []),
    ], M + 8 + half, y, half - 4, 26);
    font(6.4, false, GREY);
    const src = [p.source, pcs.length ? P.source : null].filter(Boolean).join('; ');
    doc.text(doc.splitTextToSize(`Specifications from UnityESS datasheets: ${src}.`, CW) as string[], M, Math.max(y2L, y2R) + 2);
    const eqBottom = Math.max(y2L, y2R) + 6;
    box('Equipment', eqTop, eqBottom - eqTop);

    const cabTop = eqBottom + 10;
    y = box('Cables recommended', cabTop, 44);
    const c = s.cable;
    rows([
      ['DC: battery to PCS', `${spec(c.dc, ' single-core')}, ${c.dc.grade}, ${c.dc.runs} run${c.dc.runs > 1 ? 's' : ''} per pole`],
      ['LV AC: PCS to transformer', `${spec(c.ac, ' single-core')}, one core per phase, up to ${c.ac.runs} runs per phase`],
      ['Auxiliary feed', `${spec(c.auxFeed)}, section transformer to auxiliary transformer`],
      ['Auxiliary supply', `${spec(c.aux)}, auxiliary transformer to each container`],
    ], y - 1, M, CW, 50);
    font(6.8, false, GREY);
    doc.text('Scope ends at the transformer LV winding; the HV side is an open point to the substation. Lengths and routing come with the detailed design.', M, y + 30);

    y = box('Spacing and safety', cabTop + 54, 30);
    rows([
      ['Spacing standard', preset ? preset.label : 'custom rules'],
      ['Boundary setback', `${s.rules.boundary_setback_m} m from the plot edge`],
      ['Access', 'perimeter road around the whole system; no roads between battery rows'],
    ], y - 1, M, CW, 50);
  }

  // ===== 6. energy flow
  doc.addPage();
  header(6);
  {
    let y = h2('Energy flow at the MV point of connection', 33);
    font(8.5, false, INK);
    const intro = doc.splitTextToSize(
      `One full cycle of the whole site: energy drawn from the 11 / 33 kV point of connection to charge ${bats.length} ${isUltima ? 'containers' : 'cabinets'}, the energy they store, and the energy they send back. Losses and the auxiliary supply (cooling, controls, fire safety) branch off below.`,
      CW,
    ) as string[];
    doc.text(intro, M, y);
    y += intro.length * 4 + 6;
    y = drawSankey(doc, flow, M, y, CW, { unit: 'MWh', font });
    rule(y, M, W - M, true);
    kicker('Standard conditions:  0.5C  ·  1 cycle per day  ·  25 ± 2 °C ambient', M, y + 5.5);
    rule(y + 8.5, M, W - M, true);
    y = h2('Per cycle', y + 18);
    const per = flow1;
    const lines: [string, number, number, boolean][] = [
      ['Energy drawn to charge (incl. auxiliary)', flow.fromGrid, per.fromGrid, true],
      ['Auxiliary supply over the day', flow.aux, per.aux, false],
      ['Step-up transformer, both directions', flow.chargeStepUp + flow.dischargeStepUp, per.chargeStepUp + per.dischargeStepUp, false],
      ['Switchgear, both directions', flow.chargeSwitchgear + flow.dischargeSwitchgear, per.chargeSwitchgear + per.dischargeSwitchgear, false],
      ['Cables, both directions', flow.chargeCables + flow.dischargeCables, per.chargeCables + per.dischargeCables, false],
      ['Battery charging and discharging', flow.chargeBattery + flow.dischargeBattery, per.chargeBattery + per.dischargeBattery, false],
      ['Energy stored', flow.stored, per.stored, true],
      ['Energy delivered to the point of connection', flow.delivered, per.delivered, true],
    ];
    kicker('Site', M + 130, y, 7, INK, 'right');
    kicker(`Per ${isUltima ? 'container' : 'cabinet'}`, W - M, y, 7, INK, 'right');
    y += 2;
    rule(y);
    for (const [k, v, v1, strong] of lines) {
      y += 4.4;
      font(8.2, strong, strong ? INK : GREY);
      doc.text(k, strong ? M : M + 5, y);
      font(8.2, strong, INK);
      doc.text(mwh(v), M + 130, y, { align: 'right' });
      doc.text(`${nf(v1)} kWh`, W - M, y, { align: 'right' });
      y += 1.6;
      rule(y, M, W - M, true);
    }
  }

  // ===== 7. CO2 balance + next + contact
  doc.addPage();
  header(7);
  {
    let y = h2('CO₂ emission balance', 33);
    font(8.5, false, INK);
    const intro = doc.splitTextToSize(
      "Net impact = emissions from the energy drawn to charge, minus the coal-fired emissions displaced by the energy the battery delivers. India's grid is coal-heavy, so delivered energy is taken to displace coal.",
      CW,
    ) as string[];
    doc.text(intro, M, y);
    y += intro.length * 4 + 5;
    const cols = [M, M + 82, M + 132];
    const colW = 43;
    kicker('Per cycle, 1 cycle a day', cols[0]!, y + 5);
    kicker('From the grid', cols[1]! + colW, y + 5, 7, INK, 'right');
    kicker('From solar', cols[2]! + colW + 3, y + 5, 7, INK, 'right');
    y += 7.5;
    rule(y);
    const t = (kwh: number, ef: number) => (kwh * ef) / 1e6;
    const body: [string, string, string, boolean][] = [
      ['Emission factor of the charging energy', `${EF_G_PER_KWH.coal} g CO₂ / kWh`, `${EF_G_PER_KWH.solar} g CO₂ / kWh`, false],
      ['Energy drawn to charge (incl. auxiliary)', mwh(flow.fromGrid), mwh(flow.fromGrid), false],
      ['Emissions from charging', `${nf(t(flow.fromGrid, EF_G_PER_KWH.coal), 1)} t`, `${nf(t(flow.fromGrid, EF_G_PER_KWH.solar), 1)} t`, false],
      ['Energy delivered', mwh(flow.delivered), mwh(flow.delivered), false],
      ['Coal-fired emissions displaced', `${nf(t(flow.delivered, EF_G_PER_KWH.coal), 1)} t`, `${nf(t(flow.delivered, EF_G_PER_KWH.coal), 1)} t`, false],
      ['Net impact per cycle', signed(co2Grid, 1), signed(co2Solar, 1), true],
      ['Net impact per year (365 cycles)', signed(co2Grid * 365, 0), signed(co2Solar * 365, 0), true],
    ];
    body.forEach(([k, a, b, strong], i) => {
      font(8.2, strong, strong ? INK : GREY);
      doc.text(k, cols[0]!, y + 5);
      font(strong ? 9.5 : 8.2, strong, INK);
      doc.text(a, cols[1]! + colW, y + 5, { align: 'right' });
      doc.text(b, cols[2]! + colW + 3, y + 5, { align: 'right' });
      y += 7.5;
      if (i < body.length - 1) rule(y, M, W - M, true);
    });
    rule(y);
    y += 8;
    y = tiles(
      [
        [`${nf(-co2Solar * 365)} t`, 'CO₂ avoided every year if your battery charges from solar', 'against the same energy from the coal-heavy grid'],
        [`${nf(co2Grid * 365)} t`, 'CO₂ added every year if your battery charges from the grid', 'the energy lost in a cycle, at the coal emission factor'],
      ],
      y,
    );
    y += 6;
    font(7.6, false, GREY);
    const note = doc.splitTextToSize(
      `A battery charged from a coal-heavy grid stores and returns the same coal energy, so its own losses add a little CO₂; its value there is shifting and firming power. Charged from solar, the same battery replaces coal-fired evening power and avoids about ${nf(-co2Solar * 365)} t CO₂ a year. Emission factors: coal ${EF_G_PER_KWH.coal} g CO₂/kWh (low end of direct operational emissions, 850 to 1,020 g); solar ${EF_G_PER_KWH.solar} g CO₂-eq/kWh (high end of lifecycle emissions, 33 to 50 g). Standard conditions: 0.5C, 1 cycle per day, 25 ± 2 °C.`,
      CW,
    ) as string[];
    doc.text(note, M, y);
    y += note.length * 3.7 + 8;
    y = h2('What comes next', y);
    font(8.5, false, INK);
    const next = doc.splitTextToSize(
      'This free report is a first look at what the site can hold. The UnityESS team can follow up with a detailed design: dimensioned layout drawings, the single-line diagram, the full cable schedule, a detailed loss analysis, fire and clearance compliance, and a site survey.',
      CW,
    ) as string[];
    doc.text(next, M, y + 1);
    y += next.length * 4.2 + 6;
    contactBox(Math.max(y, H - 14 - 30));
  }

  const name = `UnitySYST_${site.replace(/[^\w-]+/g, '_')}_${bats.length}x${p.label.replace('UnityESS ', '').replace(/\s+/g, '')}_${today()}.pdf`;
  doc.save(name);
  return name;
}

/** "+47.8 t added" / "241.9 t avoided" */
function signed(t: number, d: number): string {
  return t >= 0 ? `+${nf(t, d)} t added` : `${nf(-t, d)} t avoided`;
}
