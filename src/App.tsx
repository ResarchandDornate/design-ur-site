import { useEffect, useRef, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import AddPanel from './components/AddPanel';
import LayoutPanel from './components/LayoutPanel';
import CablesPanel from './components/CablesPanel';
import FreeReportButton from './components/FreeReportButton';
import SelectionPanel from './components/SelectionPanel';
import CalibrationOverlay from './components/CalibrationOverlay';
import MapView from './components/MapView';
import PhotoPanel from './components/PhotoPanel';
import SitePanel from './components/SitePanel';
import Gate from './components/Gate';
import NewProjectDialog from './components/NewProjectDialog';
import { refreshServer } from './services/access';
import { exportProject, importProject } from './services/projectFile';
import { useProject, useProjectUI } from './store/project';
import { useSizing } from './store/derived';
import { PRESETS } from './data/rules';
import { fmtMwh } from './components/format';
import InputsApp from './InputsApp';
import CablesApp from './CablesApp';
import PlanApp from './PlanApp';
import { openTab } from './services/tabs';

const VIEW = new URLSearchParams(location.search).get('view');

const openInputs = () => openTab('inputs');
const openCables = () => openTab('cables');

export default function App() {
  if (VIEW === 'inputs') return <InputsApp />;
  if (VIEW === 'cables') return <CablesApp />;
  if (VIEW === 'sections' || VIEW === 'transformers') return <PlanApp mode={VIEW} />;
  return <Designer />;
}

/** Read-only summary of what is set in the Inputs tab. */
function InputsSummary() {
  const s = useProjectUI();
  const { product: p, fleet } = useSizing();
  const preset = PRESETS.find((x) => x.id === s.presetId);
  return (
    <section className="panel insum">
      <h2>
        <span className="step">✎</span>Inputs
        <button className="primary edit" onClick={openInputs}>
          Open inputs ↗
        </button>
      </h2>
      <dl className="stats">
        <dt>Battery</dt>
        <dd>{p.label.replace('UnityESS ', '')}{p.kind === 'container20' ? ` · ${s.coupling}` : ''}</dd>
        <dt>Energy needed</dt>
        <dd>{fmtMwh(s.requiredMwh)} {s.basis}</dd>
        {fleet && (
          <>
            <dt>Units</dt>
            <dd>{fleet.units}</dd>
          </>
        )}
        <dt>Rules</dt>
        <dd>{preset ? preset.label : 'Custom'}</dd>
      </dl>
    </section>
  );
}

function Designer() {
  const s = useProjectUI();
  const canUndo = useProject((x) => x.past.length > 0);
  const canRedo = useProject((x) => x.future.length > 0);
  const hasItems = useProject((x) => x.items.length > 0);
  const imp = useRef<HTMLInputElement>(null);
  const [unlocked, setUnlocked] = useState(false); // asked again on every page load
  const [newOpen, setNewOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  // left panel can be hidden for a full-width view of the layout (remembered per browser)
  const [sideOpen, setSideOpen] = useState(() => {
    try {
      return localStorage.getItem('unitysyst/side') !== 'closed';
    } catch {
      return true;
    }
  });
  const toggleSide = () => {
    setSideOpen(!sideOpen);
    try {
      localStorage.setItem('unitysyst/side', sideOpen ? 'closed' : 'open');
    } catch {
      /* private window: not remembered */
    }
  };
  const hasSite = s.boundary.length > 0 || hasItems;
  if (!unlocked)
    return (
      <Gate
        onUnlock={() => {
          (window as { __unityessUnlocked?: boolean }).__unityessUnlocked = true; // the Inputs tab checks this
          setUnlocked(true);
        }}
      />
    );
  return (
    <div className={sideOpen ? 'app' : 'app noside'}>
      <aside className="side" hidden={!sideOpen}>
        <header className="brand">
          <img src={logo} alt="UnityESS" />
          <div>
            <h1>UnitySYST</h1>
            <span className="tag">Sandbox S1 · internal · indicative</span>
          </div>
        </header>
        <div className="scroll">
          <section className="panel">
            <div className="projline">
              <b>{s.projectName || 'Untitled site'}</b>
              {s.customer && <span> · {s.customer}</span>}
            </div>
            {s.contact && (
              <p className="contactline">
                Started by {s.contact.name} · {s.contact.phone} · {s.contact.email}
              </p>
            )}
            <div className="row">
              <button onClick={() => setNewOpen(true)}>+ New project</button>
              <button
                disabled={busy}
                title="Restart the local server and reload the app, so you always see the latest version"
                onClick={() => (setBusy(true), refreshServer())}
              >
                {busy ? 'Refreshing…' : '↻ Refresh server'}
              </button>
            </div>
          </section>
          <FreeReportButton />
          <InputsSummary />
          <SitePanel />
          <PhotoPanel />
          <LayoutPanel />
          <CablesPanel summary onOpen={openCables} />
          <AddPanel />
          <section className="panel next">
            <h2>Coming next</h2>
            <ol>
              <li>Version 3: downloadable UnitySYST report (PDF)</li>
            </ol>
          </section>
        </div>
        <footer className="foot">
          <button onClick={exportProject}>Export JSON</button>
          <button onClick={() => imp.current?.click()}>Import</button>
          <input
            ref={imp} type="file" accept=".json,application/json" hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importProject(f).catch((err) => alert((err as Error).message));
              e.target.value = '';
            }}
          />
        </footer>
      </aside>
      {newOpen && (
        <NewProjectDialog
          canContinue={hasSite}
          onDone={() => setNewOpen(false)}
          onCancel={s.contact && !hasSite ? () => setNewOpen(false) : undefined}
        />
      )}
      <main className="stage">
        <MapView />
        <CalibrationOverlay />
        <SelectionPanel />
        <FreeReportButton floating />
        <Notice />
        <button className="sidetoggle" onClick={toggleSide} title={sideOpen ? 'Hide the left panel for a full-width view' : 'Show the left panel'}>
          {sideOpen ? '◀ Hide panel' : '▶ Show panel'}
        </button>
        <div className="history">
          <button onClick={s.undo} disabled={!canUndo} title="Undo (⌘Z / Ctrl+Z)">
            ↶ Undo
          </button>
          <button onClick={s.redo} disabled={!canRedo} title="Redo (⇧⌘Z / Ctrl+Y)">
            ↷ Redo
          </button>
        </div>
        <div className="viewtoggle styletoggle">
          <button className={s.modelStyle === 'detailed' && !s.modelFail ? 'on' : ''} disabled={!!s.modelFail} onClick={() => s.set({ modelStyle: 'detailed' })}>
            Detailed
          </button>
          <button className={s.modelStyle === 'simple' || s.modelFail ? 'on' : ''} onClick={() => s.set({ modelStyle: 'simple' })}>
            Simple
          </button>
        </div>
        {s.modelFail && (
          <div className="modelfail" title={s.modelFail}>
            Detailed 3D models are blocked in this browser, so simple blocks are shown. ({s.modelFail})
          </div>
        )}
        <div className="viewtoggle">
          <button className={!s.view3d ? 'on' : ''} onClick={() => s.set({ view3d: false })}>
            2D plan
          </button>
          <button className={s.view3d ? 'on' : ''} onClick={() => s.set({ view3d: true, spinSeq: s.spinSeq + 1 })}>
            3D
          </button>
        </div>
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
