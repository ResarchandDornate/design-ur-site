import { useEffect, useRef, useState } from 'react';
import { parseLatLon, type LngLat } from '../engine/geo';
import { applyPlotMaximum, plotMaximum, useSite, type PlotMax } from '../store/derived';
import { PATTERN_LABEL } from '../engine/layout/blocks';
import { product } from '../data/catalog';
import { useProject } from '../store/project';
import { useProjectUI } from '../store/project';
import { fmtArea, fmtM } from './format';

interface Hit {
  display_name: string;
  lat: string;
  lon: string;
}

export default function SitePanel() {
  const s = useProjectUI();
  const site = useSite();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function search() {
    setErr(null);
    setHits([]);
    const ll = parseLatLon(q);
    if (ll) return s.fly(ll, 18);
    if (!q.trim()) return;
    setBusy(true);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
      const data = (await res.json()) as Hit[];
      if (!data.length) setErr('No match. Try a nearby town, or paste "lat, lon" from Google Maps.');
      else {
        // Jump to the best match straight away; keep the rest as alternatives.
        go(data[0]!);
        setHits(data.slice(1));
      }
    } catch {
      setErr('Search is unavailable. Paste "lat, lon" from Google Maps instead.');
    } finally {
      setBusy(false);
    }
  }

  function go(h: Hit) {
    const p: LngLat = [Number(h.lon), Number(h.lat)];
    s.fly(p, 16);
    setHits([]);
  }

  const drawing = s.mode === 'draw';

  // Plot maximum: recomputed whenever the plot or the rules change. The first time a boundary is
  // closed on an empty project, the layout is sized to it straight away (Aditya, 15.10.26).
  const [max, setMax] = useState<PlotMax | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);
  const [maxErr, setMaxErr] = useState<string | null>(null);
  const wasClosed = useRef(s.boundaryClosed);
  const manualKey = useProject((x) => JSON.stringify(x.items.filter((i) => !i.generated && ['zone', 'building', 'substation', 'parking'].includes(i.kind)).map((i) => [i.cx, i.cy, i.l, i.w, i.rot, i.offset])));
  useEffect(() => {
    const justClosed = s.boundaryClosed && !wasClosed.current;
    wasClosed.current = s.boundaryClosed;
    if (!s.boundaryClosed) {
      setMax(null);
      return;
    }
    setMaxBusy(true);
    const t = setTimeout(() => {
      const m = plotMaximum();
      setMax(m);
      setMaxBusy(false);
      if (m && justClosed && useProject.getState().sizeBy === 'plot' && !useProject.getState().items.some((i) => i.generated)) setMaxErr(applyPlotMaximum(m));
    }, 60);
    return () => clearTimeout(t);
  }, [s.boundary, s.boundaryClosed, s.rules, s.coupling, s.spacing, s.trf, s.skuKey, s.aquaTopo, s.connection, manualKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="panel">
      <h2>
        Site
      </h2>
      <div className="row">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && search()}
          placeholder="Address, village, or 28.5355, 77.2910"
        />
        <button onClick={search} disabled={busy}>
          {busy ? '…' : 'Go'}
        </button>
      </div>
      {err && <p className="hint warn">{err}</p>}
      {hits.length > 0 && <p className="hint">Not the right place? Other matches:</p>}
      {hits.length > 0 && (
        <ul className="hits">
          {hits.map((h) => (
            <li key={h.lat + h.lon}>
              <button className="link" onClick={() => go(h)}>
                {h.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="seg">
        {(['satellite', 'streets'] as const).map((b) => (
          <button key={b} className={s.basemap === b ? 'on' : ''} onClick={() => s.set({ basemap: b })}>
            {b === 'satellite' ? 'Satellite' : 'Streets'}
          </button>
        ))}
      </div>

      <div className="row">
        {!drawing ? (
          <button
            className="primary"
            onClick={() => {
              if (s.boundaryClosed) s.clearBoundary();
              s.set({ mode: 'draw' });
            }}
          >
            {s.boundaryClosed ? 'Redraw boundary' : 'Draw plot boundary'}
          </button>
        ) : (
          <button className="primary" onClick={s.closeBoundary} disabled={s.boundary.length < 3}>
            Finish ({s.boundary.length} pts)
          </button>
        )}
        {s.boundary.length > 0 && (
          <button
            onClick={() => {
              s.clearBoundary();
              s.set({ mode: 'idle' });
            }}
          >
            Clear
          </button>
        )}
      </div>
      {drawing && (
        <p className="hint">
          Click the corners on the map. Finish with a double-click, Enter, or a click on the first corner.
          Backspace undoes the last point, Esc cancels.
        </p>
      )}
      {site.closed && (
        <dl className="stats">
          <dt>Plot area</dt>
          <dd>{fmtArea(site.areaM2)}</dd>
          <dt>Perimeter</dt>
          <dd>{fmtM(site.perimeterM)}</dd>
          <dt>Usable (after {s.rules.boundary_setback_m} m setback)</dt>
          <dd className="amber">{fmtArea(site.usableM2)}</dd>
        </dl>
      )}
      {site.closed && s.sizeBy === 'plot' && (
        <div className="plotmax">
          <div className="pm-head">Maximum for this plot</div>
          {maxBusy ? (
            <p className="hint">Working out how many {product(s.skuKey).family === 'Ultima' ? 'Ultima containers' : 'cabinets'} fit…</p>
          ) : max && max.n > 0 ? (
            <>
              <div className="pm-big">
                {max.capped ? '≥ ' : ''}
                {max.n} × {product(max.product).label.replace('UnityESS ', '')}
              </div>
              <dl className="stats">
                <dt>Installed (nameplate)</dt>
                <dd>{max.nameplateMwh.toFixed(2)} MWh</dd>
                <dt>Delivered per cycle</dt>
                <dd>{max.deliveredMwh.toFixed(2)} MWh</dd>
                {max.pattern && max.pattern !== 'aqua-rows' && (
                  <>
                    <dt>Arrangement</dt>
                    <dd>{PATTERN_LABEL[max.pattern].split(' · ').slice(1).join(' · ')}</dd>
                  </>
                )}
              </dl>
              <button className="primary" onClick={() => setMaxErr(applyPlotMaximum(max))}>
                Fill the plot ({max.n} {product(max.product).kind === 'cabinet' ? 'cabinets' : 'containers'})
              </button>
              {max.alt && (
                <>
                  <button onClick={() => setMaxErr(applyPlotMaximum({ ...max.alt!, product: max.product }))}>
                    Absolute maximum: {max.alt.n} in plain rows
                  </button>
                  <p className="hint">
                    Plain rows hold {max.alt.n - max.n} more, but their transformers sit outside the block, so LV cables are longer and sections less tidy.
                  </p>
                </>
              )}
              <p className="hint">
                {product(max.product).kind === 'cabinet'
                  ? 'Uses the arrangement chosen on the Layout card, every Aqua 4 clearance and any substation / building / zone you added.'
                  : `Every spacing rule, the ${s.coupling} PCS coupling, the perimeter road and any substation / building / zone you added are respected.`}
                {max.capped ? ' The search stops at 400 containers.' : ''}
              </p>
            </>
          ) : max ? (
            <p className="hint warn">No Ultima container fits inside the usable area.</p>
          ) : null}
          {maxErr && <p className="hint warn">{maxErr}</p>}
        </div>
      )}
      {site.closed && <p className="hint">Drag the corners to adjust. Right-click a corner to delete it.</p>}
    </section>
  );
}
