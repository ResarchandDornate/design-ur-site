/**
 * The pop-out Inputs tab (white / teal). Everything typed here reaches the
 * designer tab live through services/tabSync; the designer re-runs the layout.
 */
import { useEffect, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import BatteryPanel from './components/BatteryPanel';
import { PUBLIC } from './services/mode';
import Gate from './components/Gate';
import LayoutSettingsPanel from './components/LayoutSettingsPanel';
import RulesPanel from './components/RulesPanel';
import CableSettingsPanel from './components/CableSettingsPanel';
import { useProjectUI } from './store/project';

const openerUnlocked = () => {
  try {
    return !!(window.opener as { __unityessUnlocked?: boolean } | null)?.__unityessUnlocked;
  } catch {
    return false;
  }
};

export default function InputsApp() {
  const s = useProjectUI();
  const [unlocked, setUnlocked] = useState(() => PUBLIC || openerUnlocked());
  useEffect(() => {
    document.title = 'Inputs · UnitySYST';
  }, []);
  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;
  return (
    <div className="inputs light">
      <header className="ihead">
        <img src={logo} alt="UnityESS" />
        <div>
          <h1>UnitySYST · Inputs</h1>
          <span>Changes show live in the designer tab. Close this tab when you are done.</span>
        </div>
        <button className="primary" onClick={() => window.close()}>
          Done · close
        </button>
      </header>
      <main className="igrid">
        <section className="panel">
          <h2>
            <span className="step">●</span>Project
          </h2>
          <div className="row two">
            <label className="field">
              Project
              <input value={s.projectName} onChange={(e) => s.set({ projectName: e.target.value })} />
            </label>
            <label className="field">
              Customer
              <input value={s.customer} onChange={(e) => s.set({ customer: e.target.value })} />
            </label>
          </div>
          {s.contact ? (
            <dl className="stats">
              <dt>Started by</dt>
              <dd>{s.contact.name}</dd>
              <dt>Contact number</dt>
              <dd>{s.contact.phone}</dd>
              <dt>Email</dt>
              <dd>{s.contact.email}</dd>
            </dl>
          ) : (
            <p className="hint">Contact details are entered when a project is started in the designer tab.</p>
          )}
        </section>
        <BatteryPanel />
        <LayoutSettingsPanel />
        <CableSettingsPanel />
        <RulesPanel defaultOpen />
      </main>
    </div>
  );
}
