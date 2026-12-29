import { useEffect, useState, type FormEvent } from 'react';
import logo from '../assets/brand/unityess-logo-white.png';
import { checkPassword } from '../services/access';

/**
 * Password screen shown on every page load (21.10.26 redesign): a split screen. Left, the tool at
 * work: real snapshots from plot to report, cross-fading with a slow push-in. Right, the sign-in.
 * Snapshots live in public/login-*.jpg (captured from the app itself).
 * 11.11.26: right side redone in the UnityESS brochure language (deep teal, the rounded U, light type
 * with one bold word, mint dots); thermal and grid slides added.
 */
export const SLIDES: { src: string; step: string; title: string; text: string; paper?: boolean }[] = [
  { src: 'login-1-plot.jpg', step: '01', title: 'Draw your plot', text: 'Trace the boundary straight on satellite imagery.' },
  { src: 'login-2-yard3d.jpg', step: '02', title: 'Fill it with Ultima', text: 'The most containers the plot can hold, packed in sections.' },
  { src: 'login-3-closeup.jpg', step: '03', title: 'See it in 3D', text: 'PCS, transformers and roads placed to the UnityESS standard.' },
  { src: 'login-4-plan.jpg', step: '04', title: 'Shape the plan', text: 'Move, rotate or delete whole sections; buildings make room.' },
  { src: 'login-5-cables.jpg', step: '05', title: 'Route the cables', text: 'DC, LV AC and auxiliary runs with a full cable schedule.' },
  { src: 'login-7-thermal.jpg', step: '06', title: 'Run the year', text: 'Auxiliary consumption month by month, from ten years of site temperatures.' },
  { src: 'login-8-grid.jpg', step: '07', title: 'Prove the grid', text: 'Ride-through, frequency response, P–Q capability and grid screening.' },
  { src: 'login-6-report.jpg', step: '08', title: 'Download the report', text: 'Levels 1 to 3, from the layout to grid behaviour, ready to share.', paper: true },
];
export const HOLD_MS = 4200;

export default function Gate({ onUnlock }: { onUnlock: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [k, setK] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setK((x) => (x + 1) % SLIDES.length), HOLD_MS); // restarts after a manual pick
    return () => clearTimeout(t);
  }, [k]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await checkPassword(pw)) onUnlock();
    else {
      setErr('Incorrect password');
      setPw('');
    }
  };
  const base = import.meta.env.BASE_URL;
  return (
    <div className="login">
      <section className="login-show" aria-hidden="true">
        {SLIDES.map((s, i) => (
          <div key={s.src} className={`login-slide${i === k ? ' on' : ''}${s.paper ? ' paper' : ''}`}>
            <img src={`${base}${s.src}`} alt="" />
          </div>
        ))}
        <div className="login-shade" />
        <div className="login-caption" key={k}>
          <span className="login-step">{SLIDES[k]!.step}</span>
          <h2>{SLIDES[k]!.title}</h2>
          <p>{SLIDES[k]!.text}</p>
        </div>
        <div className="login-progress">
          {SLIDES.map((s, i) => (
            <button key={s.src} className={i === k ? 'on' : i < k ? 'done' : ''} onClick={() => setK(i)} tabIndex={-1}>
              <i style={{ animationDuration: `${HOLD_MS}ms` }} />
            </button>
          ))}
        </div>
      </section>
      <section className="login-side">
        <i className="login-u" aria-hidden="true" />
        <i className="login-u two" aria-hidden="true" />
        <form className="login-form" onSubmit={submit}>
          <img src={logo} alt="UnityESS" className="login-logo" />
          <p className="login-kicker">BESS site designer</p>
          <h1>
            Unity<b>SYST</b>
          </h1>
          <p className="login-lede">
            From an empty plot to a battery yard, its grid behaviour and a site report, <b>in minutes.</b>
          </p>
          <ul className="login-feats" aria-label="What it does">
            {['Layout', 'Cables', 'Thermal', 'Grid', 'Reports'].map((f, i) => (
              <li key={f} style={{ animationDelay: `${300 + i * 90}ms` }}>
                {f}
              </li>
            ))}
          </ul>
          <label className="field">
            Password
            <input type="password" autoFocus value={pw} placeholder="Enter your access password" onChange={(e) => (setPw(e.target.value), setErr(''))} />
          </label>
          {err && <p className="hint warn">{err}</p>}
          <button className="primary" type="submit" disabled={!pw}>
            Sign in <span aria-hidden="true">→</span>
          </button>
          <p className="login-foot">
            Need access? <a href="mailto:unity@ornatesolar.com">unity@ornatesolar.com</a>
          </p>
        </form>
        <p className="login-tag" aria-hidden="true">
          Built for <b>You</b>
          <em />
          Always with <b>You</b>
          <em />
          Always <b>You</b>
        </p>
      </section>
    </div>
  );
}
