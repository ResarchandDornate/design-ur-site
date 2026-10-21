/**
 * Version 2 output: cable routes on the map and the cable schedule.
 * Scope ends at the transformer LV winding; HV sides are open points to the substation.
 */
import { useMemo } from 'react';
import { CABLE_COLOR, CABLE_LABEL, ROUTE_LABEL, cableTotals, scheduleCsv } from '../engine/cables';
import { useCables } from '../store/derived';
import { useProjectUI } from '../store/project';
import { nf } from './format';

export default function CablesPanel({ summary = false, onOpen }: { summary?: boolean; onOpen?: () => void }) {
  const s = useProjectUI();
  const { runs, open } = useCables();
  const totals = useMemo(() => cableTotals(runs), [runs]);
  const bySection = useMemo(() => {
    const m = new Map<number, { dc: number; lvac: number; aux: number }>();
    for (const r of runs) {
      if (!r.section) continue;
      const e = m.get(r.section) ?? { dc: 0, lvac: 0, aux: 0 };
      if (r.kind === 'dc') e.dc += r.totalM;
      else if (r.kind === 'lvac') e.lvac += r.totalM;
      else e.aux += r.totalM;
      m.set(r.section, e);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [runs]);
  if (!runs.length) return null;

  function download() {
    const blob = new Blob([scheduleCsv(runs, s.cable.slack)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(s.projectName || 'site').replace(/[^\w.-]+/g, '_')}.cable-schedule.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section className="panel">
      <h2>
        <span className="step">⌁</span>Cables <em>version 2</em>
      </h2>
      {summary && (
        <div className="row">
          <button className="primary" onClick={onOpen}>
            Open cable layout ↗
          </button>
          <span className="hint" style={{ margin: 0 }}>
            Route style: {ROUTE_LABEL[s.cable.route]}
          </span>
        </div>
      )}
      <table className="sections cabletab">
        <thead>
          <tr>
            <th>Cable</th>
            <th>Routes</th>
            <th>Route m</th>
            <th>× {s.cable.slack}</th>
            <th>Cores</th>
            <th>Total m</th>
          </tr>
        </thead>
        <tbody>
          {totals.map((t) => (
            <tr key={t.kind} title={t.spec}>
              <td>
                <span className="cw" style={{ background: CABLE_COLOR[t.kind] }} />
                {CABLE_LABEL[t.kind].split(' · ')[0]}
                <div className="spec">{t.spec}</div>
              </td>
              <td>{t.count}</td>
              <td>{nf(Math.round(t.routeM))}</td>
              <td>{nf(Math.round(t.lengthM))}</td>
              <td>{t.cores}</td>
              <td>
                <b>{nf(Math.round(t.totalM))}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Total m = route × {s.cable.slack} × single-core cables on the route (DC: 2 poles × {s.cable.dc.runs} run
        {s.cable.dc.runs > 1 ? 's' : ''}; LV AC: 3 phases × {s.cable.ac.runs} run{s.cable.ac.runs > 1 ? 's' : ''}). Each
        cable leaves its equipment from the facing side; route style: {ROUTE_LABEL[s.cable.route]}.
      </p>
      {!summary && bySection.length > 0 && (
        <>
          <div className="subhead">Total cable length by section (m)</div>
          <table className="sections">
            <thead>
              <tr>
                <th>Section</th>
                <th>DC</th>
                <th>LV AC</th>
                <th>Aux</th>
              </tr>
            </thead>
            <tbody>
              {bySection.map(([n, e]) => (
                <tr key={n}>
                  <td>S{n}</td>
                  <td>{nf(Math.round(e.dc))}</td>
                  <td>{nf(Math.round(e.lvac))}</td>
                  <td>{nf(Math.round(e.aux))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="row">
        <button className="primary" onClick={download}>
          Download cable schedule (CSV)
        </button>
      </div>
      {open.length > 0 && (
        <p className="hint">
          ○ {open.length} open point{open.length > 1 ? 's' : ''} at the transformer HV side{open.length > 1 ? 's' : ''} → substation. MV cabling is out of
          scope for now.
        </p>
      )}
      <p className="hint">Conductor, size and runs are set in Inputs → Cables.</p>
    </section>
  );
}
