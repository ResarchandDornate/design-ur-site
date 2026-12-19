/**
 * Noise card section (18.12.26, after VoltPlot): sound contours on the map and the level at the
 * nearest buildings, against the Indian ambient noise limits.
 */
import { NOISE_BANDS } from '../engine/noise';
import { useNoise } from '../services/noise';
import { useProjectUI } from '../store/project';

const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '–');
const quiet = (db: number) => !Number.isFinite(db) || db < 0.5;
const lvl = (db: number) => (quiet(db) ? '0 dB(A)' : `${f1(db)} dB(A)`);

export default function NoisePanel() {
  const s = useProjectUI();
  const n = s.noise;
  const r = useNoise();
  const set = (p: Partial<typeof n>) => s.set({ noise: { ...n, ...p } });
  const near = r.receptors.length ? r.receptors.reduce((a, b) => (b.distM < a.distM ? b : a)) : null;
  const loud = r.receptors[0] ?? null;
  const over45 = r.receptors.filter((x) => x.db > 45).length;
  return (
    <section className="panel noisepanel">
      <h2>Noise</h2>
      <div className="row">
        <button className={n.on ? 'primary' : ''} onClick={() => set({ on: !n.on })} disabled={!r.sources}>
          {n.on ? 'Hide noise map' : 'Show noise map'}
        </button>
      </div>
      {!r.sources && <p className="hint">Lay out the batteries first.</p>}
      <div className="seg small">
        <button className={n.state === 'peak' ? 'on' : ''} onClick={() => set({ state: 'peak' })}>
          Peak operation
        </button>
        <button className={n.state === 'idle' ? 'on' : ''} onClick={() => set({ state: 'idle' })}>
          Idle
        </button>
      </div>
      <div className="row two">
        <label className="field">
          Peak, dB(A) at 1 m
          <input type="number" min={0} max={120} step={1} value={n.peakDb} onChange={(e) => set({ peakDb: Number(e.target.value) })} />
        </label>
        <label className="field">
          Idle, dB(A) at 1 m
          <input type="number" min={0} max={120} step={1} value={n.idleDb} onChange={(e) => set({ idleDb: Number(e.target.value) })} />
        </label>
      </div>
      <label className="field">
        Silent beyond, m from the yard
        <input type="number" min={20} max={1000} step={5} value={n.fadeM ?? 125} onChange={(e) => set({ fadeM: Math.max(20, Number(e.target.value) || 125) })} />
      </label>

      {r.sources > 0 && (
        <dl className="stats">
          <dt>Sources</dt>
          <dd>{r.sources} (battery units and PCS) at {r.db} dB(A)</dd>
          {r.boundary && (
            <>
              <dt>Loudest point on the plot boundary</dt>
              <dd>{lvl(r.boundary.db)}</dd>
            </>
          )}
          {near && (
            <>
              <dt>Nearest building</dt>
              <dd>
                {Math.round(near.distM)} m · {lvl(near.db)}
              </dd>
            </>
          )}
          {loud && loud !== near && !quiet(loud.db) && (
            <>
              <dt>Loudest building</dt>
              <dd>
                {lvl(loud.db)} at {Math.round(loud.distM)} m
              </dd>
            </>
          )}
          {r.receptors.length > 0 && (
            <>
              <dt>Buildings above 45 dB(A)</dt>
              <dd className={over45 ? 'amber' : ''}>{over45}</dd>
            </>
          )}
        </dl>
      )}
      {n.on && r.busy && <p className="hint">Looking for buildings within {Math.round(r.radiusM)} m…</p>}
      {n.on && r.failed && <p className="hint warn">The building lookup is not available right now; the noise map still shows.</p>}
      {n.on && !r.busy && !r.failed && r.sources > 0 && !r.receptors.length && <p className="hint">No mapped buildings within {Math.round(r.radiusM)} m of the yard.</p>}

      <p className="hint">
        Each battery unit and PCS starts at the level above, 1 m away, and the map fades to 0 dB(A) at the distance set above from the yard. This is a UnityESS
        display setting for comparing layouts, not an acoustic survey; for permits, use a site noise study.
      </p>
    </section>
  );
}

/** Colour key shown on the map while the noise map is on. */
export function NoiseLegend() {
  const on = useProjectUI().noise.on;
  if (!on) return null;
  return (
    <div className="noiselegend" aria-label="Noise map key">
      <b>dB(A)</b>
      {NOISE_BANDS.map((b) => (
        <span key={b.label}>
          <i style={{ background: `rgb(${b.rgb.join(',')})` }} />
          {b.label}
        </span>
      ))}
    </div>
  );
}
