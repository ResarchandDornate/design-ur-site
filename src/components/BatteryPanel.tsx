import { batteriesOf, FAMILIES } from '../data/catalog';
import { RTE, dodOf, unitPowerKw } from '../engine/sizing';
import { MAX_PER_PANEL, isAqua4 } from '../engine/layout/aqua';
import { useSizing } from '../store/derived';
import { useProjectUI } from '../store/project';
import { fmtMwh } from './format';

export default function BatteryPanel() {
  const s = useProjectUI();
  const { product: p, fleet, error } = useSizing();
  const kw = unitPowerKw(p, s.coupling);

  return (
    <section className="panel">
      <h2>
        <span className="step">3</span>Battery
      </h2>
      <div className="seg">
        {FAMILIES.map((f) => (
          <button key={f} className={s.family === f ? 'on' : ''} onClick={() => s.setFamily(f)}>
            {f}
          </button>
        ))}
      </div>
      <label className="field">
        Model
        <select value={s.skuKey} onChange={(e) => s.set({ skuKey: e.target.value })}>
          {batteriesOf(s.family).map((b) => (
            <option key={b.key} value={b.key}>
              {b.label} · {fmtMwh(b.energy_mwh!)}
            </option>
          ))}
        </select>
      </label>

      {p.kind === 'container20' ? (
        <>
          <span className="sublabel">PCS coupling</span>
          <div className="seg small">
            <button className={s.coupling === '1:1' ? 'on' : ''} onClick={() => s.set({ coupling: '1:1' })}>
              1 container : 1 PCS · 0.5C · 2 h
            </button>
            <button className={s.coupling === '2:1' ? 'on' : ''} onClick={() => s.set({ coupling: '2:1' })}>
              2 containers : 1 PCS · 0.25C · 4 h
            </button>
          </div>
        </>
      ) : isAqua4(p.key) ? (
        <label className="field">
          Cabinets per LT panel
          <input
            type="number" min={1} max={MAX_PER_PANEL} step={1} value={s.aquaTopo.perPanel}
            onChange={(e) => s.set({ aquaTopo: { ...s.aquaTopo, perPanel: Math.max(1, Math.min(MAX_PER_PANEL, Math.round(Number(e.target.value)) || 1)) } })}
          />
        </label>
      ) : (
        <label className="field">
          Cabinets per LT panel / AC combiner
          <input
            type="number" min={2} max={12} step={2} value={s.groupSize}
            onChange={(e) => s.set({ groupSize: Math.max(2, Math.round(Number(e.target.value) / 2) * 2) })}
          />
        </label>
      )}

      <div className="row two">
        <label className="field">
          Energy needed (MWh)
          <input
            type="number" min={0} step={0.1} value={s.requiredMwh}
            onChange={(e) => s.set({ requiredMwh: Number(e.target.value) })}
          />
        </label>
        <label className="field">
          Power (MW) <em>optional</em>
          <input
            type="number" min={0} step={0.1} value={s.powerMw ?? ''}
            onChange={(e) => s.set({ powerMw: e.target.value === '' ? null : Number(e.target.value) })}
          />
        </label>
      </div>
      <div className="seg small">
        <button className={s.basis === 'delivered' ? 'on' : ''} onClick={() => s.set({ basis: 'delivered' })}>
          Delivered (× {dodOf(p)} DoD × {RTE} RtE)
        </button>
        <button className={s.basis === 'nameplate' ? 'on' : ''} onClick={() => s.set({ basis: 'nameplate' })}>
          Nameplate
        </button>
      </div>

      {error && <p className="hint warn">{error}</p>}
      {fleet && (
        <div className="result">
          <div className="big">
            {fleet.units} × <span>{p.label.replace('UnityESS ', '')}</span>
          </div>
          <dl className="stats">
            <dt>Installed (nameplate)</dt>
            <dd>{fmtMwh(fleet.installedMwh)}</dd>
            <dt>Delivered per cycle</dt>
            <dd>{fmtMwh(fleet.deliveredMwh)}</dd>
            {kw && (
              <>
                <dt>Power ({kw.toLocaleString('en-IN')} kW per unit)</dt>
                <dd>{((fleet.units * kw) / 1000).toFixed(2)} MW</dd>
              </>
            )}
            {fleet.powerCheck === 'ok' && (
              <>
                <dt>Units by energy / by power</dt>
                <dd>
                  {fleet.unitsByEnergy} / {fleet.unitsByPower}
                </dd>
              </>
            )}
            {p.kind === 'container20' && (
              <>
                <dt>PCSHV 2500 units</dt>
                <dd>{s.coupling === '1:1' ? fleet.units : Math.ceil(fleet.units / 2)}</dd>
              </>
            )}
          </dl>
          <p className="src">Specs: {p.source ?? 'catalogue'}</p>
        </div>
      )}
    </section>
  );
}
