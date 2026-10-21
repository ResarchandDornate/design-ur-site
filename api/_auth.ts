/**
 * Shared helpers for the Vercel functions (online version, 21.10.26).
 * Environment (Vercel project settings):
 *   APP_PASSWORD           sign-in password for the tool
 *   ADMIN_PASSWORD         password for the contacts page (/api/admin, user "admin")
 *   SESSION_SECRET         random string that signs the session cookie
 *   BLOB_READ_WRITE_TOKEN  set by Vercel when the Blob store is connected
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'us_session';
const DAY = 86400;

const sign = (v: string) => createHmac('sha256', process.env.SESSION_SECRET ?? '').update(v).digest('base64url');

export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Set-Cookie value for a signed session that lasts `days`. */
export function sessionCookie(days = 1): string {
  const exp = String(Math.floor(Date.now() / 1000) + days * DAY);
  return `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${days * DAY}`;
}

/** True when the request carries a valid, unexpired session cookie. */
export function hasSession(cookieHeader: string | undefined): boolean {
  const raw = (cookieHeader ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw || !process.env.SESSION_SECRET) return false;
  const [exp, mac] = raw.split('.');
  if (!exp || !mac || !sameText(mac, sign(exp))) return false;
  return Number(exp) > Date.now() / 1000;
}
