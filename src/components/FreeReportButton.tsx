/**
 * Report call to action, split into the three report levels (21.10.26): L1 is the free report and
 * downloads now; L2 and L3 are shown blurred and only open a "contact the UnityESS team" note.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { downloadFreeReport, UNITYESS_CONTACT } from '../services/report';
import { useProject } from '../store/project';

export default function FreeReportButton({ floating = false }: { floating?: boolean }) {
  const ready = useProject((s) => s.items.some((i) => i.generated));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  if (floating && !ready) return null;
  async function go() {
    setMsg(null);
    setBusy('Preparing your report…');
    try {
      const name = await downloadFreeReport(setBusy);
      setMsg(`Saved ${name}`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className={floating ? 'freecta floating' : 'freecta'}>
      <div className="levels" role="group" aria-label="Site reports">
        <button className="lv1" disabled={!ready || !!busy} onClick={go} title={ready ? 'Download the free site report (PDF)' : 'Generate a layout first'}>
          {busy ?? (
            <>
              <b>L1 Report</b> <span>(free)</span>
            </>
          )}
        </button>
        {['L2', 'L3'].map((l) => (
          <button key={l} className="lvx" onClick={() => setLocked(l)} title={`${l} report: contact the UnityESS team`}>
            <span className="blur">{l} Report</span>
            <i aria-hidden="true">🔒</i>
          </button>
        ))}
      </div>
      {!floating && (msg ? <p className="hint">{msg}</p> : !ready && <p className="hint">Draw your plot and generate a layout first.</p>)}
      {locked &&
        createPortal(
        <div className="gate lvpop" onClick={() => setLocked(null)}>
          <div className="gatecard" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${locked} report`}>
            <h1>{locked} Report</h1>
            <p>Please contact the UnityESS team.</p>
            <p className="hint">
              <a href={`mailto:${UNITYESS_CONTACT.email}?subject=${encodeURIComponent(`${locked} report request`)}`}>{UNITYESS_CONTACT.email}</a>
              <br />
              <a href={`tel:${UNITYESS_CONTACT.phone.replace(/\s/g, '')}`}>{UNITYESS_CONTACT.phone}</a>
            </p>
            <button className="primary" onClick={() => setLocked(null)}>
              OK
            </button>
          </div>
        </div>,
        document.body, // outside the floating bar: its transform would trap a fixed overlay
        )}
    </div>
  );
}
