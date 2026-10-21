import { useEffect, useRef } from 'react';
import { solveTwoPoint } from '../engine/georef';
import { loadPhoto, normaliseImage, savePhoto } from '../services/photoStore';
import { useProject, useProjectUI } from '../store/project';
import { nf } from './format';

export default function PhotoPanel() {
  const s = useProjectUI();
  const file = useRef<HTMLInputElement>(null);

  // Restore the photo from IndexedDB after a reload.
  useEffect(() => {
    if (!useProject.getState().photo || useProject.getState().photoUrl) return;
    loadPhoto().then((b) => {
      if (b) useProject.getState().set({ photoUrl: URL.createObjectURL(b) });
      else useProject.getState().set({ photo: null });
    });
  }, []);

  // Two pairs picked → solve the placement.
  useEffect(() => {
    const { photo, calibPx, calibGeo } = s;
    if (!photo || calibPx.length < 2 || calibGeo.length < 2) return;
    try {
      const placement = solveTwoPoint(
        { px: calibPx[0]!, geo: calibGeo[0]! },
        { px: calibPx[1]!, geo: calibGeo[1]! },
        photo.w,
        photo.h,
      );
      s.set({ photo: { ...photo, placement, visible: true }, calibPx: [], calibGeo: [] });
    } catch (e) {
      alert((e as Error).message);
      s.set({ calibPx: [], calibGeo: [] });
    }
  }, [s.calibGeo.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onFile(f: File | undefined) {
    if (!f) return;
    const { blob, w, h } = await normaliseImage(f);
    await savePhoto(blob);
    if (s.photoUrl) URL.revokeObjectURL(s.photoUrl);
    s.set({
      photo: { name: f.name, w, h, placement: null, opacity: 0.75, visible: true },
      photoUrl: URL.createObjectURL(blob),
    });
    s.startCalibration();
  }

  function remove() {
    if (s.photoUrl) URL.revokeObjectURL(s.photoUrl);
    savePhoto(null);
    s.set({ photo: null, photoUrl: null, mode: 'idle', calibPx: [], calibGeo: [] });
  }

  const p = s.photo;
  const pl = p?.placement;
  const setPl = (patch: Partial<NonNullable<typeof pl>>) => p && pl && s.set({ photo: { ...p, placement: { ...pl, ...patch } } });

  return (
    <section className="panel">
      <h2>
        <span className="step">2</span>Site photo <em>optional</em>
      </h2>
      <p className="hint">
        A drone orthophoto or a top-down Google Maps screenshot. It is pinned to the map with two points you can
        recognise in both, such as building corners, road junctions or fence posts.
      </p>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {!p ? (
        <button onClick={() => file.current?.click()}>Upload photo…</button>
      ) : (
        <>
          <div className="row">
            <span className="file" title={p.name}>
              {p.name}
            </span>
            <button onClick={s.startCalibration}>{pl ? 'Re-align' : 'Align'}</button>
            <button onClick={remove}>Remove</button>
          </div>
          {pl && (
            <>
              <label className="slider">
                Opacity
                <input
                  type="range" min={0} max={1} step={0.05} value={p.opacity}
                  onChange={(e) => s.set({ photo: { ...p, opacity: Number(e.target.value) } })}
                />
              </label>
              <label className="slider">
                Rotate {nf(pl.rotationDeg, 1)}°
                <input
                  type="range" min={-180} max={180} step={0.1} value={pl.rotationDeg}
                  onChange={(e) => setPl({ rotationDeg: Number(e.target.value) })}
                />
              </label>
              <label className="slider">
                Scale {nf(pl.metresPerPx * 100, 1)} cm/px
                <input
                  type="range" min={Math.log(0.01)} max={Math.log(5)} step={0.001} value={Math.log(pl.metresPerPx)}
                  onChange={(e) => setPl({ metresPerPx: Math.exp(Number(e.target.value)) })}
                />
              </label>
              <label className="check">
                <input type="checkbox" checked={p.visible} onChange={(e) => s.set({ photo: { ...p, visible: e.target.checked } })} />
                Show photo
              </label>
              <p className="hint">
                Photo covers ≈ {nf(p.w * pl.metresPerPx)} × {nf(p.h * pl.metresPerPx)} m. Check that against a known
                length (a building or the plot) before drawing on it.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
