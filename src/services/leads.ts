/**
 * Project contacts. Online, every new project's contact is posted to /api/lead and kept in the
 * UnityESS contacts list (see /api/admin). Local dev has no API, so nothing is sent there.
 */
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

export async function submitLead(c: Contact, projectName: string): Promise<void> {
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
