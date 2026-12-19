/**
 * Layout settings (spacing between units, step-up transformer sizing). Lives in the
 * Inputs tab; the designer tab re-runs the layout when these change.
 */
import { product } from '../data/catalog';
import { defaultSpacing } from '../engine/layout/blocks';
import { mvaFor, TRF_LV_WINDINGS, TRF_MAX_MVA, unitCap, UNIT_MW } from '../engine/layout/transformers';
import { useProjectUI } from '../store/project';

export default function LayoutSettingsPanel() {
  const s = useProjectUI();
  const p = product(s.skuKey);
  const cabinet = p.kind === 'cabinet';
  const sp = s.spacing ?? defaultSpacing(s.rules, cabinet);
  const minUnit = cabinet ? s.rules.battery_gap_cabinet_m : s.rules.battery_gap_container_m;
  const needsTrf = p.kind === 'container20' || (p.ac_v ?? 0) >= 690;
  const setSpacing = (patch: Partial<typeof sp>) => s.set({ spacing: { ...sp, ...patch } });
  const setTrf = (patch: Partial<typeof s.trf>) => s.set({ trf: { ...s.trf, ...patch } });

  return (
    <section className="panel">
      <h2>
        <span className="step">4</span>Layout settings
      </h2>
      <div className="subhead">Spacing</div>
      <div className="row two">
        <label className="field">
          Gap between {cabinet ? 'cabinets' : 'containers'} (m)
          <input type="number" min={0} step={0.1} value={sp.unit} onChange={(e) => setSpacing({ unit: Math.max(0, Number(e.target.value)) })} />
        </label>
        {!cabinet && (
          <label className="field">
            Back-to-back gap (m)
            <input type="number" min={0} step={0.1} value={sp.b2b} onChange={(e) => setSpacing({ b2b: Math.max(0, Number(e.target.value)) })} />
          </label>
        )}
      </div>
      {(sp.unit < minUnit - 1e-9 || (!cabinet && sp.b2b < s.rules.battery_gap_container_m - 1e-9)) && (
        <p className="hint warn">Below the {s.presetId === 'restack' ? 'RE STACK' : 'UnityESS'} minimum ({minUnit} m): the checks will flag it.</p>
      )}
      {s.spacing && (
        <button className="link" onClick={() => { s.set({ spacing: null }); }}>
          Reset to rule minimums
        </button>
      )}

      {needsTrf && (
        <>
          <div className="subhead">Step-up transformers</div>
          <div className="row two">
            <label className="field">
              Sizing factor (MVA per MW)
              <input type="number" min={1} step={0.05} value={s.trf.factor} onChange={(e) => setTrf({ factor: Math.max(1, Number(e.target.value)) })} />
            </label>
            <label className="field">
              Max PCS per transformer
              <input type="number" min={1} step={1} value={s.trf.maxUnits} onChange={(e) => setTrf({ maxUnits: Math.max(1, Math.round(Number(e.target.value))) })} />
            </label>
          </div>
          <p className="hint">
            Another transformer is added for every {unitCap(s.trf)} PCS ({unitCap(s.trf)} × {UNIT_MW} MW, ≈ {mvaFor(unitCap(s.trf) * UNIT_MW, s.trf)} MVA). Each PCS has its own LV winding;
            a transformer has at most {TRF_LV_WINDINGS} LV windings and {TRF_MAX_MVA} MVA, the largest built in India. Sizes are indicative.
          </p>
        </>
      )}
      <p className="hint">Changes re-run the layout in the designer tab and keep the arrangement you picked.</p>
    </section>
  );
}
