import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.js';
import { _resetLimiter } from '../src/metrics.js';
import { recordError, scrub, cleanSource } from '../src/errors.js';
import cron from '../cron/index.js';
import { makeEnv } from './helpers.js';

const WEB = 'https://meetingplz.nonolingo.com';
const post = (body, headers = {}) => new Request(WEB + '/api/client-error', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });
const rows = (env) => env.DB.raw.prepare('SELECT * FROM client_errors ORDER BY client, message').all().map((r) => ({ ...r }));

test('POST /api/client-error stores one row per error per day with a count, no cookie', async () => {
  _resetLimiter();
  const env = await makeEnv();
  const e = { client: 'ext', kind: 'unhandledrejection', message: 'TypeError: x is undefined', source: 'chrome-extension://abc/background.js?token=secret#f', stack: 'at f (background.js:1:2)', version: '1.0.3', platform: 'MacIntel' };
  const r1 = await handleApi(post(e), env);
  assert.equal(r1.status, 204);
  assert.equal(r1.headers.get('set-cookie'), null);
  await handleApi(post(e), env);
  const r = rows(env);
  assert.equal(r.length, 1);
  assert.equal(r[0].count, 2);
  assert.equal(r[0].client, 'ext');
  assert.equal(r[0].kind, 'unhandledrejection');
  assert.equal(r[0].source, 'chrome-extension://abc/background.js');
  assert.equal(r[0].version, '1.0.3');
});

test('POST /api/client-error rejects bad input and server-only clients', async () => {
  _resetLimiter();
  const env = await makeEnv();
  assert.equal((await handleApi(post('nope'), env)).status, 400);
  assert.equal((await handleApi(post({ client: 'web' }), env)).status, 400);
  assert.equal((await handleApi(post({ client: 'server', message: 'fake' }), env)).status, 400);
  assert.equal((await handleApi(post({ client: 'web', message: 'x'.repeat(9000) }), env)).status, 413);
  assert.equal((await handleApi(new Request(WEB + '/api/client-error'), env)).status, 404);
  assert.equal(rows(env).length, 0);
});

test('unknown kind falls back to error; long fields are cut; rate limit returns 204 without writing', async () => {
  _resetLimiter();
  const env = await makeEnv();
  await handleApi(post({ client: 'web', kind: 'weird', message: 'm'.repeat(500) + ' end' }), env);
  const r = rows(env);
  assert.equal(r[0].kind, 'error');
  assert.ok(r[0].message.length <= 300);
  for (let i = 0; i < 60; i++) await handleApi(post({ client: 'web', message: 'flood ' + i }, { 'cf-connecting-ip': '1.2.3.4' }), env);
  assert.ok(rows(env).length <= 41);
});

test('scrub removes tokens, emails and OAuth params', () => {
  const s = scrub('fail Bearer abc.def-ghi for dai@example.com at /cb?code=4/0AbcDEF&state=xyz ' + 'A'.repeat(50));
  assert.ok(!s.includes('abc.def'));
  assert.ok(!s.includes('dai@example.com'));
  assert.ok(!s.includes('4/0AbcDEF'));
  assert.ok(!s.includes('A'.repeat(50)));
  assert.equal(cleanSource('https://x.com/app?code=1#a'), 'https://x.com/app');
});

test('an API exception is recorded as a server error', async () => {
  const env = await makeEnv();
  const bad = { ...env, DB: { prepare(sql) { if (/client_errors/.test(sql)) return env.DB.prepare(sql); throw new Error('db down'); } } };
  const res = await handleApi(new Request(WEB + '/api/me', { headers: { authorization: 'Bearer t' } }), bad);
  assert.equal(res.status, 500);
  const r = rows(env);
  assert.equal(r.length, 1);
  assert.equal(r[0].client, 'server');
  assert.equal(r[0].message, 'db down');
  assert.equal(r[0].source, 'GET /api/me');
});

test('a cron failure is recorded as a cron error', async () => {
  const env = await makeEnv();
  const bad = { ...env, DB: { prepare(sql) { if (/client_errors/.test(sql)) return env.DB.prepare(sql); throw new Error('cron boom'); } } };
  const waits = [];
  await cron.scheduled({ scheduledTime: Date.now() }, bad, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  const r = rows(env);
  assert.equal(r.length, 1);
  assert.equal(r[0].client, 'cron');
  assert.match(r[0].message, /cron boom/);
});

test('recordError never throws', async () => {
  await recordError({ DB: { prepare() { throw new Error('x'); } } }, { client: 'web', message: 'm' });
});
