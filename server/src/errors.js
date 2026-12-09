// Self-hosted crash / error reporting. Clients POST /api/client-error; the API and the cron worker record their own
// uncaught errors through recordError(). Anonymous: no user id, no IP, no cookie; one row per day x client x kind x
// message x source with a count. Read with scripts/crash-check.sh.
import { allow, dayOf } from './metrics.js';

export const ERROR_CLIENTS = ['web', 'ext', 'desktop', 'ios', 'server', 'cron'];
export const ERROR_KINDS = ['error', 'unhandledrejection', 'crash', 'panic', 'exception', 'signal', 'test'];
// Only these may come from the outside; 'server' and 'cron' are written by our own code.
const POSTABLE_CLIENTS = ['web', 'ext', 'desktop', 'ios'];

const cut = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, n);
// Drop query strings / fragments (may carry tokens or codes) and keep only scheme+host+path.
export function cleanSource(v) {
  const s = cut(v, 300).trim();
  return s.replace(/[?#].*$/, '').slice(0, 200);
}
// Remove things that look like secrets from free text (bearer tokens, long base64/hex runs, emails).
export function scrub(v) {
  return String(v)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [x]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/[?&](code|state|token|access_token|id_token|key)=[^&\s"')]+/gi, '?$1=[x]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[x]');
}

export async function recordError(env, e) {
  try {
    const client = ERROR_CLIENTS.includes(e.client) ? e.client : 'web';
    const kind = ERROR_KINDS.includes(e.kind) ? e.kind : 'error';
    const message = scrub(cut(e.message, 300)) || '(no message)';
    const source = scrub(cleanSource(e.source));
    const stack = scrub(cut(e.stack, 2000));
    const version = cut(e.version, 24).replace(/[^A-Za-z0-9._+-]/g, '');
    const platform = cut(e.platform, 60);
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO client_errors (day, client, kind, message, source, version, stack, platform, count, first_at, last_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?9)
       ON CONFLICT(day, client, kind, message, source) DO UPDATE SET count = count + 1, last_at = ?9,
         version = excluded.version, stack = excluded.stack, platform = excluded.platform`,
    ).bind(dayOf(now), client, kind, message, source, version, stack, platform, now).run();
  } catch (err) {
    console.log('recordError failed', String(err && err.message));
  }
}

// POST /api/client-error { client, kind, message, source, stack, version, platform } -> 204 (also when rate-limited).
export async function clientErrorHandler(request, env) {
  const noContent = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  let raw = '';
  try { raw = await request.text(); } catch { return noContent(); }
  if (raw.length > 8192) return new Response(null, { status: 413 });
  let b = null;
  try { b = JSON.parse(raw); } catch { b = null; }
  if (!b || typeof b !== 'object' || typeof b.message !== 'string' || !b.message.trim()) return new Response(null, { status: 400 });
  if (!POSTABLE_CLIENTS.includes(b.client)) return new Response(null, { status: 400 });
  const caller = 'err:' + (request.headers.get('cf-connecting-ip') || '');
  if (!allow(caller)) return noContent();
  await recordError(env, b);
  return noContent();
}
