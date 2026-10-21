import { useState } from 'react';
import { PRESETS, RULE_DEFS } from '../data/rules';
import { useProjectUI } from '../store/project';

export default function RulesPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const s = useProjectUI();
  const [open, setOpen] = useState(defaultOpen);
  const preset = PRESETS.find((p) => p.id === s.presetId);
  return (
    <section className="panel">
      <h2 className="toggle" onClick={() => setOpen(!open)}>
        <span className="step">⚙</span>Spacing rules <em>{preset ? preset.label : 'Custom'}</em>
        <span className="chev">{open ? '▾' : '▸'}</span>
      </h2>
      {open && (
        <>
          <div className="seg small">
            {PRESETS.map((p) => (
              <button key={p.id} className={s.presetId === p.id ? 'on' : ''} onClick={() => s.applyPreset(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="hint">{preset?.note ?? 'Edited values. Pick a preset to reset.'}</p>
          <table className="rules">
            <tbody>
              {RULE_DEFS.map((d) => (
                <tr key={d.key} title={d.source}>
                  <td>
                    {d.label}
                    {!d.confirmed && <span className="badge">placeholder</span>}
                  </td>
                  <td>
                    <input
                      type="number" step={0.1} min={0} value={s.rules[d.key]}
                      onChange={(e) => s.setRule(d.key, Number(e.target.value))}
                    />
                  </td>
                  <td className="unit">{d.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">Hover a row to see its source. All values are screening only; the fire design and AHJ decide.</p>
        </>
      )}
    </section>
  );
}
