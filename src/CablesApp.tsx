/**
 * The pop-out Cable layout tab (version 2): a clean 2D drawing of the physical layout with
 * the cables over it, a route-style toggle, layer switches and the cable schedule.
 * Live-linked to the designer tab through services/tabSync.
 */
import { useEffect, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import CablePlan from './components/CablePlan';
import CablesPanel from './components/CablesPanel';
import { PUBLIC } from './services/mode';
import Gate from './components/Gate';
import { CABLE_COLOR, CABLE_LABEL, ROUTE_LABEL, type RouteStyle } from './engine/cables';
import { useCables, useSettledItems } from './store/derived';
import { useProjectUI } from './store/project';

const openerUnlocked = () => {
  try {
    return !!(window.opener as { __unityessUnlocked?: boolean } | null)?.__unityessUnlocked;
  } catch {
    return false;
  }
};

export default function CablesApp() {
  const s = useProjectUI();
  const items = useSettledItems();
  const { runs, open } = useCables();
  const [unlocked, setUnlocked] = useState(() => PUBLIC || openerUnlocked());
  const [sel, setSel] = useState<string | null>(null);
  const [secs, setSecs] = useState(true);
  useEffect(() => {
    document.title = 'Cable layout · UnitySYST';
  }, []);
  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;
  const v = s.cableView;
  const setView = (p: Partial<typeof v>) => s.set({ cableView: { ...v, ...p } });
  const picked = runs.find((r) => r.id === sel);
  return (
    <div className="inputs light cablesapp">
      <header className="ihead">
        <img src={logo} alt="UnityESS" />
        <div>
          <h1>UnitySYST · Cable layout</h1>
          <span>
            {s.projectName || 'Untitled site'} · live from the designer tab · scope ends at the transformer LV winding
          </span>
        </div>
        <button className="primary" onClick={() => window.close()}>
          Close
        </button>
      </header>
      <div className="ctool">
        <span className="ctlabel">Route style</span>
        <div className="seg small">
          {(Object.keys(ROUTE_LABEL) as RouteStyle[]).map((k) => (
            <button key={k} className={s.cable.route === k ? 'on' : ''} onClick={() => s.set({ cable: { ...s.cable, route: k } })}>
              {ROUTE_LABEL[k]}
              {k === 'shortest' ? ' (default)' : ''}
            </button>
          ))}
        </div>
        <span className="ctlabel">Show</span>
        {(['dc', 'lvac', 'aux'] as const).map((k) => (
          <label key={k} className="ctcheck">
            <input type="checkbox" checked={v[k]} onChange={(e) => setView({ [k]: e.target.checked })} />
            <span className={`cw ${k === 'aux' ? 'dash' : ''}`} style={k === 'aux' ? { borderColor: CABLE_COLOR.aux } : { background: CABLE_COLOR[k] }} />
            {k === 'dc' ? 'DC' : k === 'lvac' ? 'LV AC' : 'Aux'}
          </label>
        ))}
        <label className="ctcheck">
          <input type="checkbox" checked={secs} onChange={(e) => setSecs(e.target.checked)} /> Sections
        </label>
        <span className="ctnote">○ HV = transformer HV side, open point to the substation (out of scope)</span>
      </div>
      <div className="cbody">
        {items.length ? (
          <CablePlan items={items} runs={runs} open={open} show={v} showSections={secs} selected={sel} onSelect={setSel} />
        ) : (
          <p className="hint cempty">Generate a layout in the designer tab first.</p>
        )}
        <aside className="cside">
          {picked && (
            <section className="panel">
              <h2>
                <span className="step">⌁</span>
                {picked.id}
              </h2>
              <dl className="stats">
                <dt>Type</dt>
                <dd>{CABLE_LABEL[picked.kind]}</dd>
                <dt>From → to</dt>
                <dd>
                  {picked.fromLabel} → {picked.toLabel}
                </dd>
                <dt>Specification</dt>
                <dd>{picked.spec}</dd>
                <dt>Route</dt>
                <dd>{picked.routeM.toFixed(1)} m</dd>
                <dt>With allowance</dt>
                <dd>{picked.lengthM.toFixed(1)} m</dd>
                <dt>Cables on route</dt>
                <dd>{picked.cores}</dd>
                <dt>Total cable</dt>
                <dd>{picked.totalM.toFixed(1)} m</dd>
              </dl>
            </section>
          )}
          <CablesPanel />
        </aside>
      </div>
    </div>
  );
}
