import { useEffect, useState } from 'react';
import { HOLD_MS, SLIDES } from './Gate';

/** The Gate's plot-to-report slideshow on its own, for the public New project screen. */
export default function Showcase() {
  const [k, setK] = useState(0);
  const [seen, setSeen] = useState<number[]>([0, 1]); // fetch the current and next slide only
  useEffect(() => {
    const next = (k + 1) % SLIDES.length;
    setSeen((v) => (v.includes(k) && v.includes(next) ? v : [...new Set([...v, k, next])]));
    const t = setTimeout(() => setK((x) => (x + 1) % SLIDES.length), HOLD_MS);
    return () => clearTimeout(t);
  }, [k]);
  const base = import.meta.env.BASE_URL;
  return (
    <section className="login-show" aria-label="How the Site Designer works">
      {SLIDES.map((s, i) => (
        <div key={s.src} className={`login-slide${i === k ? ' on' : ''}${s.paper ? ' paper' : ''}`}>
          {seen.includes(i) && <img src={`${base}${s.src.replace(/\.jpg$/, '.webp')}`} alt="" decoding="async" />}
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
          <button key={s.src} type="button" className={i === k ? 'on' : i < k ? 'done' : ''} onClick={() => setK(i)} aria-label={s.title}>
            <i style={{ animationDuration: `${HOLD_MS}ms` }} />
          </button>
        ))}
      </div>
    </section>
  );
}
