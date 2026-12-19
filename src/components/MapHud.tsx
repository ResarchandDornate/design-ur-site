/**
 * Map overlays after RE STACK (18.12.26): the always-visible summary box (top right) and the
 * bottom toolbar (undo / redo, 2D / 3D, model style, climate).
 */
import { useEffect, useState } from 'react';
import { product } from '../data/catalog';
import { centroidLngLat } from '../engine/geo';
import { UNIT_MW } from '../engine/layout/transformers';
import { auxSiteData } from '../services/siteInfo';
import type { SiteInfo } from '../services/siteInfo';
import { useCables, useSettledItems, useSite } from '../store/derived';
import { useProject, useProjectUI } from '../store/project';

const nf = (x: number, d = 0) => x.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

export function KpiBox() {
  const items = useSettledItems();
  const site = useSite();
  const { runs } = useCables();
  const bats = items.filter((i) => i.kind === 'battery');
  const pcs = items.filter((i) => i.kind === 'pcs').length;
  const trf = items.filter((i) => i.kind === 'transformer').length;
  const energy = bats.reduce((a, i) => a + (i.product ? product(i.product).energy_mwh ?? 0 : 0), 0);
  const ultima = bats.some((i) => i.product && product(i.product).kind === 'container20');
  const power = ultima ? pcs * UNIT_MW : bats.reduce((a, i) => a + (i.product ? (product(i.product).power_kw ?? 0) / 1000 : 0), 0);
  const covered = items.filter((i) => i.generated && !['road', 'zone'].includes(i.kind)).reduce((a, i) => a + i.l * i.w, 0);
  const cable = runs.reduce((a, r) => a + r.totalM, 0);
  const rows: [string, string][] = [
    ['Power, MW', bats.length ? nf(power, 2) : '–'],
    ['Energy, MWh', bats.length ? nf(energy, 2) : '–'],
    ['Site coverage, %', site.closed && bats.length ? nf((covered / site.areaM2) * 100, 1) : '–'],
    ['Batteries', nf(bats.length)],
    [ultima ? 'PCS' : 'LT panels', nf(pcs || items.filter((i) => i.kind === 'lt_panel').length)],
    ['Transformers', nf(trf)],
    ['Cable, m', bats.length ? nf(cable) : '–'],
    ['Fence, m', site.closed ? nf(site.perimeterM) : '–'],
  ];
  return (
    <dl className="kpibox" aria-label="Site summary">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MapToolbar() {
  const s = useProjectUI();
  const canUndo = useProject((x) => x.past.length > 0);
  const canRedo = useProject((x) => x.future.length > 0);
  const [climate, setClimate] = useState(false);
  return (
    <>
      {climate && <ClimatePop onClose={() => setClimate(false)} />}
      <div className="maptools" role="toolbar" aria-label="Map tools">
        <div className="mt-group">
          <button onClick={s.undo} disabled={!canUndo} title="Undo (⌘Z / Ctrl+Z)">
            ↶ Undo
          </button>
          <button onClick={s.redo} disabled={!canRedo} title="Redo (⇧⌘Z / Ctrl+Y)">
            ↷ Redo
          </button>
        </div>
        <div className="mt-group seg2">
          <button className={!s.view3d ? 'on' : ''} onClick={() => s.set({ view3d: false })}>
            2D
          </button>
          <button className={s.view3d ? 'on' : ''} onClick={() => s.set({ view3d: true, spinSeq: s.spinSeq + 1 })}>
            3D
          </button>
        </div>
        <div className="mt-group seg2">
          <button className={s.modelStyle === 'detailed' && !s.modelFail ? 'on' : ''} disabled={!!s.modelFail} onClick={() => s.set({ modelStyle: 'detailed' })}>
            Detailed
          </button>
          <button className={s.modelStyle === 'simple' || s.modelFail ? 'on' : ''} onClick={() => s.set({ modelStyle: 'simple' })}>
            Simple
          </button>
        </div>
        <div className="mt-group">
          <button className={s.noise.on ? 'on' : ''} onClick={() => s.set({ noise: { ...s.noise, on: !s.noise.on } })} title="Noise contours around the yard at peak operation or idle">
            ◉ Noise
          </button>
          <button className={climate ? 'on' : ''} onClick={() => setClimate(!climate)} title="Monthly temperature and rainfall at the site">
            ☁ Climate
          </button>
        </div>
      </div>
    </>
  );
}

const MONTH1 = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Monthly climate at the site centre (or the map centre before a plot is drawn). */
function ClimatePop({ onClose }: { onClose: () => void }) {
  const boundary = useProject((x) => x.boundary);
  const closed = useProject((x) => x.boundaryClosed);
  const view = useProject((x) => x.view.center);
  const at = closed && boundary.length >= 3 ? centroidLngLat(boundary) : view;
  const key = `${at[1].toFixed(2)},${at[0].toFixed(2)}`;
  const [tab, setTab] = useState<'temp' | 'rain'>('temp');
  const [c, setC] = useState<SiteInfo['climate'] | 'loading' | 'failed'>('loading');
  useEffect(() => {
    let live = true;
    setC('loading');
    auxSiteData(at[1], at[0]).then(
      (d) => live && setC(d.climate ?? 'failed'),
      () => live && setC('failed'),
    );
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  let body;
  if (c === 'loading') body = <p className="hint">Fetching ten years of weather for this location…</p>;
  else if (c === 'failed' || !c) body = <p className="hint warn">Climate data is not available right now. Try again in a minute.</p>;
  else {
    const vals = tab === 'temp' ? c.monthly.mean : c.monthly.rainMm ?? [];
    const ok = vals.length === 12 && vals.every(Number.isFinite);
    const hi = ok ? vals.indexOf(Math.max(...vals)) : -1;
    const lo = ok ? vals.indexOf(Math.min(...vals)) : -1;
    const unit = tab === 'temp' ? ' °C' : ' mm';
    const fmt = (v: number) => (tab === 'temp' ? v.toFixed(1) : Math.round(v).toString());
    const top = ok ? Math.max(...vals) : 1;
    const bottom = tab === 'temp' ? Math.min(0, ...vals) : 0;
    body = ok ? (
      <>
        <div className="cl-stats">
          <div>
            <span>{tab === 'temp' ? 'Mean' : 'Annual'}</span>
            <b>{tab === 'temp' ? `${c.meanC.toFixed(1)} °C` : `${Math.round(c.annualRainMm)} mm`}</b>
          </div>
          <div>
            <span>{tab === 'temp' ? 'Warmest' : 'Wettest'}</span>
            <b>
              {MONTH3[hi]} · {fmt(vals[hi]!)}
              {unit}
            </b>
          </div>
          <div>
            <span>{tab === 'temp' ? 'Coolest' : 'Driest'}</span>
            <b>
              {MONTH3[lo]} · {fmt(vals[lo]!)}
              {unit}
            </b>
          </div>
        </div>
        <svg className="cl-bars" viewBox="0 0 360 150" role="img" aria-label={tab === 'temp' ? 'Monthly mean temperature' : 'Monthly rainfall'}>
          {vals.map((v, i) => {
            const h = ((v - bottom) / (top - bottom || 1)) * 100;
            const x = 4 + i * 29.6;
            return (
              <g key={i}>
                <rect x={x} y={122 - h} width={23} height={Math.max(1, h)} rx={2} className={i === hi ? 'hi' : ''} />
                <text x={x + 11.5} y={116 - h} textAnchor="middle" className="v">
                  {fmt(v)}
                </text>
                <text x={x + 11.5} y={140} textAnchor="middle">
                  {MONTH1[i]}
                </text>
              </g>
            );
          })}
        </svg>
        <p className="hint">
          {tab === 'temp' ? 'Mean daily temperature' : 'Average rainfall'} by month, {c.fromYear}–{c.toYear}, at the {closed ? 'site centre' : 'map centre'}. For comparing sites, not for drainage design. Hottest month average high {c.hottestMonthMaxC.toFixed(1)} °C; coldest month average low {c.coldestMonthMinC.toFixed(1)} °C.
        </p>
      </>
    ) : (
      <p className="hint warn">Rainfall is not available for this location.</p>
    );
  }
  return (
    <div className="climatepop" role="dialog" aria-label="Climate">
      <div className="cl-head">
        <b>Climate</b>
        <span>{at[1].toFixed(3)}°, {at[0].toFixed(3)}°</span>
        <button className="link" onClick={onClose} aria-label="Close climate">
          ✕
        </button>
      </div>
      <div className="seg small">
        <button className={tab === 'temp' ? 'on' : ''} onClick={() => setTab('temp')}>
          Temperature
        </button>
        <button className={tab === 'rain' ? 'on' : ''} onClick={() => setTab('rain')}>
          Rainfall
        </button>
      </div>
      {body}
    </div>
  );
}
