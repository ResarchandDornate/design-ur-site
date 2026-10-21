/**
 * POST a project contact → stored as one private JSON file in Vercel Blob (leads/…).
 * Only signed-in sessions may write. Nothing else about the project is stored.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { put } from '@vercel/blob';
import { randomUUID } from 'node:crypto';
import { hasSession } from './_auth.js';

const clip = (v: unknown, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!hasSession(req.headers.cookie)) return res.status(401).json({ error: 'Sign in first' });
  const b = req.body ?? {};
  const lead = {
    at: new Date().toISOString(),
    name: clip(b.name),
    company: clip(b.company),
    phone: clip(b.phone, 40),
    email: clip(b.email),
    project: clip(b.project),
  };
  if (!lead.name || (!lead.phone && !lead.email)) return res.status(400).json({ error: 'Name and a phone or email are required' });
  await put(`leads/${lead.at.replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.json`, JSON.stringify(lead), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
  });
  return res.status(204).end();
}
