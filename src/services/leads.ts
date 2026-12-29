/**
 * Project contacts. Online, every new project's contact is posted to /api/lead and kept in the
 * UnityESS contacts list (see /api/admin). Local dev has no API, so nothing is sent there.
 */
import { PUBLIC } from './mode';

const ERP_LEADS = 'https://api.erp.ornatesolar.com/api/business-development/website-leads/';

export interface Contact {
  name: string;
  phone: string;
  email: string;
  company?: string;
  at: string; // ISO time the project was started
}

export function validateContact(c: Pick<Contact, 'name' | 'phone' | 'email'>): Partial<Record<'name' | 'phone' | 'email', string>> {
  const e: Partial<Record<'name' | 'phone' | 'email', string>> = {};
  if (c.name.trim().length < 2) e.name = 'Enter a name';
  if (c.phone.replace(/[^\d]/g, '').length < 8) e.phone = 'Enter a contact number (at least 8 digits)';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())) e.email = 'Enter a valid email address';
  return e;
}

const SENT_KEY = 'unityess-lead-sent';
const SENT_TTL = 24 * 3600 * 1000;

/** One lead per person per day: repeat projects from the same contact are not re-sent. */
function alreadySent(c: Contact): boolean {
  const id = `${c.email.trim().toLowerCase()}|${c.phone.replace(/[^\d]/g, '')}`;
  try {
    const m: Record<string, number> = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}');
    const now = Date.now();
    const last = m[id];
    if (last && now - last < SENT_TTL) return true;
    m[id] = now;
    localStorage.setItem(SENT_KEY, JSON.stringify(m));
  } catch {
    /* private window: no memory, send anyway */
  }
  return false;
}

export async function submitLead(c: Contact, projectName: string): Promise<void> {
  if (PUBLIC) {
    if (alreadySent(c)) return;
    try {
      await fetch(ERP_LEADS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: c.name, phone: c.phone, email: c.email, company: c.company ?? '',
          remark: 'Site Designer', message: `Site Designer project: ${projectName}`,
          website_url: 'unityess.ai', lead_type: 'Unityess-Site-Designer',
        }),
      });
    } catch {
      /* never block the designer on the contacts list */
    }
    return;
  }
  if (import.meta.env.DEV) return;
  try {
    await fetch('/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: c.name, company: c.company ?? '', phone: c.phone, email: c.email, project: projectName }),
    });
  } catch {
    /* never block the designer on the contacts list */
  }
}
