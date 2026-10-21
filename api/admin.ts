/**
 * Contacts page for the UnityESS team: GET /api/admin (browser asks for user "admin" and
 * ADMIN_PASSWORD). Shows every stored contact, newest first; ?format=csv downloads them.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { get, list } from '@vercel/blob';
import { sameText } from './_auth.js';

const COLS = ['at', 'name', 'company', 'phone', 'email', 'project'] as const;
type Lead = Record<(typeof COLS)[number], string>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const csvCell = (s: string) => `"${s.replace(/"/g, '""')}"`;

async function readLeads(): Promise<Lead[]> {
  const out: Lead[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: 'leads/', cursor, limit: 1000 });
    for (const b of page.blobs) {
      const r = await get(b.pathname, { access: 'private' });
      if (r?.statusCode === 200 && r.stream) out.push(JSON.parse(await new Response(r.stream).text()));
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const [user, pass] = Buffer.from((req.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString().split(':');
  const want = process.env.ADMIN_PASSWORD ?? '';
  if (user !== 'admin' || !want || !sameText(pass ?? '', want)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="UnitySYST contacts"');
    return res.status(401).send('Sign in to see the contacts.');
  }
  res.setHeader('Cache-Control', 'no-store');
  const leads = await readLeads();
  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="UnitySYST_contacts_${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send([COLS.join(','), ...leads.map((l) => COLS.map((c) => csvCell(l[c] ?? '')).join(','))].join('\n'));
  }
  const rows = leads.map((l) => `<tr>${COLS.map((c) => `<td>${esc(c === 'at' ? l.at.replace('T', ' ').slice(0, 16) : l[c] ?? '')}</td>`).join('')}</tr>`).join('');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UnitySYST contacts</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#10373e;background:#fff}h1{color:#125F6B;font-weight:500;margin:0 0 4px}a.btn{display:inline-block;margin:12px 0 18px;padding:8px 14px;background:#125F6B;color:#fff;border-radius:6px;text-decoration:none}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #d7e6e8;vertical-align:top}th{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#125F6B}tr:hover td{background:#f3f8f8}.wrap{overflow-x:auto}</style></head>
<body><h1>UnitySYST contacts</h1><div>${leads.length} contact${leads.length === 1 ? '' : 's'}, newest first (times in UTC).</div><a class="btn" href="?format=csv">Download CSV</a>
<div class="wrap"><table><thead><tr><th>Time</th><th>Name</th><th>Company</th><th>Phone</th><th>Email</th><th>Project</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No contacts yet.</td></tr>'}</tbody></table></div></body></html>`);
}
