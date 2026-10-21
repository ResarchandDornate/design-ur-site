/** POST { password } → 204 with a session cookie, or 401. */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sameText, sessionCookie } from './_auth.js';

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  const pw = typeof req.body?.password === 'string' ? req.body.password : '';
  const want = process.env.APP_PASSWORD ?? '';
  if (!want || !sameText(pw, want)) return res.status(401).json({ error: 'Incorrect password' });
  res.setHeader('Set-Cookie', sessionCookie(1));
  return res.status(204).end();
}
