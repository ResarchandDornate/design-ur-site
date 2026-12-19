/**
 * Inputs tab: conductor material and cross-section for each cable type, parallel runs and the
 * length allowance used by the cable schedule. (An ampacity check that flags undersized cables
 * comes later; the reference currents shown here are what it will check against.)
 */
import { product } from '../data/catalog';
import { DEFAULT_CABLES, SIZES_MM2, type CableSpec, type Conductor } from '../engine/cables';
import { AUX_KW_PER_CONTAINER } from '../engine/layout/packer';
import { useProjectUI } from '../store/project';

function SpecRow<T extends CableSpec>({ value, onChange }: { value: T; onChange: (v: T) => void }) {
  return (
    <div className="row two">
      <div className="field">
        Conductor
        <div className="seg small">
          {(['Cu', 'Al'] as Conductor[]).map((m) => (
            <button key={m} className={value.material === m ? 'on' : ''} onClick={() => onChange({ ...value, material: m })}>
              {m === 'Cu' ? 'Copper' : 'Aluminium'}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        Cross-section (mm²)
        <select value={value.mm2} onChange={(e) => onChange({ ...value, mm2: Number(e.target.value) })}>
          {SIZES_MM2.map((n) => (
            <option key={n} value={n}>
              {n} mm²
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export default function CableSettingsPanel() {
  const s = useProjectUI();
  const c = s.cable;
  const set = (p: Partial<typeof c>) => s.set({ cable: { ...c, ...p } });
  const P = product('pcs_hv_2500');
  const acA = ((P.power_kw ?? 2500) * 1000) / (Math.sqrt(3) * (P.ac_v ?? 690));
  const dcV = 1230; // Ultima nominal DC voltage, UnityESS Ultima datasheet p.3
  const dcA = ((P.power_kw ?? 2500) * 1000) / dcV;
  const runs = (v: number) => Math.max(1, Math.round(v));
  return (
    <section className="panel">
      <h2>
        <span className="step">⌁</span>Cables
      </h2>
      <label className="field">
        Length allowance (× route length)
        <input type="number" min={1} step={0.05} value={c.slack} onChange={(e) => set({ slack: Math.max(1, Number(e.target.value)) })} />
      </label>

      <div className="subhead">DC · Ultima container → PCS (single-core)</div>
      <SpecRow value={c.dc} onChange={(dc) => set({ dc })} />
      <div className="row two">
        <label className="field">
          Voltage grade
          <input value={c.dc.grade} onChange={(e) => set({ dc: { ...c.dc, grade: e.target.value } })} />
        </label>
        <label className="field">
          Runs per pole
          <input type="number" min={1} step={1} value={c.dc.runs} onChange={(e) => set({ dc: { ...c.dc, runs: runs(Number(e.target.value)) } })} />
        </label>
      </div>
      <p className="hint">
        {2 * c.dc.runs} single-core cables per container (+ and − × {c.dc.runs}). Reference: {nf(dcA)} A at {dcV} V DC nominal (Ultima
        datasheet). Ultima only; Aqua cabinets have no external DC cabling.
      </p>

      <div className="subhead">LV AC · PCS → transformer (single-core, one core per phase)</div>
      <SpecRow value={c.ac} onChange={(ac) => set({ ac })} />
      <label className="field">
        Runs per phase (maximum 6)
        <input type="number" min={1} max={6} step={1} value={c.ac.runs} onChange={(e) => set({ ac: { ...c.ac, runs: Math.min(6, runs(Number(e.target.value))) } })} />
      </label>
      <p className="hint">
        {3 * c.ac.runs} single-core cables per PCS. Reference: {nf(acA)} A per PCS at {P.ac_v} V ({P.power_kw} kW, PCSHV 2500 datasheet).
      </p>

      <div className="subhead">Aux feed · main transformer → aux transformer</div>
      <SpecRow value={c.auxFeed} onChange={(auxFeed) => set({ auxFeed })} />

      <div className="subhead">Aux · aux transformer → each container</div>
      <SpecRow value={c.aux} onChange={(aux) => set({ aux })} />
      <p className="hint">
        One auxiliary transformer per section, {AUX_KW_PER_CONTAINER} kW per container ({4 * AUX_KW_PER_CONTAINER} kW for a plinth section of 4,{' '}
        {6 * AUX_KW_PER_CONTAINER}–{7 * AUX_KW_PER_CONTAINER} kW for sections of 6–7).
      </p>
      {JSON.stringify(c) !== JSON.stringify(DEFAULT_CABLES) && (
        <button className="link" onClick={() => s.set({ cable: DEFAULT_CABLES })}>
          Reset cable settings
        </button>
      )}
    </section>
  );
}

const nf = (n: number) => Math.round(n).toLocaleString('en-IN');
