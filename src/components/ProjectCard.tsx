/**
 * Project card (18.12.26, after RE STACK): the first thing a user sets. Which UnityESS family the
 * site uses, and how it is sized: fill a drawn plot, or place a target number of batteries / MWh /
 * MW (with or without a plot).
 */
import { useState } from 'react';
import { batteriesOf, product, type Family } from '../data/catalog';
import { fromLocal } from '../engine/geo';
import { RTE, dodOf, sizeFleet, usableFactor, type Basis } from '../engine/sizing';
import { CONNECTION_LABEL, isAqua4, type Connection } from '../engine/layout/aqua';
import { applyFixedCapacity, useSizing } from '../store/derived';
import { useProject, useProjectUI } from '../store/project';
import { fmtMwh } from './format';
import { openTab } from '../services/tabs';

const FAMILY_CARDS: { f: Family; title: string; sub: string; soon?: boolean }[] = [
  { f: 'Ultima', title: 'Ultima', sub: 'Utility · 20 ft container' },
  { f: 'Aqua', title: 'Aqua', sub: 'C&I · liquid-cooled cabinet' },
  { f: 'Aura', title: 'Aura', sub: 'C&I · air-cooled cabinet', soon: true },
];

export default function ProjectCard({ onNew }: { onNew: () => void }) {
  const s = useProjectUI();
  const { product: p, fleet } = useSizing();
  const laidOut = useProject((x) => x.items.some((i) => i.generated));
  return (
    <section className="panel projcard">
      <h2>Project</h2>
      <div className="projline">
        <b>{s.projectName || 'Untitled site'}</b>
        {s.customer && <span> · {s.customer}</span>}
      </div>
      {s.contact && (
        <p className="contactline">
          Started by {s.contact.name} · {s.contact.phone} · {s.contact.email}
        </p>
      )}

      <span className="sublabel">Product</span>
      <div className="famtiles">
        {FAMILY_CARDS.map((c) => (
          <button
            key={c.f}
            className={`famtile${s.family === c.f ? ' on' : ''}`}
            disabled={c.soon}
            title={c.soon ? 'Aura site design is coming next' : `Design with UnityESS ${c.title}`}
            onClick={() => s.setFamily(c.f)}
          >
            <b>{c.title}</b>
            <span>{c.soon ? 'Coming soon' : c.sub}</span>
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
      {p.kind === 'container20' && (
        <div className="seg small">
          <button className={s.coupling === '1:1' ? 'on' : ''} onClick={() => s.set({ coupling: '1:1' })}>
            1 : 1 PCS · 2 h
          </button>
          <button className={s.coupling === '2:1' ? 'on' : ''} onClick={() => s.set({ coupling: '2:1' })}>
            2 : 1 PCS · 4 h
          </button>
        </div>
      )}

      {isAqua4(p.key) && (
        <>
          <span className="sublabel">Grid connection</span>
          <div className="seg small">
            {(['lt', '11', '33'] as Connection[]).map((c) => (
              <button key={c} className={s.connection === c ? 'on' : ''} onClick={() => s.set({ connection: c })}>
                {CONNECTION_LABEL[c]}
              </button>
            ))}
          </div>
          {s.connection !== 'lt' && <p className="hint">Each step-up transformer is the next standard rating at or above 1.25 × the kW it serves, up to 2500 kVA, and follows the cabinet count.</p>}
        </>
      )}

      <span className="sublabel">How do you want to size it?</span>
      <div className="famtiles two">
        <button className={`famtile${s.sizeBy === 'plot' ? ' on' : ''}`} onClick={() => s.set({ sizeBy: 'plot' })}>
          <b>Fill my plot</b>
          <span>Draw the boundary; as many units as fit</span>
        </button>
        <button className={`famtile${s.sizeBy === 'target' ? ' on' : ''}`} onClick={() => s.set({ sizeBy: 'target' })}>
          <b>Size to a target</b>
          <span>Batteries, MWh or MW you need</span>
        </button>
      </div>
      {s.sizeBy === 'target' ? (
        <TargetBox />
      ) : (
        <p className="hint">Open the Site card, find the location and draw the plot. The layout fills it as soon as the boundary closes.</p>
      )}

      {fleet && laidOut && (
        <dl className="stats">
          <dt>Sized for</dt>
          <dd>
            {fleet.units} × {p.label.replace('UnityESS ', '')} · {fmtMwh(s.requiredMwh)} {s.basis}
          </dd>
        </dl>
      )}
      <div className="row">
        <button onClick={onNew}>+ New project</button>
        <button onClick={() => openTab('inputs')}>All inputs ↗</button>
      </div>
    </section>
  );
}

/** Target: batteries, or MWh (and optionally MW). Lays out on the drawn plot, or on a square
 *  plot at the map centre when no plot is drawn yet. */
function TargetBox() {
  const s = useProjectUI();
  const [count, setCount] = useState('');
  const [mwh, setMwh] = useState('');
  const [mw, setMw] = useState('');
  const [basis, setBasis] = useState<Basis>(s.basis);
  const [msg, setMsg] = useState<string | null>(null);
  const p = product(s.skuKey);
  const per = (p.energy_mwh ?? 0) * usableFactor(basis, p);
  const n = Math.floor(Number(count));
  // a battery count is turned into the MWh that sizes exactly that many units
  const need = n > 0 ? n * per * 0.9999 : Number(mwh);
  const power = mw === '' ? null : Number(mw);
  let units = 0;
  try {
    if (need > 0) units = sizeFleet(p, { requiredMwh: need, basis, powerMw: power }, s.coupling).units;
  } catch {
    units = 0;
  }
  const unitWord = p.kind === 'container20' ? 'containers' : 'cabinets';

  function layOut() {
    setMsg(null);
    const st = useProject.getState();
    if (!st.boundaryClosed) {
      // no plot yet: a generous square at the map centre, grown until the target fits
      const c = st.view.center;
      const perUnitM2 = p.kind === 'container20' ? 140 : 18;
      let half = Math.sqrt(units * perUnitM2 * 1.3) / 2 + st.rules.boundary_setback_m + 12;
      for (let k = 0; k < 8; k++) {
        const ring = [[-half, -half], [half, -half], [half, half], [-half, half]].map((q) => fromLocal(q as [number, number], c));
        useProject.getState().set({ boundary: ring, boundaryClosed: true, origin: null });
        const err = applyFixedCapacity(need, power, basis);
        if (!err && useProject.getState().items.filter((i) => i.generated && i.kind === 'battery').length >= units) {
          useProject.getState().fly(c, 17);
          setMsg('No plot was drawn, so a square plot was placed at the map centre. Draw your real boundary on the Site card to check the fit.');
          return;
        }
        half *= 1.25;
      }
      setMsg('Could not fit this target on a square plot. Try a smaller target or draw the plot.');
      return;
    }
    setMsg(applyFixedCapacity(need, power, basis));
  }

  return (
    <div className="plotmax fixedcap">
      <div className="row three">
        <label className="field">
          Batteries
          <input type="number" min={0} step={1} value={count} placeholder="e.g. 8" onChange={(e) => (setCount(e.target.value), setMsg(null))} />
        </label>
        <label className="field">
          Energy (MWh)
          <input
            type="number" min={0} step={0.1} disabled={n > 0}
            value={n > 0 ? (n * (p.energy_mwh ?? 0)).toFixed(2) : mwh}
            placeholder="e.g. 20"
            onChange={(e) => (setMwh(e.target.value), setMsg(null))}
          />
        </label>
        <label className="field">
          Power (MW)
          <input type="number" min={0} step={0.1} value={mw} placeholder="optional" onChange={(e) => (setMw(e.target.value), setMsg(null))} />
        </label>
      </div>
      {n > 0 && <p className="hint">Energy shown is nameplate for {n} {unitWord}.</p>}
      {!(n > 0) && (
        <div className="seg small">
          <button className={basis === 'delivered' ? 'on' : ''} onClick={() => setBasis('delivered')}>
            Delivered (× {dodOf(p)} × {RTE})
          </button>
          <button className={basis === 'nameplate' ? 'on' : ''} onClick={() => setBasis('nameplate')}>
            Nameplate
          </button>
        </div>
      )}
      <button className="primary" disabled={!units} onClick={layOut}>
        {units ? `Lay out ${units} × ${p.label.replace('UnityESS ', '')}` : 'Enter a target'}
      </button>
      {!s.boundaryClosed && units > 0 && <p className="hint">No plot drawn yet: the units go on a square plot at the map centre.</p>}
      {msg && <p className="hint warn">{msg}</p>}
    </div>
  );
}
