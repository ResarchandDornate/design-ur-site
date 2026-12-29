/**
 * Pop-out Grid behaviour tab (Aditya, 11.11.26): how the plant's Unity-approved PCS ride through
 * voltage events, answer frequency changes and what P–Q range they cover, plus a first grid
 * screening at the point of connection (short-circuit ratio, fault level at each transformer's LV
 * bus, reactive range). The run-up animation plays on the designer's map (App.tsx, YardLayer.grid).
 * Live-linked to the designer tab like the other pop-outs. Never name the PCS maker here.
 */
import { useEffect, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import { PUBLIC } from './services/mode';
import Gate from './components/Gate';
import { FREQ, P0_CHOICES, PCS, RIDE_THROUGH, droopPower, plantOf, frtResponse, gridScreen, rideThroughSeconds, sMax, type GridScreen } from './engine/gridBehaviour';
import { useProject } from './store/project';

const nf = (n: number, d = 0) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const secs = (t: number) => `${nf(t, Number.isInteger(t) ? 0 : 2)} s`;
const sec = (t: number) => (t === Infinity ? 'continuously' : `for ${secs(t)}`);

const openerUnlocked = () => {
  try {
    return !!(window.opener as { __unityessUnlocked?: boolean } | null)?.__unityessUnlocked;
  } catch {
    return false;
  }
};

export default function GridApp() {
  const [unlocked, setUnlocked] = useState(() => PUBLIC || openerUnlocked());
  const items = useProject((x) => x.items);
  const grid = useProject((x) => x.grid);
  const set = useProject((x) => x.set);
  const site = useProject((x) => x.projectName) || 'this site';
  const [p0, setP0] = useState(0.5);
  const [u, setU] = useState(0.5);
  const [f, setF] = useState(49.4);

  useEffect(() => {
    document.title = 'Grid behaviour · UnitySYST';
  }, []);

  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;
  const { pcsCount, trfs } = plantOf(items);
  const screen = pcsCount ? gridScreen(grid, pcsCount, trfs) : null;
  const setGrid = (p: Partial<typeof grid>) => set({ grid: { ...grid, ...p } });

  return (
    <div className="auxapp gridapp">
      <header className="aux-top">
        <img src={logo} alt="UnityESS" />
        <div>
          <h1>Grid behaviour</h1>
          <p>
            {site} · {pcsCount} × Unity-approved PCS · {nf(pcsCount * PCS.mva, 1)} MW
          </p>
        </div>
      </header>
      {!screen ? (
        <p className="aux-empty">Generate an Ultima layout with central PCS in the designer tab first; this tab updates by itself.</p>
      ) : (
        <div className="aux-res">
          <section className="gb-config">
            <h3 className="gb-h3">Grid at the point of connection</h3>
            <p className="hint">Set these for each site from the utility's data; everything below and the Level 3 report update with them. The fault level starts at 500 MVA until you enter the site's figure.</p>
            <div className="gb-inputs">
              <label>
                Grid fault level at the connection (MVA)
                <input type="number" min={10} step={10} value={grid.faultMva} onChange={(e) => setGrid({ faultMva: Math.max(1, Number(e.target.value) || 0) })} />
              </label>
              <label>
                X/R ratio
                <input type="number" min={1} max={40} step={1} value={grid.xr} onChange={(e) => setGrid({ xr: Math.max(1, Number(e.target.value) || 1) })} />
              </label>
              <label>
                Connection voltage (kV)
                <select value={grid.poiKv} onChange={(e) => setGrid({ poiKv: Number(e.target.value) })}>
                  {[11, 22, 33, 66, 110, 132, 220].map((v) => (
                    <option key={v} value={v}>
                        {v} kV
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Transformer impedance, HV to each LV winding (%)
                <input
                  type="number" min={2} max={15} step={0.05}
                  placeholder="8 (typical, per winding)"
                  value={grid.zPct ?? ''}
                  onChange={(e) => setGrid({ zPct: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </label>
            </div>
          </section>
          <div className="aux-tiles">
            <div>
              <b>{nf(screen.plantMw, 1)} MW</b>
              <span>{pcsCount} PCS · up to {nf(pcsCount * PCS.maxMva, 1)} MVA below 45 °C</span>
            </div>
            <div>
              <b>{nf(screen.scr, 1)}</b>
              <span>short-circuit ratio · {screen.strength} grid</span>
            </div>
            <div>
              <b>{nf(screen.poiMvaTotal)} MVA</b>
              <span>
                fault level at the connection · {nf(screen.poiKa, 1)} kA at {grid.poiKv} kV
              </span>
            </div>
            <div>
              <b>±{nf(screen.qExport, 1)} MVAr</b>
              <span>reactive power at the connection, at full output</span>
            </div>
          </div>

          <h2>1 · Voltage ride-through</h2>
          <p className="gb-lead">
            The Unity-approved PCS stays connected through voltage dips and swells and supports the grid while they last: it injects reactive current in proportion to the dip, holds part of its active current, and returns to its set point when the voltage recovers. Its behaviour has been verified by field
            tests at 15, 50 and 85% dips and 110, 120 and 130% swells, charging and discharging.
          </p>
          <Controls p0={p0} setP0={setP0} />
          <label className="gb-slider">
            <span>
              Voltage during the event <b>{nf(u * 100)}%</b>
            </span>
            <input type="range" min={0.15} max={1.3} step={0.01} value={u} onChange={(e) => setU(Number(e.target.value))} />
          </label>
          <FrtReadout p0={p0} u={u} n={pcsCount} />
          <div className="gb-two">
            <RideChart u={u} />
            <ResponseChart p0={p0} u={u} />
          </div>

          <h2>2 · Frequency response</h2>
          <p className="gb-lead">
            Above {FREQ.overStart} Hz the plant reduces its output (or charges harder) on a {FREQ.overDroop * 100}% droop; below {FREQ.underStart} Hz it raises its output (or charges less) on a {FREQ.underDroop * 100}% droop. It runs at full power from{' '}
            {PCS.fCont[0]} to {PCS.fCont[1]} Hz and disconnects only beyond {FREQ.tripLow} Hz or {FREQ.tripHigh} Hz after {FREQ.tripS * 1000} ms.
          </p>
          <Controls p0={p0} setP0={setP0} />
          <label className="gb-slider">
            <span>
              Grid frequency <b>{nf(f, 2)} Hz</b>
            </span>
            <input type="range" min={47} max={53} step={0.01} value={f} onChange={(e) => setF(Number(e.target.value))} />
          </label>
          <p className="gb-read">
            At {nf(f, 2)} Hz the plant moves from <b>{nf(p0 * screen.plantMw, 1)} MW</b> to <b>{nf(droopPower(f, p0) * screen.plantMw, 1)} MW</b>
            {f > FREQ.tripHigh || f < FREQ.tripLow ? ' and disconnects after 150 ms, outside the operating range.' : '.'} Positive is discharging, negative is charging.
          </p>
          <DroopChart p0={p0} f={f} mw={screen.plantMw} />

          <h2>3 · P–Q capability</h2>
          <p className="gb-lead">
            Each PCS can deliver or absorb reactive power anywhere inside its circle, at any power factor from −1 to +1: up to {nf(PCS.maxMva, 2)} MVA below 45 °C and {nf(PCS.mva, 2)} MVA at 50 °C. Below nominal voltage the circle shrinks with the voltage, as the current limit
            holds. Shown for the whole plant at the PCS terminals.
          </p>
          <PqChart n={pcsCount} />

          <h2>4 · Grid screening at the point of connection</h2>
          <p className="gb-lead">
            A first check of how strong the grid is at the connection and the fault level each LV switchboard must withstand, from the grid settings at the top of this page. Each PCS has its own LV winding on a multi-winding step-up transformer (at most four windings and 17.6 MVA); the impedance defaults to 8% on the winding base.
          </p>
          <Screening s={screen} kv={grid.poiKv} />
        </div>
      )}
    </div>
  );
}

function Controls({ p0, setP0 }: { p0: number; setP0: (v: number) => void }) {
  return (
    <div className="seg gb-seg" role="group" aria-label="Power before the event">
      {P0_CHOICES.map(([k, v]) => (
        <button key={k} className={p0 === v ? 'on' : ''} onClick={() => setP0(v)}>
          {k}
        </button>
      ))}
    </div>
  );
}

function FrtReadout({ p0, u, n }: { p0: number; u: number; n: number }) {
  const r = frtResponse(p0, u);
  const mva = n * PCS.mva;
  const t = rideThroughSeconds(u);
  return (
    <div className="aux-tiles gb-readout">
      <div>
        <b>{t === Infinity ? 'Continuous' : secs(t)}</b>
        <span>{r.mode === 'normal' ? 'within the normal range' : `stays connected ${sec(t)}`}</span>
      </div>
      <div>
        <b>{nf(r.p * mva, 1)} MW</b>
        <span>active power during the event ({nf(p0 * mva, 1)} MW before)</span>
      </div>
      <div>
        <b>
          {r.q >= 0 ? '+' : '−'}
          {nf(Math.abs(r.q * mva), 1)} MVAr
        </b>
        <span>{r.mode === 'low' ? 'reactive power supplied to lift the voltage' : r.mode === 'high' ? 'reactive power absorbed to pull the voltage down' : 'no reactive support needed'}</span>
      </div>
      <div>
        <b>{nf(r.iq, 2)} pu</b>
        <span>reactive current · active {nf(r.ip, 2)} pu</span>
      </div>
    </div>
  );
}

/* ---------- charts (SVG, shared look with the auxiliary tab) */

const CW = 460;
const CH = 280;
const PAD = { l: 48, r: 14, t: 16, b: 34 };

function RideChart({ u }: { u: number }) {
  const tx = (t: number) => PAD.l + ((Math.log10(t) + 2) / 3.3) * (CW - PAD.l - PAD.r); // 0.01 → 20 s
  const vy = (v: number) => PAD.t + ((1.4 - v) / 1.4) * (CH - PAD.t - PAD.b);
  const T = [0.01, 0.5, 1, 1.65, 3, 10, 20];
  const lo = (t: number) => (t <= 1.65 ? 0.15 : t <= 3 ? 0.5 : t <= 10 ? 0.85 : 0.9);
  const hi = (t: number) => (t <= 0.5 ? 1.3 : t <= 1 ? 1.25 : t <= 10 ? 1.2 : 1.1);
  const step = (fn: (t: number) => number) => {
    const pts: string[] = [];
    for (let k = 0; k < T.length - 1; k++) {
      const v = fn((T[k]! + T[k + 1]!) / 2);
      pts.push(`${tx(T[k]!)},${vy(v)}`, `${tx(T[k + 1]!)},${vy(v)}`);
    }
    return pts;
  };
  const upper = step(hi);
  const lower = step(lo);
  const area = [...upper, ...lower.slice().reverse()].join(' ');
  const t = rideThroughSeconds(u);
  return (
    <figure className="gb-chart">
      <figcaption>Stays connected inside the band</figcaption>
      <svg viewBox={`0 0 ${CW} ${CH}`} className="aux-chart">
        {[0, 0.15, 0.5, 0.85, 1, 1.1, 1.2, 1.3].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={CW - PAD.r} y1={vy(v)} y2={vy(v)} className="grid" />
            <text x={PAD.l - 6} y={vy(v) + 4} textAnchor="end">
              {nf(v * 100)}%
            </text>
          </g>
        ))}
        {[0.01, 0.1, 0.5, 1, 3, 10].map((x) => (
          <text key={x} x={tx(x)} y={CH - 16} textAnchor="middle">
            {x}
          </text>
        ))}
        <text x={(CW + PAD.l) / 2} y={CH - 2} textAnchor="middle" className="muted">
          seconds after the event starts
        </text>
        <polygon points={area} className="gb-band" />
        <polyline points={upper.join(' ')} className="gb-edge" />
        <polyline points={lower.join(' ')} className="gb-edge" />
        <line x1={PAD.l} x2={tx(Math.min(20, t))} y1={vy(u)} y2={vy(u)} className="gb-marker" />
        {t !== Infinity && <circle cx={tx(t)} cy={vy(u)} r="4" className="gb-dot" />}
        {RIDE_THROUGH.testProfile.map((p) => (
          <circle key={p.v} cx={tx(p.t)} cy={vy(p.v)} r="3.2" className="gb-test">
            <title>
              Field-tested: {nf(p.v * 100)}% for {p.t} s
            </title>
          </circle>
        ))}
      </svg>
      <p className="hint">Band: voltage the plant rides through and for how long. Dots: field-tested dips. Line: the event chosen above.</p>
    </figure>
  );
}

function ResponseChart({ p0, u }: { p0: number; u: number }) {
  const ux = (v: number) => PAD.l + ((v - 0.1) / 1.25) * (CW - PAD.l - PAD.r);
  const iy = (i: number) => PAD.t + ((1.3 - i) / 2.6) * (CH - PAD.t - PAD.b);
  const vs = Array.from({ length: 126 }, (_, k) => 0.1 + k * 0.01);
  const line = (fn: (v: number) => number) => vs.map((v) => `${ux(v)},${iy(fn(v))}`).join(' ');
  const r = frtResponse(p0, u);
  return (
    <figure className="gb-chart">
      <figcaption>Current during the event, per PCS</figcaption>
      <svg viewBox={`0 0 ${CW} ${CH}`} className="aux-chart">
        {[-1.2, -0.6, 0, 0.6, 1.2].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={CW - PAD.r} y1={iy(v)} y2={iy(v)} className={v === 0 ? 'gb-zero' : 'grid'} />
            <text x={PAD.l - 6} y={iy(v) + 4} textAnchor="end">
              {nf(v, 1)}
            </text>
          </g>
        ))}
        {[0.2, 0.4, 0.6, 0.8, 1, 1.2].map((v) => (
          <text key={v} x={ux(v)} y={CH - 16} textAnchor="middle">
            {nf(v * 100)}%
          </text>
        ))}
        <text x={(CW + PAD.l) / 2} y={CH - 2} textAnchor="middle" className="muted">
          voltage during the event
        </text>
        <rect x={ux(PCS.lvrtIn)} y={PAD.t} width={ux(PCS.hvrtIn) - ux(PCS.lvrtIn)} height={CH - PAD.t - PAD.b} className="gb-normal" />
        <polyline points={line((v) => frtResponse(p0, v).iq)} className="gb-iq" />
        <polyline points={line((v) => frtResponse(p0, v).ip)} className="gb-ip" />
        <line x1={ux(u)} x2={ux(u)} y1={PAD.t} y2={CH - PAD.b} className="gb-marker" />
        <circle cx={ux(u)} cy={iy(r.iq)} r="4" className="gb-dot iq" />
        <circle cx={ux(u)} cy={iy(r.ip)} r="4" className="gb-dot ip" />
      </svg>
      <p className="hint">
        <i className="gb-key iq" /> reactive current (+ supplies) <i className="gb-key ip" /> active current (+ discharges), pu of rated. Shaded: normal range, no action.
      </p>
    </figure>
  );
}

function DroopChart({ p0, f, mw }: { p0: number; f: number; mw: number }) {
  const W = 940;
  const fx = (v: number) => PAD.l + ((v - 47) / 6) * (W - PAD.l - PAD.r);
  const py = (p: number) => PAD.t + ((1.15 - p) / 2.3) * (CH - PAD.t - PAD.b);
  const fs = Array.from({ length: 601 }, (_, k) => 47 + k * 0.01).filter((v) => v >= FREQ.tripLow && v <= FREQ.tripHigh);
  return (
    <figure className="gb-chart wide">
      <svg viewBox={`0 0 ${W} ${CH}`} className="aux-chart">
        <rect x={fx(FREQ.underStart)} y={PAD.t} width={fx(FREQ.overStart) - fx(FREQ.underStart)} height={CH - PAD.t - PAD.b} className="gb-normal" />
        <rect x={PAD.l} y={PAD.t} width={fx(FREQ.tripLow) - PAD.l} height={CH - PAD.t - PAD.b} className="gb-trip" />
        <rect x={fx(FREQ.tripHigh)} y={PAD.t} width={W - PAD.r - fx(FREQ.tripHigh)} height={CH - PAD.t - PAD.b} className="gb-trip" />
        {[-1, -0.5, 0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={py(v)} y2={py(v)} className={v === 0 ? 'gb-zero' : 'grid'} />
            <text x={PAD.l - 6} y={py(v) + 4} textAnchor="end">
              {nf(v * mw, 0)}
            </text>
          </g>
        ))}
        {[47, 47.5, 48, 49, 50, 51, 52, 53].map((v) => (
          <text key={v} x={fx(v)} y={CH - 16} textAnchor="middle">
            {v}
          </text>
        ))}
        <text x={2} y={10} className="muted">
          MW
        </text>
        <text x={(W + PAD.l) / 2} y={CH - 2} textAnchor="middle" className="muted">
          grid frequency, Hz
        </text>
        {P0_CHOICES.map(([k, v]) => (
          <polyline key={k} points={fs.map((x) => `${fx(x)},${py(droopPower(x, v))}`).join(' ')} className={v === p0 ? 'gb-droop on' : 'gb-droop'} />
        ))}
        <line x1={fx(f)} x2={fx(f)} y1={PAD.t} y2={CH - PAD.b} className="gb-marker" />
        {f >= FREQ.tripLow && f <= FREQ.tripHigh && <circle cx={fx(f)} cy={py(droopPower(f, p0))} r="4.5" className="gb-dot" />}
      </svg>
      <p className="hint">One line per starting point; the chosen one is dark. Shaded centre: no response. Red edges: the plant disconnects after 150 ms.</p>
    </figure>
  );
}

function PqChart({ n }: { n: number }) {
  const W = 940;
  const H = 360;
  const s = n * PCS.maxMva * 1.08;
  const cx = W / 2;
  const cy = H - 34;
  const k = Math.min((W / 2 - 60) / s, (H - 60) / s);
  const arc = (r: number) => {
    const pts: string[] = [];
    for (let a = 0; a <= 180; a += 3) pts.push(`${cx + Math.cos((a * Math.PI) / 180) * r * k},${cy - Math.sin((a * Math.PI) / 180) * r * k}`);
    return pts.join(' ');
  };
  const curves: [string, number, string][] = [
    ['100–110% voltage, below 45 °C', sMax(1) * n, 'gb-pq v100'],
    ['95% voltage', sMax(0.95) * n, 'gb-pq v95'],
    ['90% voltage', sMax(0.9) * n, 'gb-pq v90'],
    ['nominal voltage at 50 °C', sMax(1, true) * n, 'gb-pq hot'],
  ];
  const rated = n * PCS.mva;
  const qAt = Math.sqrt(Math.max(0, (n * PCS.maxMva) ** 2 - rated ** 2));
  const ticks = [0.25, 0.5, 0.75, 1].map((x) => x * n * PCS.maxMva);
  return (
    <figure className="gb-chart wide">
      <svg viewBox={`0 0 ${W} ${H}`} className="aux-chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={cx - t * k} x2={cx + t * k} y1={cy - t * k} y2={cy - t * k} className="grid" />
            <text x={cx - s * k - 6} y={cy - t * k + 4} textAnchor="end">
              {nf(t, 0)}
            </text>
            <text x={cx + t * k} y={cy + 16} textAnchor="middle">
              {nf(t, 0)}
            </text>
            <text x={cx - t * k} y={cy + 16} textAnchor="middle">
              −{nf(t, 0)}
            </text>
          </g>
        ))}
        <line x1={cx - s * k} x2={cx + s * k} y1={cy} y2={cy} className="gb-zero" />
        <line x1={cx} x2={cx} y1={cy} y2={cy - s * k} className="gb-zero" />
        {curves.map(([label, r, cls]) => (
          <polyline key={label} points={arc(r)} className={cls}>
            <title>
              {label}: {nf(r, 1)} MVA
            </title>
          </polyline>
        ))}
        <line x1={cx - qAt * k} x2={cx + qAt * k} y1={cy - rated * k} y2={cy - rated * k} className="gb-marker" />
        <circle cx={cx - qAt * k} cy={cy - rated * k} r="4" className="gb-dot" />
        <circle cx={cx + qAt * k} cy={cy - rated * k} r="4" className="gb-dot" />
        <text x={cx + qAt * k + 8} y={cy - rated * k - 6} className="val">
          {nf(rated, 1)} MW with ±{nf(qAt, 1)} MVAr
        </text>
        <text x={cx - s * k - 6} y={14} textAnchor="end" className="muted">
          P, MW
        </text>
        <text x={cx} y={H - 2} textAnchor="middle" className="muted">
          Q, MVAr (− absorbs, + supplies)
        </text>
      </svg>
      <p className="hint">
        {curves.map(([label, r, cls]) => (
          <span key={label} className="gb-pqkey">
            <i className={cls} /> {label}: {nf(r, 1)} MVA
          </span>
        ))}
        <span className="gb-pqkey">The same circle applies when charging (negative P).</span>
      </p>
    </figure>
  );
}

function Screening({ s, kv }: { s: GridScreen; kv: number }) {
  const advice =
    s.strength === 'strong'
      ? 'The grid is strong at the connection: the plant can follow its set points in grid-following mode, and its voltage effect on the grid is small.'
      : s.strength === 'moderate'
        ? 'The grid is moderately strong at the connection. A detailed dynamic study with the utility is advised before the connection is approved; the PCS can also run in grid-forming (virtual synchronous) mode if the study asks for it.'
        : 'The grid is weak at the connection. A detailed dynamic study with the utility is needed; plan on grid-forming (virtual synchronous) control, which the PCS supports, or a stronger connection point.';
  return (
    <>
      <div className="aux-tiles">
        <div className={`gb-strength ${s.strength}`}>
          <b>{nf(s.scr, 1)}</b>
          <span>short-circuit ratio: {s.strength} (strong 5 and above, weak below 3)</span>
        </div>
        <div>
          <b>{nf(s.poiMvaTotal)} MVA</b>
          <span>
            fault level at {kv} kV with the plant ({nf(s.plantFaultMva)} MVA of it from the PCS)
          </span>
        </div>
        <div>
          <b>{nf(s.dvFullP, 2)}%</b>
          <span>voltage change if the full output switches on or off</span>
        </div>
        <div>
          <b>{nf(s.dvFullQ, 1)}%</b>
          <span>voltage support with full reactive power</span>
        </div>
      </div>
      <p className="gb-read">{advice}</p>
      <h3 className="gb-h3">Fault level at each LV winding's switchboard (690 V)</h3>
      <div className="aux-tablewrap">
        <table className="aux-table">
          <thead>
            <tr>
              <th>Transformer</th>
              <th>Qty</th>
              <th>LV windings</th>
              <th>Impedance</th>
              <th>From the grid</th>
              <th>From the PCS</th>
              <th>Prospective</th>
              <th>Peak</th>
              <th>Switchboard rating</th>
            </tr>
          </thead>
          <tbody>
            {s.trf.map((t) => (
              <tr key={`${t.mva}-${t.pcs}`}>
                <td>{nf(t.mva, 1)} MVA</td>
                <td>{t.count}</td>
                <td>
                  {t.windings} × {nf(t.windingMva, 2)} MVA
                </td>
                <td>{nf(t.zPct, 2)}%</td>
                <td>{nf(t.gridKa, 1)} kA</td>
                <td>{nf(t.pcsKa, 1)} kA</td>
                <td>
                  <b>{nf(t.totalKa, 1)} kA</b>
                </td>
                <td>{nf(t.peakKa, 0)} kA</td>
                <td>{t.icw ? `${t.icw} kA, 1 s` : 'above 100 kA: split the bus'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Breakers on each LV switchboard need a breaking capacity at or above the prospective current. Reactive power at the connection at full output: up to {nf(s.qExport, 1)} MVAr supplied and {nf(s.qImport, 1)} MVAr absorbed, after the transformers' own draw (power factor down to{' '}
        {nf(s.pfAtFullP, 2)}).
      </p>
    </>
  );
}
