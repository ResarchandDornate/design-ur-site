/**
 * Report call to action, split into the three report levels (21.10.26): L1 is the free report.
 * L2 (31.10.26) is Level 1 plus the auxiliary consumption analysis; L3 (11.11.26) adds grid behaviour
 * (ride-through, frequency response, P–Q capability) and the grid screening. All three download.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { UNITYESS_CONTACT } from '../services/contact';
import { useProject } from '../store/project';

export default function FreeReportButton({ floating = false }: { floating?: boolean }) {
  const ready = useProject((s) => s.items.some((i) => i.generated));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  if (floating && !ready) return null;
  async function go(level: 1 | 2 | 3) {
    setMsg(null);
    setBusy(`Preparing the L${level} report…`);
    try {
      const { downloadReport } = await import('../services/report');
      const name = await downloadReport(level, setBusy);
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
        <button className="lv1" disabled={!ready || !!busy} onClick={() => go(1)} title={ready ? 'Download the free site report (PDF)' : 'Generate a layout first'}>
          {busy ?? (
            <>
              <b>L1 Report</b> <span>(free)</span>
            </>
          )}
        </button>
        <button className="lv2" disabled={!ready || !!busy} onClick={() => go(2)} title={ready ? 'Level 1 plus the auxiliary consumption analysis (PDF)' : 'Generate a layout first'}>
          L2 Report
        </button>
        <button className="lv2 lv3" disabled={!ready || !!busy} onClick={() => go(3)} title={ready ? 'Level 2 plus grid behaviour and grid screening (PDF)' : 'Generate a layout first'}>
          L3 Report
        </button>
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
