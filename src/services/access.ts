/**
 * Password gate, asked on every page load.
 * Online (Vercel): the password is checked by /api/login, which also sets the session cookie the
 * contacts endpoint needs; the password is not in the page code. Local dev (Vite has no /api):
 * a hash check in the browser keeps the sandbox working, and is left out of production builds.
 */
async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkPassword(pw: string): Promise<boolean> {
  if (import.meta.env.DEV) return (await sha256(pw)) === '3567b45303294442ba42180ba14e525501cfbf5bf54739aaa28a9956dd0f63b2';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Restart the dev server (dev only) and reload the page with a cache-buster. */
export async function refreshServer(): Promise<void> {
  try {
    await fetch('/__restart', { method: 'POST' });
    await new Promise((r) => setTimeout(r, 1200)); // let Vite come back up
  } catch {
    /* production build: no dev server, just reload */
  }
  location.replace(`${location.pathname}?r=${Date.now()}`);
}
