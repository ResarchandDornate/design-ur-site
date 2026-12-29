import { useState, type FormEvent } from 'react';
import logo from '../assets/brand/unityess-logo.png';
import { useProjectUI } from '../store/project';
import { submitLead, validateContact } from '../services/leads';
import { savePhoto } from '../services/photoStore';
import { PUBLIC } from '../services/mode';
import Showcase from './Showcase';

/**
 * Contact details for a new project, asked on every sign-in. Bypass (Aditya, 28.10.26) starts a
 * new project straight away without them, for internal use away from a customer; no lead is sent.
 */
export default function NewProjectDialog({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const s = useProjectUI();
  const [f, setF] = useState({ project: 'New site', name: '', company: '', phone: '', email: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const errs = validateContact(f);
  const ok = !Object.keys(errs).length;

  const go = async () => {
    setTried(true);
    if (!ok || busy) return;
    setBusy(true);
    const contact = { name: f.name.trim(), company: f.company.trim() || undefined, phone: f.phone.trim(), email: f.email.trim(), at: new Date().toISOString() };
    const projectName = f.project.trim() || 'New site';
    s.newProject(contact, projectName);
    await savePhoto(null);
    await submitLead(contact, projectName);
    onDone();
  };
  const bypass = async () => {
    s.newProject(null, f.project.trim() || 'New site');
    await savePhoto(null);
    onDone();
  };
  const submit = (e: FormEvent) => (e.preventDefault(), go());
  const field = (k: 'name' | 'phone' | 'email', label: string, type: string, ph: string) => (
    <label className="field">
      {label}
      <input type={type} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {tried && errs[k] && <span className="hint warn">{errs[k]}</span>}
    </label>
  );

  const card = (
      <form className="gatecard wide" onSubmit={submit} noValidate>
        <img src={logo} alt="UnityESS" />
        <h1>New project</h1>
        <label className="field">
          Project name
          <input value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })} />
        </label>
        {field('name', 'Your name', 'text', 'Full name')}
        <label className="field">
          Company
          <input value={f.company} placeholder="Company name" onChange={(e) => setF({ ...f, company: e.target.value })} />
        </label>
        {field('phone', 'Contact number', 'tel', '+91 98xxx xxxxx')}
        {field('email', 'Email address', 'email', 'name@company.com')}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Starting…' : 'Start new project'}
        </button>
        {!PUBLIC && (
          <button type="button" onClick={bypass}>
            Bypass
          </button>
        )}
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            Cancel
          </button>
        )}
      </form>
  );
  if (PUBLIC)
    return (
      <div className="login np-public">
        <Showcase />
        <section className="np-side">{card}</section>
      </div>
    );
  return <div className="gate">{card}</div>;
}
