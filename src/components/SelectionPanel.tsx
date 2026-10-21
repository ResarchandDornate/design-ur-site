import { selectionIds, useProject, useProjectUI } from '../store/project';
import { useChecks, useSettledItems } from '../store/derived';

function Num({ label, value, onChange, step = 0.5 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="num">
      {label}
      <input type="number" step={step} value={Number(value.toFixed(2))} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export default function SelectionPanel() {
  const s = { ...useProjectUI(), items: useSettledItems(), selected: useProject((x) => x.selected), multi: useProject((x) => x.multi) };
  const findings = useChecks();
  const it = s.items.find((i) => i.id === s.selected);
  if (!it) return null;
  const ids = selectionIds(s.items, s.selected, s.multi);
  const many = s.multi.length > 0;
  const group = ids.size > 1;
  const chosen = s.items.filter((i) => ids.has(i.id));
  const count = (k: string) => chosen.filter((i) => i.kind === k).length;
  const gridRot = s.items.find((i) => i.generated && i.kind === 'battery')?.rot ?? null;
  const issues = findings.filter((f) => f.ids.some((x) => ids.has(x)));
  const upd = (patch: Parameters<typeof s.updateItem>[1]) => s.updateItem(it.id, patch);

  return (
    <div className="selpanel">
      <div className="selhead">
        <b>{many ? `${new Set(chosen.map((i) => i.group ?? i.id)).size} blocks / items selected` : group ? `Block ${it.group}` : it.label}</b>
        <button className="x" onClick={() => s.select(null)} aria-label="Close">
          ×
        </button>
      </div>
      {many ? (
        <p className="hint">
          {count('battery')} batteries · {count('pcs')} PCS · {count('transformer')} transformers
          {chosen.some((i) => !['battery', 'pcs', 'transformer'].includes(i.kind)) ? ' · + other items' : ''}. Drag any of them to
          move all together.
        </p>
      ) : group ? (
        <p className="hint">
          {[...ids].map((id) => s.items.find((i) => i.id === id)!.label).join(' · ')}
        </p>
      ) : (
        <>
          {!it.generated && (
            <label className="num wide">
              Name
              <input value={it.label} onChange={(e) => upd({ label: e.target.value })} />
            </label>
          )}
          <div className="nums">
            <Num label="L (m)" value={it.l} onChange={(l) => upd({ l: Math.max(0.2, l) })} />
            <Num label="W (m)" value={it.w} onChange={(w) => upd({ w: Math.max(0.2, w) })} />
            {it.kind !== 'zone' && it.kind !== 'road' && it.kind !== 'parking' && (
              <Num label="H (m)" value={it.h} onChange={(h) => upd({ h: Math.max(0, h) })} />
            )}
            {it.kind === 'zone' && <Num label="Clearance (m)" value={it.offset ?? 0} onChange={(o) => upd({ offset: Math.max(0, o) })} />}
            {it.kind === 'transformer' && (
              <Num
                label="Rating (MVA)"
                value={it.mva ?? 3}
                onChange={(m) => {
                  const mva = Math.max(0.1, m);
                  upd({ mva, label: it.label.replace(/[\d.]+ MVA/, `${mva} MVA`) });
                }}
              />
            )}
          </div>
          {it.kind === 'transformer' && it.serves && <p className="hint">Collects {it.serves.length} feeder(s).</p>}
        </>
      )}
      <div className="row">
        <button onClick={() => s.rotateSelection(-90)}>⟲ 90°</button>
        <button onClick={() => s.rotateSelection(-15)}>⟲ 15°</button>
        <button onClick={() => s.rotateSelection(15)}>⟳ 15°</button>
        <button onClick={() => s.rotateSelection(90)}>⟳ 90°</button>
      </div>
      <div className="row">
        {!many && !it.generated && gridRot !== null && Math.abs(((it.rot - gridRot) % 90 + 90) % 90) > 0.05 && (
          <button onClick={() => upd({ rot: gridRot + Math.round((it.rot - gridRot) / 90) * 90 })}>Align to layout</button>
        )}
        <button className="danger" onClick={s.deleteSelection}>
          Delete {many ? 'selection' : group ? 'block' : 'item'}
        </button>
      </div>
      {issues.length > 0 && (
        <ul className="findings">
          {issues.slice(0, 6).map((f, i) => (
            <li key={i} className="bad">
              {f.msg}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
