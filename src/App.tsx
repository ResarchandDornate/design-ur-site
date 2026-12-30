import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import AddPanel from './components/AddPanel';
import LayoutPanel from './components/LayoutPanel';
import CablesPanel from './components/CablesPanel';
import FreeReportButton from './components/FreeReportButton';
import SelectionPanel from './components/SelectionPanel';
import CalibrationOverlay from './components/CalibrationOverlay';
import PhotoPanel from './components/PhotoPanel';
import SitePanel from './components/SitePanel';
import ProjectCard from './components/ProjectCard';
import { KpiBox, MapToolbar } from './components/MapHud';
import NoisePanel, { NoiseLegend } from './components/NoisePanel';
import { PUBLIC } from './services/mode';
import Gate from './components/Gate';
import NewProjectDialog from './components/NewProjectDialog';
import { refreshServer } from './services/access';
import { exportProject, importProject } from './services/projectFile';
import { useProject, useProjectUI } from './store/project';
import InputsApp from './InputsApp';
import CablesApp from './CablesApp';
import PlanApp from './PlanApp';
import AuxApp from './AuxApp';
import GridApp from './GridApp';
import { openTab } from './services/tabs';
import { auxSiteData } from './services/siteInfo';
import { centroidLngLat } from './engine/geo';

const VIEW = new URLSearchParams(location.search).get('view');

// map, 3D and report code load on demand; the public build fetches them while the form is open
const loadMap = () => import('./components/MapView');
const MapView = lazy(loadMap);

const openCables = () => openTab('cables');

export default function App() {
  if (VIEW === 'inputs') return <InputsApp />;
  if (VIEW === 'cables') return <CablesApp />;
  if (VIEW === 'sections' || VIEW === 'transformers') return <PlanApp mode={VIEW} />;
  if (VIEW === 'aux') return <AuxApp />;
  if (VIEW === 'grid') return <GridApp />;
  return <Designer />;
}

/** How long the containers run through the spectrum before the analysis opens; inside the
 *  browser's 5 s allowance for opening a tab after a click. */
const AUX_RUN_MS = 4500;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Starts the auxiliary-analysis run (31.10.26): the yard shades through the thermal spectrum on the map, then the analysis tab opens. */
function startAuxRun(setBlocked: (b: boolean) => void) {
  const st = useProject.getState();
  if (st.auxRun !== null || st.gridRun !== null) return;
  setBlocked(false);
  st.set({ auxRun: performance.now(), view3d: true });
  // fetch the site's climate meanwhile, so the analysis tab opens on its results
  if (st.boundary.length >= 3) {
    const [lon, lat] = centroidLngLat(st.boundary).map((v) => Number(v.toFixed(3))) as [number, number];
    auxSiteData(lat, lon).catch(() => {});
  }
  setTimeout(() => {
    const ok = openTab('aux', true);
    useProject.getState().set({ auxRun: null });
    if (!ok) setBlocked(true);
  }, AUX_RUN_MS);
}

function AuxPanel({ onRun }: { onRun: () => void }) {
  const ready = useProject((x) => x.items.some((i) => i.generated && i.kind === 'battery'));
  const running = useProject((x) => x.auxRun !== null);
  if (!ready) return null;
  return (
    <section className="panel">
      <h2>
        <span className="step">⚡</span>Auxiliary consumption
      </h2>
      <button className="primary auxbtn" onClick={onRun} disabled={running}>
        {running ? 'Running the year…' : 'Auxiliary analysis ↗'}
      </button>
      <p className="hint">The containers' own cooling, HVAC and controls over a year, month by month, from 10 years of temperatures at the site.</p>
    </section>
  );
}

/** Status card over the map while the run plays, or a link if the browser blocked the tab. */
function AuxHud({ blocked, onClose }: { blocked: boolean; onClose: () => void }) {
  const run = useProject((x) => x.auxRun);
  const n = useProject((x) => x.items.filter((i) => i.kind === 'battery').length);
  const site = useProject((x) => x.projectName) || 'your site';
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (run === null) return;
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run]);
  if (run === null && !blocked) return null;
  const f = run === null ? 1 : Math.min(1, (now - run) / AUX_RUN_MS);
  const m = Math.min(11, Math.floor(f * 12));
  return (
    <div className="auxhud" role="status">
      <div className="auxhud-k">Auxiliary consumption analysis</div>
      {blocked ? (
        <>
          <p>The analysis is ready. The browser held back the new tab.</p>
          <div className="row">
            <button className="primary" onClick={() => openTab('aux') && onClose()}>
              Open the analysis ↗
            </button>
            <button onClick={onClose}>Close</button>
          </div>
        </>
      ) : (
        <>
          <p>
            Running {n} containers through a year at {site}
          </p>
          <div className="auxhud-months">
            {MONTHS.map((x, i) => (
              <span key={x} className={i < m ? 'done' : i === m ? 'on' : ''}>
                {x}
              </span>
            ))}
          </div>
          <div className="auxhud-scale">
            <span>Cooler</span>
            <i />
            <span>Hotter</span>
          </div>
          <div className="auxhud-bar">
            <i style={{ width: `${f * 100}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

/** Grid-behaviour run (11.11.26): pulses radiate through the yard on the map, then the Grid behaviour tab opens. */
function startGridRun(setBlocked: (b: boolean) => void) {
  const st = useProject.getState();
  if (st.gridRun !== null || st.auxRun !== null) return;
  setBlocked(false);
  st.set({ gridRun: performance.now(), view3d: true });
  setTimeout(() => {
    const ok = openTab('grid', true);
    useProject.getState().set({ gridRun: null });
    if (!ok) setBlocked(true);
  }, AUX_RUN_MS);
}

function GridPanel({ onRun }: { onRun: () => void }) {
  const ready = useProject((x) => x.items.some((i) => i.generated && i.kind === 'pcs'));
  const running = useProject((x) => x.gridRun !== null);
  const busy = useProject((x) => x.auxRun !== null);
  if (!ready) return null;
  return (
    <section className="panel">
      <h2>
        <span className="step">∿</span>Grid behaviour
      </h2>
      <button className="primary auxbtn gridbtn" onClick={onRun} disabled={running || busy}>
        {running ? 'Testing the plant…' : 'Grid behaviour ↗'}
      </button>
      <p className="hint">Voltage ride-through, frequency response, P–Q capability and a first grid screening at the point of connection.</p>
    </section>
  );
}

const GRID_STEPS = ['Voltage ride-through', 'Frequency response', 'P–Q capability', 'Fault level and grid strength'];
/** the voltage events the run plays out on the trace: [time 0..1, pu] */
const TRACE: [number, number][] = [
  [0, 1], [0.08, 1], [0.08, 0.15], [0.16, 0.15], [0.16, 1], [0.3, 1], [0.3, 0.5], [0.42, 0.5], [0.42, 1], [0.55, 1], [0.55, 0.85],
  [0.66, 0.85], [0.66, 1], [0.76, 1], [0.76, 1.25], [0.83, 1.25], [0.83, 1], [1, 1],
];

/** Status card over the map while the grid run plays, or a link if the browser blocked the tab. */
function GridHud({ blocked, onClose }: { blocked: boolean; onClose: () => void }) {
  const run = useProject((x) => x.gridRun);
  const n = useProject((x) => x.items.filter((i) => i.kind === 'pcs').length);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (run === null) return;
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run]);
  if (run === null && !blocked) return null;
  const f = run === null ? 1 : Math.max(0, Math.min(1, (now - run) / AUX_RUN_MS));
  const step = Math.min(GRID_STEPS.length - 1, Math.floor(f * GRID_STEPS.length));
  const W = 260;
  const H = 54;
  const y = (v: number) => H - 6 - ((v - 0.1) / 1.25) * (H - 12);
  const pts: string[] = [];
  for (let k = 0; k < TRACE.length; k++) {
    const [t, v] = TRACE[k]!;
    if (t > f && k > 0) {
      const [t0, v0] = TRACE[k - 1]!;
      const vv = t0 === t ? v : v0;
      pts.push(`${f * W},${y(vv)}`);
      break;
    }
    pts.push(`${t * W},${y(v)}`);
  }
  return (
    <div className="auxhud gridhud" role="status">
      <div className="auxhud-k">Grid behaviour</div>
      {blocked ? (
        <>
          <p>The results are ready. The browser held back the new tab.</p>
          <div className="row">
            <button className="primary" onClick={() => openTab('grid') && onClose()}>
              Open grid behaviour ↗
            </button>
            <button onClick={onClose}>Close</button>
          </div>
        </>
      ) : (
        <>
          <p>Putting {n} PCS through voltage and frequency events</p>
          <svg className="gridhud-trace" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            <line x1="0" x2={W} y1={y(1)} y2={y(1)} className="nom" />
            <polyline points={pts.join(' ')} />
          </svg>
          <ol className="gridhud-steps">
            {GRID_STEPS.map((x, i) => (
              <li key={x} className={i < step ? 'done' : i === step ? 'on' : ''}>
                {x}
              </li>
            ))}
          </ol>
          <div className="auxhud-bar">
            <i style={{ width: `${f * 100}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

/** Left rail sections (18.12.26, after RE STACK): each opens its own card; several can be open
 *  at once, stacked over the map. Which ones are open is remembered per browser. */
type CardId = 'project' | 'site' | 'layout' | 'analysis' | 'cables' | 'equipment' | 'photo' | 'reports';
const ICON: Record<CardId, string> = {
  project: 'M4 7h6l2 2h8v10H4z',
  site: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  layout: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  analysis: 'M13 2 4 14h7l-1 8 9-12h-7z',
  cables: 'M5 4v6a4 4 0 0 0 4 4h6a4 4 0 0 1 4 4v2M3 4h4M17 20h4',
  equipment: 'M12 5v14M5 12h14',
  photo: 'M4 6h16v12H4zM8 14l3-3 3 3 2-2 3 3M9 9.5h.01',
  reports: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
};
const CARDS: { id: CardId; label: string }[] = [
  { id: 'project', label: 'Project' },
  { id: 'site', label: 'Site' },
  { id: 'layout', label: 'Layout' },
  { id: 'analysis', label: 'Analysis' },
  { id: 'cables', label: 'Cables' },
  { id: 'equipment', label: 'Add equipment' },
  { id: 'photo', label: 'Photo overlay' },
  { id: 'reports', label: 'Reports' },
];
const CARDS_KEY = 'unitysyst/cards';

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Designer() {
  const s = useProjectUI();
  const imp = useRef<HTMLInputElement>(null);
  const [unlocked, setUnlocked] = useState(PUBLIC); // asked again on every page load (internal build)
  const [newOpen, setNewOpen] = useState<'signin' | 'button' | null>('signin'); // asked on every sign-in
  const [busy, setBusy] = useState(false);
  const [auxBlocked, setAuxBlocked] = useState(false);
  const [gridBlocked, setGridBlocked] = useState(false);
  useEffect(() => {
    if (PUBLIC) void loadMap();
  }, []);
  const [open, setOpen] = useState<CardId[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(CARDS_KEY) ?? 'null');
      if (Array.isArray(v)) return v.filter((x): x is CardId => CARDS.some((c) => c.id === x));
    } catch {
      /* fall through */
    }
    return ['project', 'site'];
  });
  const stackRef = useRef<HTMLDivElement>(null);
  const save = (v: CardId[]) => {
    setOpen(v);
    try {
      localStorage.setItem(CARDS_KEY, JSON.stringify(v));
    } catch {
      /* private window: not remembered */
    }
  };
  const toggle = (id: CardId) => {
    if (open.includes(id)) return save(open.filter((x) => x !== id));
    // keep the rail order, so cards always stack the same way
    save(CARDS.map((c) => c.id).filter((x) => x === id || open.includes(x)));
    requestAnimationFrame(() => stackRef.current?.querySelector(`[data-card="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };
  if (!unlocked)
    return (
      <Gate
        onUnlock={() => {
          (window as { __unityessUnlocked?: boolean }).__unityessUnlocked = true; // the Inputs tab checks this
          setUnlocked(true);
        }}
      />
    );
  const body: Record<CardId, React.ReactNode> = {
    project: <ProjectCard onNew={() => setNewOpen('button')} />,
    site: <SitePanel />,
    layout: <LayoutPanel />,
    analysis: (
      <>
        <AuxPanel onRun={() => startAuxRun(setAuxBlocked)} />
        <GridPanel onRun={() => startGridRun(setGridBlocked)} />
        <NoisePanel />
      </>
    ),
    cables: <CablesPanel summary onOpen={openCables} />,
    equipment: <AddPanel />,
    photo: <PhotoPanel />,
    reports: (
      <section className="panel">
        <h2>Reports</h2>
        <FreeReportButton />
      </section>
    ),
  };
  return (
    <div className="app2">
      <header className="topbar">
        <img src={logo} alt="UnityESS" />
        <b className="tb-name">
          Unity<span>SYST</span>
        </b>
        <span className="tb-tag">Sandbox · internal · indicative</span>
        <span className="tb-proj">
          {s.projectName || 'Untitled site'}
          {s.customer ? ` · ${s.customer}` : ''}
        </span>
        <div className="tb-actions">
          <button onClick={() => setNewOpen('button')}>+ New</button>
          <button onClick={() => imp.current?.click()}>Import</button>
          <button onClick={exportProject}>Export</button>
          <button disabled={busy} title="Restart the local server and reload the app, so you always see the latest version" onClick={() => (setBusy(true), refreshServer())}>
            {busy ? '…' : '↻'}
          </button>
          <input
            ref={imp} type="file" accept=".json,application/json" hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importProject(f).catch((err) => alert((err as Error).message));
              e.target.value = '';
            }}
          />
        </div>
      </header>
      <nav className="rail" aria-label="Sections">
        {CARDS.map((c) => (
          <button key={c.id} className={open.includes(c.id) ? 'on' : ''} onClick={() => toggle(c.id)} title={c.label} aria-pressed={open.includes(c.id)}>
            <Icon d={ICON[c.id]} />
            <span>{c.label.split(' ')[0]}</span>
          </button>
        ))}
        <div className="rail-fill" />
        <button onClick={() => save(open.length ? [] : ['project', 'site'])} title={open.length ? 'Close all cards for a full view of the map' : 'Open the Project and Site cards'}>
          <Icon d={open.length ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
          <span>{open.length ? 'Hide' : 'Show'}</span>
        </button>
      </nav>
      {newOpen && (
        <NewProjectDialog
          onDone={() => setNewOpen(null)}
          onCancel={newOpen === 'button' ? () => setNewOpen(null) : undefined}
        />
      )}
      <main className="stage">
        {(!PUBLIC || newOpen !== 'signin') && (
          <Suspense fallback={null}>
            <MapView />
          </Suspense>
        )}
        <CalibrationOverlay />
        {open.length > 0 && (
          <div className="cardstack" ref={stackRef}>
            {open.map((id) => (
              <div className="card" key={id} data-card={id}>
                <button className="cardx" onClick={() => toggle(id)} aria-label={`Close ${id}`} title="Close">
                  ✕
                </button>
                {body[id]}
              </div>
            ))}
          </div>
        )}
        <div className="trstack">
          <KpiBox />
          <NoiseLegend />
        </div>
        <SelectionPanel />
        <Notice />
        <AuxHud blocked={auxBlocked} onClose={() => setAuxBlocked(false)} />
        <GridHud blocked={gridBlocked} onClose={() => setGridBlocked(false)} />
        <MapToolbar />
        {s.modelFail && (
          <div className="modelfail" title={s.modelFail}>
            Detailed 3D models are blocked in this browser, so simple blocks are shown. ({s.modelFail})
          </div>
        )}
        <div className="legend">
          <span className="lg-b" /> Plot <span className="lg-u" /> Usable <span className="sw" style={{ background: '#016297' }} /> Fan end / door{' '}
          <span className="sw" style={{ background: '#E5645A' }} /> Clearance issue
        </div>
      </main>
    </div>
  );
}

/** Short message with Undo, e.g. after a dropped building cleared a section; fades after 8 s. */
function Notice() {
  const n = useProject((x) => x.notice);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!n) return;
    setShown(n.seq);
    const t = setTimeout(() => setShown(0), 8000);
    return () => clearTimeout(t);
  }, [n?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!n || shown !== n.seq) return null;
  return (
    <div className="notice" role="status">
      <span>{n.text}</span>
      <button onClick={() => (useProject.getState().undo(), setShown(0))}>Undo</button>
      <button className="link" onClick={() => setShown(0)} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
