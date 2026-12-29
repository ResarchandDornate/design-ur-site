/**
 * Pop-out Section view and Transformer view (20.10.26): the 2D plan of the layout where whole
 * sections, or individual step-up / auxiliary transformers, can be picked (click, Shift-click,
 * or the list), shaded dark teal, dragged, rotated or deleted. Live-linked to the designer tab.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import logo from './assets/brand/unityess-logo.png';
import CablePlan from './components/CablePlan';
import { PUBLIC } from './services/mode';
import Gate from './components/Gate';
import { sectionSummaries } from './engine/layout/sections';
import type { Item } from './engine/layout/types';
import { AUX_KW_PER_CONTAINER } from './engine/layout/packer';
import { useProject, useProjectUI } from './store/project';

const openerUnlocked = () => {
  try {
    return !!(window.opener as { __unityessUnlocked?: boolean } | null)?.__unityessUnlocked;
  } catch {
    return false;
  }
};

const isTrf = (i: Item) => i.kind === 'transformer' || i.kind === 'aux_transformer';

export default function PlanApp({ mode }: { mode: 'sections' | 'transformers' }) {
  const s = useProjectUI();
  const items = useProject((x) => x.items);
  const canUndo = useProject((x) => x.past.length > 0);
  const canRedo = useProject((x) => x.future.length > 0);
  const [unlocked, setUnlocked] = useState(() => PUBLIC || openerUnlocked());
  const [picked, setPicked] = useState<Set<string>>(new Set()); // section numbers ("3") or transformer ids
  // drag preview: the picked items move locally and are committed to the shared store once, on release
  const [offset, setOffset] = useState<[number, number] | null>(null);
  const acc = useRef<[number, number]>([0, 0]);
  const title = mode === 'sections' ? 'Section view' : 'Transformer view';
  useEffect(() => {
    document.title = `${title} · UnitySYST`;
  }, [title]);
  const sections = useMemo(() => sectionSummaries(items), [items]);
  const trfs = items.filter((i) => i.kind === 'transformer');
  const auxs = items.filter((i) => i.kind === 'aux_transformer');
  // drop picks whose items were deleted (here or in another tab)
  useEffect(() => {
    const alive = new Set(mode === 'sections' ? sections.map((x) => String(x.n)) : items.filter(isTrf).map((i) => i.id));
    if ([...picked].some((p) => !alive.has(p))) setPicked(new Set([...picked].filter((p) => alive.has(p))));
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const ids = useMemo(() => {
    if (mode === 'sections') return new Set(items.filter((i) => i.section && picked.has(String(i.section))).map((i) => i.id));
    return new Set([...picked]);
  }, [items, picked, mode]);

  if (!unlocked) return <Gate onUnlock={() => setUnlocked(true)} />;

  const toggle = (key: string, add: boolean) => {
    const next = new Set(add ? picked : []);
    if (add && picked.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  };
  const pick = (it: Item | null, sec: number | null, shift: boolean) => {
    if (mode === 'sections') {
      if (sec) toggle(String(sec), shift);
      else if (!shift) setPicked(new Set());
    } else if (it && isTrf(it)) toggle(it.id, shift);
    else if (!shift) setPicked(new Set());
  };
  const onMove = (dx: number, dy: number) => {
    acc.current = [acc.current[0] + dx, acc.current[1] + dy];
    setOffset([...acc.current]);
  };
  const onMoveEnd = () => {
    const [x, y] = acc.current;
    acc.current = [0, 0];
    setOffset(null);
    if (Math.hypot(x, y) > 0.01) useProject.getState().moveIds([...ids], x, y);
  };
  const shown = offset ? items.map((i) => (ids.has(i.id) ? { ...i, cx: i.cx + offset[0], cy: i.cy + offset[1] } : i)) : items;
  const rotate = (deg: number) => {
    const st = useProject.getState();
    st.selectMany([...ids]);
    st.rotateSelection(deg);
    st.select(null);
  };
  const del = () => {
    if (!ids.size) return;
    useProject.getState().deleteIds([...ids]);
    setPicked(new Set());
  };
  const allKeys = mode === 'sections' ? sections.map((x) => String(x.n)) : items.filter(isTrf).map((i) => i.id);

  return (
    <div className="inputs light cablesapp">
      <header className="ihead">
        <img src={logo} alt="UnityESS" />
        <div>
          <h1>UnitySYST · {title}</h1>
          <span>
            {s.projectName || 'Untitled site'} · live from the designer tab · click to pick, Shift-click to add, drag to move
          </span>
        </div>
        <button onClick={s.undo} disabled={!canUndo}>
          Undo
        </button>
        <button onClick={s.redo} disabled={!canRedo}>
          Redo
        </button>
        <button className="primary" onClick={() => window.close()}>
          Close
        </button>
      </header>
      <div className="ctool">
        <span className="ctlabel">{picked.size ? `${picked.size} selected` : 'Nothing selected'}</span>
        <button onClick={() => setPicked(new Set(allKeys))}>Select all</button>
        <button onClick={() => setPicked(new Set())} disabled={!picked.size}>
          Clear
        </button>
        <button onClick={() => rotate(-90)} disabled={!picked.size}>
          Rotate 90° left
        </button>
        <button onClick={() => rotate(90)} disabled={!picked.size}>
          Rotate 90° right
        </button>
        <button className="danger" onClick={del} disabled={!picked.size}>
          Delete selected
        </button>
      </div>
      <div className="cbody">
        {items.length ? (
          <CablePlan
            items={shown}
            runs={[]}
            open={[]}
            show={{ dc: false, lvac: false, aux: false }}
            showSections
            selected={null}
            onSelect={() => {}}
            pick={pick}
            highlight={ids}
            onMoveStart={() => {
              acc.current = [0, 0];
              useProject.getState().checkpoint();
            }}
            onMove={onMove}
            onMoveEnd={onMoveEnd}
          />
        ) : (
          <p className="hint cempty">Generate a layout in the designer tab first.</p>
        )}
        <aside className="cside">
          {mode === 'sections' ? (
            <section className="panel">
              <h2>
                <span className="step">▦</span>Sections
              </h2>
              <p className="hint">{sectionMix(sections)}</p>
              <table className="sections picktab">
                <thead>
                  <tr>
                    <th />
                    <th>Section</th>
                    <th>Units</th>
                    <th>MWh</th>
                    <th>MW</th>
                    <th>MVA</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map((x) => (
                    <tr key={x.n} className={picked.has(String(x.n)) ? 'on' : ''} onClick={() => toggle(String(x.n), true)}>
                      <td>
                        <input type="checkbox" readOnly checked={picked.has(String(x.n))} />
                      </td>
                      <td>S{x.n}</td>
                      <td>{x.batteries}</td>
                      <td>{x.energyMwh.toFixed(2)}</td>
                      <td>{x.powerMw.toFixed(1)}</td>
                      <td>{x.mva ? x.mva.toFixed(1) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : (
            <>
              <section className="panel">
                <h2>
                  <span className="step">⚡</span>Step-up transformers
                </h2>
                <p className="hint">{ratingMix(trfs.map((t) => `${t.mva} MVA`))}</p>
                <TrfTable list={trfs} picked={picked} toggle={toggle} unit={(t) => `${t.mva} MVA`} extra={(t) => `${t.serves?.length ?? 0} PCS`} />
              </section>
              <section className="panel">
                <h2>
                  <span className="step">⚡</span>Auxiliary transformers
                </h2>
                <p className="hint">{ratingMix(auxs.map((a) => `${(a.serves?.length ?? 0) * AUX_KW_PER_CONTAINER} kW`))}</p>
                <TrfTable list={auxs} picked={picked} toggle={toggle} unit={(a) => `${(a.serves?.length ?? 0) * AUX_KW_PER_CONTAINER} kW`} extra={(a) => `${a.serves?.length ?? 0} containers`} />
              </section>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function TrfTable({ list, picked, toggle, unit, extra }: { list: Item[]; picked: Set<string>; toggle: (k: string, add: boolean) => void; unit: (i: Item) => string; extra: (i: Item) => string }) {
  return (
    <table className="sections picktab">
      <thead>
        <tr>
          <th />
          <th>ID</th>
          <th>Section</th>
          <th>Rating</th>
          <th>Serves</th>
        </tr>
      </thead>
      <tbody>
        {list.map((t) => (
          <tr key={t.id} className={picked.has(t.id) ? 'on' : ''} onClick={() => toggle(t.id, true)}>
            <td>
              <input type="checkbox" readOnly checked={picked.has(t.id)} />
            </td>
            <td>{t.id}</td>
            <td>{t.section ? `S${t.section}` : '—'}</td>
            <td>{unit(t)}</td>
            <td>{extra(t)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "9 sections: 7 of 7 containers, 2 of 4" */
export function sectionMix(sections: { batteries: number }[]): string {
  if (!sections.length) return 'No sections yet.';
  const by = new Map<number, number>();
  for (const x of sections) by.set(x.batteries, (by.get(x.batteries) ?? 0) + 1);
  const parts = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([n, c]) => `${c} × ${n} container${n > 1 ? 's' : ''}`);
  return `${sections.length} section${sections.length > 1 ? 's' : ''}: ${parts.join(', ')}`;
}

/** "7 × 21.9 MVA, 2 × 12.5 MVA" */
export function ratingMix(labels: string[]): string {
  if (!labels.length) return 'None in this layout.';
  const by = new Map<string, number>();
  for (const l of labels) by.set(l, (by.get(l) ?? 0) + 1);
  return `${labels.length} in total: ${[...by.entries()].map(([l, c]) => `${c} × ${l}`).join(', ')}`;
}
