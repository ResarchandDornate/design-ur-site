/**
 * Two-point alignment: pick A on the photo → A on the map → B on the photo → B on the map.
 */
import { useProject } from '../store/project';

const LETTER = ['A', 'B'];

export default function CalibrationOverlay() {
  const mode = useProject((s) => s.mode);
  const photo = useProject((s) => s.photo);
  const url = useProject((s) => s.photoUrl);
  const calibPx = useProject((s) => s.calibPx);
  const calibGeo = useProject((s) => s.calibGeo);
  const pick = useProject((s) => s.pickPhotoPoint);
  const set = useProject((s) => s.set);

  if (mode === 'draw') return <DrawBanner />;
  if (!photo || !url) return null;

  if (mode === 'calib-map') {
    const i = calibGeo.length;
    const px = calibPx[i]!;
    return (
      <div className="banner">
        <div className="thumb">
          <img src={url} alt="" />
          <span className="pin" style={{ left: `${(px[0] / photo.w) * 100}%`, top: `${(px[1] / photo.h) * 100}%` }}>
            {LETTER[i]}
          </span>
        </div>
        <div>
          <b>Now click point {LETTER[i]} on the map</b>
          <p>Zoom in and click the same spot you marked on the photo.</p>
        </div>
        <button onClick={() => set({ mode: 'idle', calibPx: [], calibGeo: [] })}>Cancel</button>
      </div>
    );
  }

  if (mode !== 'calib-photo') return null;
  const i = calibPx.length;
  return (
    <div className="calib">
      <div className="calib-head">
        <b>
          Step {i * 2 + 1} of 4 · click point {LETTER[i]} on the photo
        </b>
        <span>Pick a sharp, recognisable feature. Put A and B far apart, ideally at opposite corners.</span>
        <button onClick={() => set({ mode: 'idle', calibPx: [], calibGeo: [] })}>Cancel</button>
      </div>
      <div className="calib-img">
        <div className="calib-frame">
          <img
            src={url}
            alt="Site photo"
            draggable={false}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              pick([((e.clientX - r.left) / r.width) * photo.w, ((e.clientY - r.top) / r.height) * photo.h]);
            }}
          />
          {calibPx.map((px, j) => (
            <span key={j} className="pin" style={{ left: `${(px[0] / photo.w) * 100}%`, top: `${(px[1] / photo.h) * 100}%` }}>
              {LETTER[j]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DrawBanner() {
  const n = useProject((s) => s.boundary.length);
  const zoom = useProject((s) => s.view.zoom);
  const set = useProject((s) => s.set);
  const close = useProject((s) => s.closeBoundary);
  return (
    <div className="banner">
      <div>
        {zoom < 14 ? (
          <b className="amber">Zoom in to your plot first: search for the site, or scroll the map in.</b>
        ) : (
          <b>Drawing plot boundary: click each corner ({n} so far)</b>
        )}
        <p>Finish with a double-click, Enter, or a click on the first (amber) corner. Backspace undoes the last point.</p>
      </div>
      <button className="primary" onClick={close} disabled={n < 3}>
        Finish
      </button>
      <button onClick={() => set({ mode: 'idle' })}>Cancel</button>
    </div>
  );
}
