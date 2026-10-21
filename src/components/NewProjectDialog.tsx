import { useState, type FormEvent } from 'react';
import logo from '../assets/brand/unityess-logo.png';
import { useProjectUI } from '../store/project';
import { submitLead, validateContact } from '../services/leads';
import { savePhoto } from '../services/photoStore';

/**
 * Contact details for a new project. `canContinue` offers to keep the site
 * already saved in this browser instead of starting from scratch.
 */
export default function NewProjectDialog({ canContinue, onDone, onCancel }: { canContinue: boolean; onDone: () => void; onCancel?: () => void }) {
  const s = useProjectUI();
  const [f, setF] = useState({ project: 'New site', name: '', company: '', phone: '', email: '' });
  const [tried, setTried] = useState(false);
  const errs = validateContact(f);
  const ok = !Object.keys(errs).length;

  const go = async (fresh: boolean) => {
    if (!fresh && s.contact) return onDone(); // details already given for this site (e.g. in another tab)
    setTried(true);
    if (!ok) return;
    const contact = { name: f.name.trim(), company: f.company.trim() || undefined, phone: f.phone.trim(), email: f.email.trim(), at: new Date().toISOString() };
    const projectName = fresh ? f.project.trim() || 'New site' : s.projectName;
    if (fresh) {
      s.newProject(contact, projectName);
      await savePhoto(null);
    } else s.set({ contact });
    await submitLead(contact, projectName);
    onDone();
  };
  const submit = (e: FormEvent) => (e.preventDefault(), go(true));
  const field = (k: 'name' | 'phone' | 'email', label: string, type: string, ph: string) => (
    <label className="field">
      {label}
      <input type={type} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {tried && errs[k] && <span className="hint warn">{errs[k]}</span>}
    </label>
  );

  return (
    <div className="gate">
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
        <p className="hint">Not saved anywhere yet — kept only for this session (and in exported project files) until the lead database is connected.</p>
        <button className="primary" type="submit">
          Start new project
        </button>
        {canContinue && (
          <button type="button" onClick={() => go(false)}>
            Continue “{s.projectName}” saved in this browser
          </button>
        )}
        {onCancel && (
          <button type="button" className="link" onClick={onCancel}>
            Cancel
          </button>
        )}
      </form>
    </div>
  );
}
