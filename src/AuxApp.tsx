/**
 * Pop-out Auxiliary analysis (Aditya, 31.10.26): month-wise average auxiliary consumption, the
 * yearly total, one container against the whole system, where the energy goes, and site notes.
 * The run-up animation plays on the user's own layout in the designer (App.tsx, YardLayer.heat);
 * this tab opens straight onto the results. Live-linked to the designer tab like the other pop-outs.
 */
import { useEffect, useMemo, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import { PUBLIC } from './services/mode';
import Gate from './components/Gate';
import { product } from './data/catalog';
import { centroidLngLat } from './engine/geo';
import { DUTY, MONTH_DAYS, auxNotes, auxYear, rateOf, thermal, type AuxYear } from './engine/auxConsumption';
import { auxSiteData, type SiteInfo } from './services/siteInfo';
import { useProject } from './store/project';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const nf = (n: number, d = 0) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

const openerUnlocked = () => {
  try {
    return !!(window.opener as { __unityessUnlocked?: boolean } | null)?.__unityessUnlocked;
  } catch {
    return false;
  }
};

type Climate = NonNullable<SiteInfo['climate']>;

export default function AuxApp() {
  const [unlocked, setUnlocked] = useState(() => PUBLIC || openerUnlocked());
  const items = useProject((x) => x.items);
  const boundary = useProject((x) => x.boundary);
  const coupling = useProject((x) => x.coupling);
  const site = useProject((x) => x.projectName) || 'this site';
  const [cl, setCl] = useState<Climate | null | 'loading'>('loading');
  const [elev, setElev] = useState<number | null>(null);
  const [scope, setScope] = useState<'system' | 'block'>('system');

  useEffect(() => {
    document.title = 'Auxiliary analysis · UnitySYST';
  }, []);

  // the site's climate, fetched again only when the plot moves
  const centreKey = boundary.length >= 3 ? centroidLngLat(boundary).map((v) => v.toFixed(3)).join(',') : '';
  useEffect(() => {
    if (!centreKey) return setCl(null);
    const [lon, lat] = centreKey.split(',').map(Number) as [number, number];
    let live = true;
    setCl('loading');
    auxSiteData(lat, lon).then((d) => {
      if (!live) return;
      setCl(d.climate);
      setElev(d.elevationM);
    });
    return () => {
      live = false;
    };
  }, [centreKey]);


  const bats = items.filter((i) => i.kind === 'battery');
  const p = bats[0]?.product ? product(bats[0].product) : null;
  const isUltima = p?.kind === 'container20';
  const rate = rateOf(coupling);
  const climateOk = cl && cl !== 'loading' ? cl : null;
  const a = useMemo(() => (climateOk && isUltima ? auxYear(rate, climateOk.monthly.mean, bats.length) : null), [climateOk, isUltima, rate, bats.length]);

  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;

  return (
    <div className="auxapp">
      <header className="aux-top">
        <img src={logo} alt="UnityESS" />
        <div>
          <h1>Auxiliary consumption analysis</h1>
          <p>
            {site} · {bats.length} × {p?.label.replace('UnityESS ', '') ?? 'battery'} · {rate}, 1 cycle a day
          </p>
        </div>
      </header>
      {!bats.length ? (
        <p className="aux-empty">Generate a layout in the designer tab first; this tab updates by itself.</p>
      ) : !isUltima ? (
        <p className="aux-empty">The auxiliary data is for the UnityESS Ultima 20-ft container. Switch the battery to Ultima in the designer to run the analysis.</p>
      ) : cl === 'loading' ? (
        <p className="aux-empty">Reading 10 years of temperature data for the site…</p>
      ) : !climateOk || !a ? (
        <p className="aux-empty">The climate service could not be reached, so the analysis cannot run. Check the connection and reload this tab.</p>
      ) : (
        <Results a={a} cl={climateOk} elev={elev} scope={scope} setScope={setScope} unitKwh={(p?.energy_mwh ?? 0) * 1000} />
      )}
    </div>
  );
}

function Results({ a, cl, elev, scope, setScope, unitKwh }: { a: AuxYear; cl: Climate; elev: number | null; scope: 'system' | 'block'; setScope: (s: 'system' | 'block') => void; unitKwh: number }) {
  const n = scope === 'system' ? a.blocks : 1;
  const d = DUTY[a.rate];
  const perDay = a.months.map((m) => (m.kwhDay * n) / 1000); // MWh a day
  const hot = a.months.reduce((x, m) => (m.kwhDay > x.kwhDay ? m : x));
  const cool = a.months.reduce((x, m) => (m.kwhDay < x.kwhDay ? m : x));
  const notes = auxNotes(a, elev, cl.monthly.max, cl.monthly.min);
  const parts: [string, number][] = a.components
    ? (Object.entries(a.components).sort((x, z) => z[1] - x[1]) as [string, number][])
    : [
        ['Charging', a.months.reduce((t, m) => t + m.kwCharge * d.charge * MONTH_DAYS[m.month]!, 0)],
        ['Discharging', a.months.reduce((t, m) => t + m.kwDischarge * d.discharge * MONTH_DAYS[m.month]!, 0)],
        ['Standby', a.idleKwhYear],
      ];
  const shades = ['#5b8fd6', '#f2b38f', '#b9c4c6', '#e9cf7a', '#9cc8a9', '#d8d8d4'];
  const partTotal = parts.reduce((t, [, v]) => t + v, 0);
  const unit = scope === 'system' ? 'MWh' : 'kWh';
  const scale = scope === 'system' ? 1 : 1000; // show a single container in kWh
  return (
    <div className="aux-res">
      <div className="seg aux-scope">
        <button className={scope === 'system' ? 'on' : ''} onClick={() => setScope('system')}>
          Whole system ({a.blocks} containers)
        </button>
        <button className={scope === 'block' ? 'on' : ''} onClick={() => setScope('block')}>
          Single container
        </button>
      </div>
      <div className="aux-tiles">
        <div>
          <b>{nf((a.blockKwhYear * n) / 1000, scope === 'system' ? 0 : 1)} MWh</b>
          <span>auxiliary energy in a year</span>
        </div>
        <div>
          <b>
            {nf(((a.blockKwhYear / 365) * n) / (scope === 'system' ? 1000 : 1), scope === 'system' ? 1 : 0)} {unit}
          </b>
          <span>on an average day</span>
        </div>
        <div>
          <b>{nf((a.blockKwhYear / (unitKwh * 365)) * 100, 1)}%</b>
          <span>of the energy stored in a year</span>
        </div>
        <div>
          <b>
            +{nf((hot.kwhDay / cool.kwhDay - 1) * 100, 0)}%
          </b>
          <span>
            a day in {MONTHS[hot.month]} against {MONTHS[cool.month]}
          </span>
        </div>
      </div>

      <h2>Average auxiliary consumption per day, month by month</h2>
      <Chart vals={perDay.map((v) => v * scale)} temps={a.months.map((m) => m.tempC)} unit={`${unit} / day`} />
      <p className="hint">Bars shaded from dark blue (coolest) to red (hottest) by the month's mean temperature; the line is the temperature. Hotter months draw more, mostly for the liquid cooling.</p>

      <h2>Month by month</h2>
      <div className="aux-tablewrap">
        <table className="aux-table">
          <thead>
            <tr>
              <th>Month</th>
              <th>Ambient</th>
              <th>{a.rate === '0.5C' ? 'Operating kW' : 'Charge / discharge kW'}</th>
              <th>{a.rate === '0.5C' ? 'Idle kW' : 'Standby kW'}</th>
              <th>Container kWh / day</th>
              <th>Container MWh / month</th>
              <th>System MWh / month</th>
            </tr>
          </thead>
          <tbody>
            {a.months.map((m) => (
              <tr key={m.month}>
                <td>
                  <i className="dot" style={{ background: thermal(m.tempC) }} />
                  {MONTHS[m.month]}
                </td>
                <td>{m.tempC.toFixed(1)} °C</td>
                <td>{a.rate === '0.5C' ? nf(m.kwCharge, 1) : `${nf(m.kwCharge, 1)} / ${nf(m.kwDischarge, 1)}`}</td>
                <td>{nf(m.kwIdle, 2)}</td>
                <td>{nf(m.kwhDay, 0)}</td>
                <td>{nf(m.kwhMonth / 1000, 2)}</td>
                <td>{nf((m.kwhMonth * a.blocks) / 1000, 1)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Year</td>
              <td>{cl.meanC.toFixed(1)} °C</td>
              <td />
              <td />
              <td>{nf(a.blockKwhYear / 365, 0)}</td>
              <td>{nf(a.blockKwhYear / 1000, 1)}</td>
              <td>{nf(a.systemKwhYear / 1000, 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <h2>Where the auxiliary energy goes{a.components ? '' : ' (by operating state)'}</h2>
      <div className="aux-stack">
        {parts.map(([k, v], i) => (
          <i key={k} style={{ width: `${(v / partTotal) * 100}%`, background: shades[i % shades.length] }} title={`${k}: ${nf((v / partTotal) * 100, 1)}%`} />
        ))}
      </div>
      <ul className="aux-legend">
        {parts.map(([k, v], i) => (
          <li key={k}>
            <i style={{ background: shades[i % shades.length] }} />
            <b>{k}</b>
            <span>
              {nf((v * n) / (scope === 'system' ? 1000 : 1), scope === 'system' ? 1 : 0)} {scope === 'system' ? 'MWh' : 'kWh'} a year · {nf((v / partTotal) * 100, v / partTotal < 0.01 ? 2 : 1)}%
            </span>
          </li>
        ))}
      </ul>
      <p className="hint">
        The {d.charge + d.discharge} h of charging and discharging take {nf((a.operatingKwhYear / a.blockKwhYear) * 100, 0)}% of the year's auxiliary energy; the other {d.idle} h take {nf((a.idleKwhYear / a.blockKwhYear) * 100, 0)}%.
      </p>

      <h2>Site notes</h2>
      <ul className="aux-notes">
        {notes.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>

    </div>
  );
}

function Chart({ vals, temps, unit }: { vals: number[]; temps: number[]; unit: string }) {
  const W = 760;
  const H = 280;
  const l = 56;
  const r = 44;
  const t = 18;
  const b = 30;
  const cw = W - l - r;
  const ch = H - t - b;
  const top = Math.max(...vals) * 1.15 || 1;
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((v) => top / v <= 6) ?? 10000;
  const yMax = Math.ceil(top / step) * step;
  const y = (v: number) => t + ch - (v / yMax) * ch;
  const tMin = Math.floor(Math.min(0, ...temps) / 10) * 10;
  const tMax = Math.max(50, Math.ceil(Math.max(...temps) / 10) * 10);
  const ty = (v: number) => t + ch - ((v - tMin) / (tMax - tMin)) * ch;
  const bw = cw / 12;
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
  const dp = step < 1 ? 2 : step < 10 ? 1 : 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="aux-chart">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={l} x2={l + cw} y1={y(v)} y2={y(v)} className="grid" />
          <text x={l - 6} y={y(v) + 4} textAnchor="end">
            {nf(v, dp)}
          </text>
        </g>
      ))}
      {Array.from({ length: (tMax - tMin) / 10 + 1 }, (_, i) => tMin + i * 10).map((v) => (
        <text key={v} x={l + cw + 6} y={ty(v) + 4} className="muted">
          {v}°
        </text>
      ))}
      <text x={2} y={10} className="muted">
        {unit}
      </text>
      <text x={l + cw + 6} y={10} className="muted">
        °C
      </text>
      {vals.map((v, i) => (
        <g key={i} className="bar" style={{ animationDelay: `${i * 60}ms` }}>
          <rect x={l + i * bw + bw * 0.16} y={y(v)} width={bw * 0.68} height={y(0) - y(v)} rx="3" fill={thermal(temps[i]!)} opacity="0.82">
            <title>
              {MONTHS[i]}: {nf(v, dp + 1)} {unit} at {temps[i]!.toFixed(1)} °C
            </title>
          </rect>
          <text x={l + i * bw + bw / 2} y={y(v) - 5} textAnchor="middle" className="val">
            {nf(v, dp + 1)}
          </text>
          <text x={l + i * bw + bw / 2} y={H - 10} textAnchor="middle">
            {MONTHS[i]}
          </text>
        </g>
      ))}
      <polyline points={temps.map((v, i) => `${l + i * bw + bw / 2},${ty(v)}`).join(' ')} fill="none" className="tline" />
      {temps.map((v, i) => (
        <circle key={i} cx={l + i * bw + bw / 2} cy={ty(v)} r="3.2" className="tdot" />
      ))}
    </svg>
  );
}
