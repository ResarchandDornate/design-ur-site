import { useEffect, useMemo, useRef, useState } from 'react';
import { PATTERN_LABEL } from '../engine/layout/blocks';
import type { PatternId } from '../engine/layout/types';
import { UNIT_MW, unitCap } from '../engine/layout/transformers';
import { product } from '../data/catalog';
import { generateLayouts, useChecks, useSettledItems } from '../store/derived';
import { sectionSummaries } from '../engine/layout/sections';
import { useProject, useProjectUI } from '../store/project';
import { ratingMix, sectionMix } from '../PlanApp';
import { AUX_KW_PER_CONTAINER } from '../engine/layout/packer';
import { openTab } from '../services/tabs';
import { fmtArea, nf } from './format';
import AquaLayout from './AquaLayout';
import { isAqua4 } from '../engine/layout/aqua';

export default function LayoutPanel() {
  const s = useProjectUI();
  const items = useSettledItems();
  const options = useProject((x) => x.options);
  const findings = useChecks();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [spin, setSpin] = useState(5);

  function run(keep = false) {
    setErr(null);
    setBusy(true);
    // let the button repaint before the (synchronous) search
    setTimeout(() => {
      const r = generateLayouts();
      setBusy(false);
      if (r.error) setErr(r.error);
      useProject.getState().setOptions(r.options, r.origin, keep ? useProject.getState().optionId : null);
    }, 30);
  }

  // Inputs (edited here or in the Inputs tab) re-run the layout and keep the chosen arrangement.
  const p = product(s.skuKey);
  const inputsKey = JSON.stringify([s.skuKey, s.requiredMwh, s.powerMw, s.basis, s.coupling, s.groupSize, s.spacing, s.trf, s.rules, s.aquaTopo, s.connection]);
  const lastKey = useRef(inputsKey);
  useEffect(() => {
    if (lastKey.current === inputsKey) return;
    lastKey.current = inputsKey;
    if (!useProject.getState().items.some((i) => i.generated)) return;
    const t = setTimeout(() => run(true), 400); // typing a number fires several changes
    return () => clearTimeout(t);
  }, [inputsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const trfs = items.filter((i) => i.kind === 'transformer');
  const auxs = items.filter((i) => i.kind === 'aux_transformer');
  const secs = useMemo(() => sectionSummaries(items), [items]);
  const pcsN = items.filter((i) => i.kind === 'pcs').length;
  const aqua4 = isAqua4(p.key);
  const needsTrf = !aqua4 && (p.kind === 'container20' || (p.ac_v ?? 0) >= 690);

  const gen = items.filter((i) => i.generated);
  const batteries = gen.filter((i) => i.kind === 'battery').length;
  const errors = findings.filter((f) => f.level === 'error');
  const patterns = [...new Set(options.map((o) => o.pattern))] as PatternId[];
  const current = options.find((o) => o.id === s.optionId);

  return (
    <section className="panel">
      <h2>
        <span className="step">4</span>Layout
      </h2>
      <div className="row">
        <button className="primary" onClick={() => run()} disabled={busy || !s.boundaryClosed}>
          {busy ? 'Generating…' : gen.length ? 'Regenerate layouts' : 'Generate layouts'}
        </button>
        {gen.length > 0 && <button onClick={s.clearLayout}>Clear</button>}
      </div>
      {!s.boundaryClosed && <p className="hint">Draw the plot boundary first.</p>}
      {err && <p className="hint warn">{err}</p>}
      <p className="hint">
        Add an existing substation, buildings or exclusion zones first and the layout will avoid them. The block is placed
        nearest the substation (the point of connection).
      </p>

      {aqua4 && <AquaLayout />}
      {!aqua4 && patterns.map((pat) => (
        <div key={pat} className="patgroup">
          <b>{PATTERN_LABEL[pat]}</b>
          {pat.endsWith('-f2f') && <span className="badge rec">Recommended</span>}
          <div className="chips">
            {options
              .filter((o) => o.pattern === pat)
              .map((o) => (
                <button
                  key={o.id}
                  className={`chip ${s.optionId === o.id ? 'on' : ''} ${o.fits ? '' : 'nofit'}`}
                  disabled={!o.fits}
                  title={o.fits ? `${o.label}: ${nf(o.stats.footprintM2)} m² block` : 'Does not fit in the plot as one block'}
                  onClick={() => s.applyOption(o.id)}
                >
                  {o.pattern.endsWith('-f2f') || o.pattern === 'u11-plinth'
                    ? o.rows === 1 ? `${o.cols} section${o.cols > 1 ? 's' : ''} side by side` : `${o.rows} rows of sections`
                    : o.rows === 1 ? `1 × ${o.cols}` : `${o.rows} × ${o.cols}`}
                </button>
              ))}
          </div>
        </div>
      ))}
      {!aqua4 && options.length > 0 && <p className="hint">Rows × units per row. Greyed splits do not fit in the plot.</p>}

      {gen.length > 0 && (
        <>
          {secs.length > 0 && (
            <div className="overview">
              <div className="ov-head">
                <span>Sections</span>
                <button className="primary" onClick={() => openTab('sections')}>
                  Open section view ↗
                </button>
              </div>
              <p>{sectionMix(secs)}</p>
              <p className="hint">
                {secs.reduce((a, x) => a + x.batteries, 0)} containers · {secs.reduce((a, x) => a + x.energyMwh, 0).toFixed(2)} MWh nameplate ·{' '}
                {secs.reduce((a, x) => a + x.powerMw, 0).toFixed(1)} MW
              </p>
            </div>
          )}
          {needsTrf && trfs.length > 0 && (
            <div className="overview">
              <div className="ov-head">
                <span>Transformers</span>
                <button className="primary" onClick={() => openTab('transformers')}>
                  Open transformer view ↗
                </button>
              </div>
              <p>Step-up: {ratingMix(trfs.map((t) => `${t.mva} MVA`))}</p>
              {auxs.length > 0 && <p>Auxiliary: {ratingMix(auxs.map((t) => `${(t.serves?.length ?? 0) * AUX_KW_PER_CONTAINER} kW`))}</p>}
              <p className="hint">
                Each step-up transformer is sized at {s.trf.factor} × the PCS power it collects (≤ {unitCap(s.trf)} PCS, one per LV winding). Total PCS: {pcsN} × {UNIT_MW} MW ={' '}
                {(pcsN * UNIT_MW).toFixed(1)} MW.
              </p>
            </div>
          )}
          <div className="rotrow">
            <span>Rotate layout</span>
            <button onClick={() => s.rotateLayout(-90)}>⟲ 90°</button>
            <button onClick={() => s.rotateLayout(-spin)}>⟲</button>
            <input type="number" min={1} max={90} value={spin} onChange={(e) => setSpin(Math.max(1, Number(e.target.value)))} />
            <span>°</span>
            <button onClick={() => s.rotateLayout(spin)}>⟳</button>
            <button onClick={() => s.rotateLayout(90)}>⟳ 90°</button>
          </div>
          <dl className="stats">
            {current && (
              <>
                <dt>Arrangement</dt>
                <dd>{current.label.split(' · ').slice(-1)[0]}</dd>
                <dt>Block size</dt>
                <dd>{fmtArea(current.stats.footprintM2)}</dd>
              </>
            )}
            <dt>Batteries placed</dt>
            <dd>{batteries}</dd>
          </dl>
          <div className={`fit ${errors.length ? 'fit-too-small' : 'fit-fits'}`}>
            {errors.length ? `${errors.length} clearance issue${errors.length > 1 ? 's' : ''}` : 'All clearance checks pass'}
          </div>
          {findings.length > 0 && (
            <ul className="findings">
              {findings.slice(0, 40).map((f, i) => (
                <li key={i}>
                  <button className="link" onClick={() => s.select(f.ids[0] ?? null)}>
                    {f.msg}
                  </button>
                </li>
              ))}
              {findings.length > 40 && <li className="hint">… and {nf(findings.length - 40)} more</li>}
            </ul>
          )}
          <p className="hint">
            Click a block to select it and drag to move it. Drag a Section label to move the whole section. Turn on
            Select area (top left of the map) to box-select any number of units; Shift-click adds or removes one.
            Roads, substations, buildings, parking and zones show edge handles to resize.
          </p>
        </>
      )}
    </section>
  );
}
