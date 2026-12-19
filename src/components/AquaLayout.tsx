/**
 * Aqua 4 topology editor (Aditya, 19.12.26): preset arrangements as tiles, a custom grid
 * (rows × columns, row and column gaps, centred), cabinets per LT panel, and a live preview of
 * the block drawn from the same engine that lays it out on the map. Then the LT panel and
 * transformer schedule of the placed layout.
 */
import { useState } from 'react';
import { product } from '../data/catalog';
import {
  AQUA4, AQUA4_KEY, CONNECTION_LABEL, MAX_PER_PANEL, PRESET_LABEL, aquaBlock, clearOf, outputCable, panelLen,
  type AquaPreset, type AquaTopology,
} from '../engine/layout/aqua';
import { usableFactor } from '../engine/sizing';
import { useSettledItems, useSizing } from '../store/derived';
import { useProject, useProjectUI } from '../store/project';

const PRESETS: AquaPreset[] = ['row1', 'rows2', 'rows2-facing', 'rows3', 'rows4', 'custom'];

/** Tiny glyph for a preset tile: cabinet rows, the front edge darker. */
function Glyph({ p }: { p: AquaPreset }) {
  const rows = p === 'row1' ? 1 : p === 'rows2' || p === 'rows2-facing' ? 2 : p === 'rows3' ? 3 : p === 'rows4' ? 4 : 3;
  const cols = p === 'custom' ? 4 : 5;
  const cw = 7;
  const ch = 5;
  const gx = 2;
  const gy = rows > 2 ? 4 : 6;
  const W = cols * cw + (cols - 1) * gx;
  const H = rows * ch + (rows - 1) * gy;
  return (
    <svg viewBox={`-2 -2 ${W + 4} ${H + 4}`} width="56" height="30" aria-hidden>
      {Array.from({ length: rows }).flatMap((_, r) =>
        Array.from({ length: cols }).map((__, c) => {
          const x = c * (cw + gx);
          const y = r * (ch + gy);
          const up = p === 'rows2-facing' && r === 1;
          return (
            <g key={`${r}-${c}`}>
              <rect x={x} y={y} width={cw} height={ch} rx={0.6} fill="#e9eef1" stroke="#125f6b" strokeWidth={0.6} />
              <line x1={x} x2={x + cw} y1={up ? y : y + ch} y2={up ? y : y + ch} stroke="#125f6b" strokeWidth={1.4} />
            </g>
          );
        }),
      )}
      {p === 'custom' && <path d={`M${W - 1} ${H + 1} l2 -2 M${W - 6} ${H + 1} l7 -7`} stroke="#c47a14" strokeWidth={0.8} />}
    </svg>
  );
}

/** Top-down preview of the block (same geometry as the map), with the clearance envelope. */
function Preview({ n, topo }: { n: number; topo: AquaTopology }) {
  const s = useProjectUI();
  if (n < 1) return <p className="hint">Set a target or draw a plot to see the arrangement.</p>;
  const b = aquaBlock(n, topo, s.connection, s.rules);
  const W = b.x1 - b.x0;
  const H = b.y1 - b.y0;
  const pad = Math.max(W, H) * 0.04;
  const fill: Record<string, [string, string]> = {
    battery: ['#eef2f5', '#125f6b'],
    lt_panel: ['#9fb2c0', '#1f4f86'],
    transformer: ['#a9b38f', '#5d6b45'],
    ems_panel: ['#cfd8e3', '#2f6fb5'],
  };
  const sw = Math.max(W, H) / 260;
  return (
    <div className="aquaprev">
      <svg viewBox={`${b.x0 - pad} ${-b.y1 - pad} ${W + 2 * pad} ${H + 2 * pad}`} preserveAspectRatio="xMidYMid meet">
        <rect x={b.x0} y={-b.y1} width={W} height={H} fill="none" stroke="#c47a14" strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 3}`} />
        {b.boxes.map((x) => {
          const [f, st] = fill[x.kind] ?? ['#eee', '#999'];
          const up = (x.front?.[1] ?? -1) > 0;
          return (
            <g key={x.id}>
              <rect x={x.x - x.l / 2} y={-(x.y + x.w / 2)} width={x.l} height={x.w} fill={f} stroke={st} strokeWidth={sw} />
              {x.kind === 'battery' && (
                <line x1={x.x - x.l / 2} x2={x.x + x.l / 2} y1={up ? -(x.y + x.w / 2) : -(x.y - x.w / 2)} y2={up ? -(x.y + x.w / 2) : -(x.y - x.w / 2)} stroke="#125f6b" strokeWidth={sw * 3} />
              )}
            </g>
          );
        })}
      </svg>
      <div className="aquaprev-key">
        <span><i className="k-cab" />Cabinet (front darker)</span>
        <span><i className="k-lt" />LT panel</span>
        {s.connection !== 'lt' && <span><i className="k-trf" />Transformer</span>}
        <span><i className="k-ems" />EMS panel</span>
        <span><i className="k-env" />Clearance envelope</span>
      </div>
      <p className="hint">
        Block {W.toFixed(1)} × {H.toFixed(1)} m including clearances · {b.panels.length} LT panel{b.panels.length > 1 ? 's' : ''}
        {b.trfs.length ? ` · ${b.trfs.map((t) => `${t.kva} kVA`).join(', ')}` : ''}
      </p>
    </div>
  );
}

/** Number field that refuses values below `min` (shows why) and commits only valid numbers. */
function GapField({ label, value, min, max, step, onCommit, unit = 'm' }: { label: string; value: number; min: number; max: number; step: number; onCommit: (v: number) => void; unit?: string }) {
  const [txt, setTxt] = useState(String(value));
  const [bad, setBad] = useState<string | null>(null);
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setTxt(String(value));
  }
  return (
    <label className="field">
      {label}
      <input
        type="number" min={min} max={max} step={step} value={txt}
        onChange={(e) => {
          setTxt(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value === '' || !Number.isFinite(v)) return setBad(null);
          if (v < min - 1e-9) return setBad(`Minimum ${min} ${unit}`);
          if (v > max + 1e-9) return setBad(`Maximum ${max} ${unit}`);
          setBad(null);
          onCommit(v);
        }}
        onBlur={() => (setTxt(String(value)), setBad(null))}
      />
      {bad && <em className="fielderr">{bad}</em>}
    </label>
  );
}

export default function AquaLayout() {
  const s = useProjectUI();
  const { fleet } = useSizing();
  const items = useSettledItems();
  const t = s.aquaTopo;
  const cl = clearOf(s.rules);
  const setT = (p: Partial<AquaTopology>) => s.set({ aquaTopo: { ...t, ...p } });
  const placed = items.filter((i) => i.generated && i.kind === 'battery').length;
  const n = placed || fleet?.units || 0;
  const gridN = Math.max(1, Math.round(t.rows)) * Math.max(1, Math.round(t.cols));
  const C = product(AQUA4_KEY);
  const per = (C.energy_mwh ?? 0) * usableFactor(s.basis, C);
  const panels = items.filter((i) => i.generated && i.kind === 'lt_panel');
  const trfs = items.filter((i) => i.generated && i.kind === 'transformer');
  const rowGapLabel = t.preset === 'rows2-facing' ? 'Aisle between the fronts, m' : 'Gap between rows, m';

  return (
    <div className="aqualayout">
      <span className="sublabel">Arrangement</span>
      <div className="topotiles">
        {PRESETS.map((p) => (
          <button key={p} className={`topotile${t.preset === p ? ' on' : ''}`} onClick={() => setT({ preset: p })}>
            <Glyph p={p} />
            <span>{PRESET_LABEL[p]}</span>
          </button>
        ))}
      </div>

      {t.preset === 'custom' && (
        <div className="row two">
          <GapField label="Rows" value={t.rows} min={1} max={12} step={1} unit="" onCommit={(v) => setT({ rows: Math.round(v) })} />
          <GapField label="Columns" value={t.cols} min={1} max={60} step={1} unit="" onCommit={(v) => setT({ cols: Math.round(v) })} />
        </div>
      )}
      <div className="row two">
        {t.preset !== 'row1' && <GapField label={rowGapLabel} value={t.rowGap} min={cl.front} max={20} step={0.1} onCommit={(v) => setT({ rowGap: v })} />}
        <GapField label="Gap between cabinets, m" value={t.colGap} min={cl.side} max={10} step={0.1} onCommit={(v) => setT({ colGap: v })} />
      </div>
      <GapField label="Cabinets per LT panel" value={t.perPanel} min={1} max={MAX_PER_PANEL} step={1} unit="" onCommit={(v) => setT({ perPanel: Math.round(v) })} />
      <p className="hint">
        Clearances from the Aqua 4 manual: {cl.front} m in front, {cl.back} m behind, {cl.side} m at the sides. Up to {MAX_PER_PANEL} cabinets per panel (one 2500 kVA transformer).
      </p>
      {t.preset === 'custom' && fleet && gridN !== fleet.units && (
        <div className="plotmax">
          <p className="hint warn">
            This grid holds {gridN} cabinets; the project is sized for {fleet.units}.{gridN < fleet.units ? ' Add rows or columns, or size to the grid.' : ''}
          </p>
          <button onClick={() => s.set({ requiredMwh: Math.round(gridN * per * 0.9999 * 1e4) / 1e4, powerMw: null })}>Size the project to {gridN} cabinets</button>
        </div>
      )}

      <Preview n={t.preset === 'custom' && !placed ? gridN : n} topo={t} />

      {panels.length > 0 && (
        <>
          <span className="sublabel">LT panels · {CONNECTION_LABEL[s.connection]}</span>
          <table className="ltsched">
            <thead>
              <tr>
                <th>Panel</th>
                <th>Inputs</th>
                <th>Output</th>
                <th>Output cable</th>
              </tr>
            </thead>
            <tbody>
              {panels.map((p) => (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>{p.ltIn} × {AQUA4.inBreakerA} A 4P</td>
                  <td>{p.ltOutA} A</td>
                  <td>{outputCable(p.ltOutA ?? 0).spec}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {trfs.length > 0 && (
            <table className="ltsched">
              <thead>
                <tr>
                  <th>Transformer</th>
                  <th>Rating</th>
                  <th>Serves</th>
                </tr>
              </thead>
              <tbody>
                {trfs.map((x) => (
                  <tr key={x.id}>
                    <td>{x.id}</td>
                    <td>{Math.round((x.mva ?? 0) * 1000)} kVA · 0.415/{s.connection} kV</td>
                    <td>{(x.serves ?? []).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="hint">
            Per cabinet: {AQUA4.acCable} to its LT panel, {AQUA4.earthCable} earth, {AQUA4.commsCable} to the master EMS panel; two {AQUA4.pedestalH * 1000} mm
            pedestals. Output breaker = inputs × {AQUA4.inBreakerA} A, next standard frame. Output cable rated for at least the output breaker (IEC 60364-5-52, 40 °C;
            indicative, confirm with the cable vendor). Panel sizes are indicative ({panelLen(t.perPanel).toFixed(1)} m for {t.perPanel} feeders).
          </p>
        </>
      )}
      {!panels.length && useProject.getState().boundaryClosed && <p className="hint">Generate the layout to see the LT panel schedule.</p>}
    </div>
  );
}
