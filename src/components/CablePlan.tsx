/**
 * Clean 2D drawing of the physical layout (layout grid squared to the page, north-ish up)
 * with the cable routes drawn over it. Wheel to zoom, drag to pan, hover/click a cable.
 */
import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import type { XY } from '../engine/geo';
import { corners, rotatePoint } from '../engine/rect';
import { CABLE_COLOR, CABLE_LABEL, type CableRun, type OpenPoint } from '../engine/cables';
import { sectionSummaries } from '../engine/layout/sections';
import type { Item } from '../engine/layout/types';

const FILL: Record<string, [string, string]> = {
  battery: ['#ffffff', '#5b6b75'],
  pcs: ['#4f7a90', '#2f4f60'],
  plinth: ['#ebe7df', '#b9b2a6'],
  transformer: ['#7c8a63', '#55613f'],
  aux_transformer: ['#a7b47c', '#6e7a48'],
  lt_panel: ['#9fb2c0', '#5b6b75'],
  ems_panel: ['#cfd8e3', '#2f6fb5'],
  rmu: ['#8e9ba8', '#5b6b75'],
  mcr: ['#e4ddcf', '#9c8f7a'],
  building: ['#e4ddcf', '#9c8f7a'],
  substation: ['#efe9dd', '#9c8f7a'],
  firewall: ['#b5ada2', '#7d756b'],
  parking: ['#e9ecef', '#adb5bd'],
  zone: ['rgba(229,100,90,0.12)', '#e5645a'],
  road: ['#d5dade', '#d5dade'],
};
const ORDER = ['zone', 'road', 'parking', 'substation', 'building', 'plinth', 'firewall', 'battery', 'pcs', 'lt_panel', 'ems_panel', 'rmu', 'mcr', 'aux_transformer', 'transformer'];
const PICKABLE = new Set(['battery', 'pcs', 'plinth', 'transformer', 'aux_transformer', 'lt_panel', 'ems_panel']);
const LABELLED = new Set(['transformer', 'aux_transformer', 'mcr', 'rmu', 'substation', 'building']);

interface Props {
  items: Item[];
  runs: CableRun[];
  open: OpenPoint[];
  show: { dc: boolean; lvac: boolean; aux: boolean };
  showSections?: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Section / transformer views: click picks equipment or a section; highlighted items drag. */
  pick?: (item: Item | null, section: number | null, shift: boolean) => void;
  highlight?: Set<string>;
  onMoveStart?: () => void;
  onMove?: (dx: number, dy: number) => void;
  onMoveEnd?: () => void;
}

export default function CablePlan({ items, runs, open, show, showSections = true, selected, onSelect, pick, highlight, onMoveStart, onMove: onMoveSel, onMoveEnd }: Props) {
  const angle = items.find((i) => i.generated && i.kind === 'battery')?.rot ?? 0;
  // page frame: layout grid squared to the page; svg y points down, so flip
  const P = (p: XY): XY => {
    const q = rotatePoint(p, [0, 0], -angle);
    return [q[0], -q[1]];
  };
  const sections = useMemo(() => sectionSummaries(items), [items]);
  const bounds = useMemo(() => {
    const pts = items.flatMap((i) => corners(i)).map(P);
    if (!pts.length) return { x: -50, y: -50, w: 100, h: 100 };
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const m = 8;
    return { x: Math.min(...xs) - m, y: Math.min(...ys) - m, w: Math.max(...xs) - Math.min(...xs) + 2 * m, h: Math.max(...ys) - Math.min(...ys) + 2 * m };
  }, [items, angle]); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState<typeof bounds | null>(null);
  const vb = view ?? bounds;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; vb: typeof vb } | null>(null);
  const [hover, setHover] = useState<{ run: CableRun; x: number; y: number } | null>(null);

  const toSvg = (cx: number, cy: number) => {
    const r = svg.current!.getBoundingClientRect();
    const k = Math.max(vb.w / r.width, vb.h / r.height); // preserveAspectRatio meet
    const ox = vb.x + vb.w / 2 - (r.width * k) / 2;
    const oy = vb.y + vb.h / 2 - (r.height * k) / 2;
    return { x: ox + (cx - r.left) * k, y: oy + (cy - r.top) * k, k };
  };
  const onWheel = (e: WheelEvent) => {
    const p = toSvg(e.clientX, e.clientY);
    const f = Math.exp(e.deltaY * 0.0015);
    setView({ x: p.x - (p.x - vb.x) * f, y: p.y - (p.y - vb.y) * f, w: vb.w * f, h: vb.h * f });
  };
  // svg point → layout metres (inverse of P)
  const toLocal = (cx: number, cy: number): XY => {
    const p = toSvg(cx, cy);
    return rotatePoint([p.x, -p.y], [0, 0], angle);
  };
  const moving = useRef<XY | null>(null);
  const onDown = (e: PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const t = e.target as Element;
    const id = t.getAttribute('data-id');
    const sec = t.getAttribute('data-sec');
    if (pick && (id || sec)) {
      const it = id ? items.find((i) => i.id === id) ?? null : null;
      const already = id ? highlight?.has(id) : false;
      if (!already || e.shiftKey) pick(it, sec ? Number(sec) : it?.section ?? null, e.shiftKey);
      if (!e.shiftKey && onMoveSel) {
        // freeze the frame while dragging: a view fitted to the items would shift under the pointer
        if (!view) setView(vb);
        onMoveStart?.();
        moving.current = toLocal(e.clientX, e.clientY);
      }
      drag.current = null;
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY, vb };
  };
  const onMove = (e: PointerEvent) => {
    if (moving.current && onMoveSel) {
      const p = toLocal(e.clientX, e.clientY);
      const dx = p[0] - moving.current[0];
      const dy = p[1] - moving.current[1];
      if (Math.hypot(dx, dy) > 0.05) {
        onMoveSel(dx, dy);
        moving.current = p;
      }
      return;
    }
    if (!drag.current) return;
    const { k } = toSvg(e.clientX, e.clientY);
    const d = drag.current;
    setView({ ...d.vb, x: d.vb.x - (e.clientX - d.x) * k, y: d.vb.y - (e.clientY - d.y) * k });
  };
  const onUp = (e: PointerEvent) => {
    if (moving.current) onMoveEnd?.();
    moving.current = null;
    const d = drag.current;
    drag.current = null;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 && (e.target as Element).tagName === 'svg') {
      onSelect(null);
      pick?.(null, null, false);
    }
  };

  const visible = (r: CableRun) => (r.kind === 'dc' ? show.dc : r.kind === 'lvac' || r.kind === 'cabac' || r.kind === 'ltout' ? show.lvac : show.aux);
  const fs = Math.max(0.9, Math.min(vb.w, vb.h) / 70); // label size in metres, readable at any zoom
  const sorted = [...items].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  return (
    <div className="planwrap">
      <svg
        ref={svg}
        className="cableplan"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        onWheel={onWheel}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
      >
        {/* sections: soft tint under the equipment (labels are drawn on top, after the cables) */}
        {showSections &&
          sections.map((sec) => (
            <polygon
              key={`t${sec.n}`}
              data-sec={pick ? sec.n : undefined}
              className={pick ? 'pl-pick' : undefined}
              points={corners(sec.outline).map(P).map((p) => p.join(',')).join(' ')}
              fill={sec.n % 2 ? 'rgba(208,138,28,0.07)' : 'rgba(18,95,107,0.06)'}
              stroke="rgba(176,111,14,0.45)"
              strokeWidth={0.1}
              strokeDasharray="0.8 0.8"
            />
          ))}
        {/* equipment */}
        {sorted.map((i) => {
          const pts = corners(i).map(P);
          const [f, st] = FILL[i.kind] ?? ['#eee', '#999'];
          const c = P([i.cx, i.cy]);
          const longX = Math.abs(pts[1]![0] - pts[0]![0]) + Math.abs(pts[1]![1] - pts[0]![1]) >= Math.abs(pts[2]![0] - pts[1]![0]) + Math.abs(pts[2]![1] - pts[1]![1]);
          return (
            <g key={i.id}>
              <polygon
                points={pts.map((p) => p.join(',')).join(' ')}
                fill={f}
                stroke={st}
                strokeWidth={0.12}
                data-id={pick && PICKABLE.has(i.kind) ? i.id : undefined}
                className={pick && PICKABLE.has(i.kind) ? 'pl-pick' : undefined}
              />
              {i.kind === 'road' && (
                <line
                  x1={longX ? (pts[0]![0] + pts[3]![0]) / 2 : (pts[0]![0] + pts[1]![0]) / 2}
                  y1={longX ? (pts[0]![1] + pts[3]![1]) / 2 : (pts[0]![1] + pts[1]![1]) / 2}
                  x2={longX ? (pts[1]![0] + pts[2]![0]) / 2 : (pts[3]![0] + pts[2]![0]) / 2}
                  y2={longX ? (pts[1]![1] + pts[2]![1]) / 2 : (pts[3]![1] + pts[2]![1]) / 2}
                  stroke="#fff" strokeWidth={0.2} strokeDasharray="1.5 1.5"
                />
              )}
              {i.kind === 'battery' && i.frontDeg !== undefined && <FanEnd i={i} P={P} />}
              {LABELLED.has(i.kind) && (() => {
                const t = i.kind === 'mcr' ? 'MCR' : i.kind === 'rmu' ? 'RMU' : i.label.split(' · ')[0]!.split(' / ')[0]!;
                const long = Math.max(i.l, i.w);
                const short = Math.min(i.l, i.w);
                const size = Math.min(fs, short * 0.5, (long * 0.9) / (0.62 * t.length));
                return (
                  <text x={c[0]} y={c[1]} className="pl-label" fontSize={size} textAnchor="middle" dominantBaseline="middle">
                    {t}
                  </text>
                );
              })()}
            </g>
          );
        })}
        {/* selection: dark teal shading */}
        {highlight &&
          items
            .filter((i) => highlight.has(i.id))
            .map((i) => (
              <polygon
                key={`h${i.id}`}
                points={corners({ ...i, l: i.l + 0.4, w: i.w + 0.4 }).map(P).map((p) => p.join(',')).join(' ')}
                fill="rgba(14,95,107,0.6)"
                stroke="#0a4a54"
                strokeWidth={0.2}
                data-id={i.id}
                className="pl-pick"
              />
            ))}
        {/* cables */}
        {runs.filter(visible).map((r) => {
          const on = selected === r.id || hover?.run.id === r.id;
          const w = r.kind === 'lvac' ? 2.6 : r.kind === 'dc' ? 2.2 : r.kind === 'auxfeed' ? 1.8 : 1.3;
          return (
            <polyline
              key={r.id}
              points={r.path.map(P).map((p) => p.join(',')).join(' ')}
              fill="none"
              stroke={CABLE_COLOR[r.kind]}
              strokeWidth={on ? w + 2.5 : w}
              strokeDasharray={r.kind === 'aux' ? '2 3' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className="pl-cable"
              onPointerEnter={(e) => setHover({ run: r, x: e.clientX, y: e.clientY })}
              onPointerLeave={() => setHover(null)}
              onClick={() => onSelect(r.id)}
            />
          );
        })}
        {/* section labels: small tags at each section's top-left corner, above everything */}
        {showSections &&
          sections.map((sec) => {
            const pts = corners(sec.outline).map(P);
            const x = Math.min(...pts.map((p) => p[0]));
            const y = Math.min(...pts.map((p) => p[1]));
            const t = `S${sec.n}`;
            const h = fs * 1.15;
            return (
              <g key={`l${sec.n}`} className="pl-sectag">
                <rect x={x} y={y - h} width={h * (0.62 * t.length + 0.6)} height={h} rx={h * 0.25} fill="#b06f0e" />
                <text x={x + h * 0.3} y={y - h / 2} fontSize={fs * 0.8} fill="#fff" dominantBaseline="middle" className="pl-sec2">
                  {t}
                </text>
              </g>
            );
          })}
        {/* HV open points */}
        {show.lvac &&
          open.map((o) => {
            const p = P(o.at);
            const tip = P([o.at[0] + o.n[0], o.at[1] + o.n[1]]);
            const dx = tip[0] - p[0];
            const dy = tip[1] - p[1];
            const side = Math.abs(dx) >= Math.abs(dy); // label beside the HV face, pointing away
            return (
              <g key={o.trfId}>
                <circle cx={p[0]} cy={p[1]} r={0.6} fill="#fff" stroke={CABLE_COLOR.lvac} strokeWidth={0.25} />
                <text
                  x={p[0] + (side ? Math.sign(dx) * 0.9 : 0)}
                  y={p[1] + (side ? 0 : Math.sign(dy) * (0.9 + fs * 0.5))}
                  fontSize={fs * 0.85}
                  className="pl-open"
                  textAnchor={side ? (dx > 0 ? 'start' : 'end') : 'middle'}
                  dominantBaseline="middle"
                >
                  HV
                </text>
                <title>{o.label}</title>
              </g>
            );
          })}
      </svg>
      {hover && (
        <div className="pl-tip" style={{ left: hover.x + 12, top: hover.y + 12 }}>
          <b>{hover.run.id}</b> · {CABLE_LABEL[hover.run.kind]}
          <br />
          {hover.run.fromLabel} → {hover.run.toLabel}
          <br />
          {hover.run.routeM.toFixed(1)} m route · {hover.run.lengthM.toFixed(1)} m with allowance · {hover.run.spec}
        </div>
      )}
      <div className="pl-tools">
        <button onClick={() => setView(null)}>Fit</button>
        <span>Scroll to zoom · drag to pan</span>
      </div>
    </div>
  );
}

/** Blue bar on the container's fan end (its DC connection side). */
function FanEnd({ i, P }: { i: Item; P: (p: XY) => XY }) {
  const f = (i.frontDeg! * Math.PI) / 180;
  const t = (i.rot * Math.PI) / 180;
  const ux: XY = [Math.cos(t), Math.sin(t)];
  const uy: XY = [-Math.sin(t), Math.cos(t)];
  const along = Math.abs(Math.cos(f) * ux[0] + Math.sin(f) * ux[1]) > 0.7;
  const half = along ? i.l / 2 : i.w / 2;
  const n: XY = [Math.cos(f), Math.sin(f)];
  const side = along ? uy : ux;
  const span = (along ? i.w : i.l) / 2 - 0.1;
  const c: XY = [i.cx + n[0] * (half - 0.15), i.cy + n[1] * (half - 0.15)];
  const a = P([c[0] + side[0] * span, c[1] + side[1] * span]);
  const b = P([c[0] - side[0] * span, c[1] - side[1] * span]);
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#016297" strokeWidth={0.3} />;
}
