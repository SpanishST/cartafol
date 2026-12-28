import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { tidyInbox } from '../src/api-devices.ts';
import { createFileStore } from '../src/storage.ts';
import { start, DIM, tempDir, fakeEngine, photos } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const setup = async () => {
  const dir = tempDir(), s = await start(dir, fakeEngine(), DIM);
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const phone = (token: string) => async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object | Buffer) => {
    const r = await s.app.inject({ method, url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(Buffer.isBuffer(payload) ? { 'content-type': 'application/octet-stream' } : {}) }, ...(payload ? { payload } : {}) });
    return { code: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body };
  };
  const link = async () => {
    const { link } = (await s.api('POST', '/api/devices/link', { address: 'http://192.168.1.5:8080/phones' })).body, u = new URL(link);
    assert.equal(u.searchParams.get('server'), 'http://192.168.1.5:8080');
    return { code: u.searchParams.get('code')!, ...(await phone('')('POST', '/api/devices', { code: u.searchParams.get('code'), name: 'Pixel' })) .body };
  };
  return { ...s, dir, phone, link };
};

test('linking by code: only once, revocable token, settings forbidden', async () => {
  const s = await setup(), anonymous = s.phone('');
  assert.equal((await anonymous('GET', '/api/devices')).code, 401);
  assert.equal((await anonymous('POST', '/api/devices/link', { address: 'http://a' })).code, 401);
  assert.equal((await anonymous('POST', '/api/devices', { code: 'made up' })).code, 401);
  const r = await s.link(), t = s.phone(r.token);
  assert.equal((await anonymous('POST', '/api/devices', { code: r.code })).code, 401, 'a code only works once');
  assert.equal((await t('GET', '/api/documents')).code, 200);
  for (const [m, u] of [['GET', '/api/settings'], ['PATCH', '/api/settings'], ['POST', '/api/settings/test'], ['GET', '/api/telegram'], ['PUT', '/api/telegram/token'], ['GET', '/api/devices'], ['GET', '/api/%64evices'], ['DELETE', '/api/devices/1'], ['POST', '/api/devices/link'], ['DELETE', '/api/account'], ['PATCH', '/api/account'], ['POST', '/api/session']] as const) assert.equal((await t(m, u, m === 'GET' || m === 'DELETE' ? undefined : {})).code, 403, `${m} ${u}`);
  assert.doesNotMatch(JSON.stringify(s.db.all('SELECT * FROM device')), new RegExp(r.token));
  assert.equal((await s.api('GET', '/api/devices')).body.devices[0].name, 'Pixel');
  assert.equal((await s.api('DELETE', `/api/devices/${r.id}`)).code, 204);
  assert.equal((await t('GET', '/api/documents')).code, 401);
});

test('linking by password, and removal by the phone', async () => {
  const s = await setup(), anonymous = s.phone('');
  assert.equal((await anonymous('POST', '/api/devices', { password: 'anything' })).code, 401, 'no password chosen: nothing opens');
  await anonymous('POST', '/api/session', { password: 'drawer of papers' });
  assert.equal((await anonymous('POST', '/api/devices', { password: 'wrong' })).code, 401);
  const { body, code } = await anonymous('POST', '/api/devices', { password: 'drawer of papers', name: 'Galaxy' });
  assert.equal(code, 201);
  assert.equal((await s.phone(body.token)('DELETE', '/api/devices/me')).code, 204);
  assert.equal((await s.phone(body.token)('GET', '/api/status')).code, 401);
});

test('page by page upload: resume, order, splits, repeating without duplicates', async () => {
  const s = await setup(), t = s.phone((await s.link()).token), id = crypto.randomUUID(), p = await photos(1, 2, 3, 4, 5), names = p.map((_, i) => `page ${i + 1}.jpg`);
  for (const n of [5, 1, 3]) assert.equal((await t('PUT', `/api/uploads/${id}/pages/${n}`, p[n - 1]!)).code, 204);
  const missing = await t('POST', `/api/uploads/${id}/finish`, { names, splits: [4] });
  assert.equal(missing.code, 409);
  assert.deepEqual(missing.body.missing, [2, 4]);
  await t('PUT', `/api/uploads/${id}/pages/2`, p[1]!); await t('PUT', `/api/uploads/${id}/pages/4`, p[3]!);
  // The phone did not get the answer and starts again, even in parallel.
  const codes = await Promise.all([1, 2, 3].map(() => t('POST', `/api/uploads/${id}/finish`, { names, splits: [4] })));
  assert.ok(codes.some((c) => c.code === 202));
  await s.idle();
  const end = await t('POST', `/api/uploads/${id}/finish`, { names, splits: [4] });
  assert.equal(end.body.status, 'done');
  assert.deepEqual(end.body.documents.map((d: any) => [d.title, d.pages]), [['March electricity bill', 3], ['Washing machine warranty', 2]]);
  assert.equal(fs.existsSync(path.join(s.dir, 'inbox', id)), false);
  assert.equal((await t('PUT', `/api/uploads/${id}/pages/1`, p[0]!)).code, 204);
  assert.equal(fs.existsSync(path.join(s.dir, 'inbox', id)), false, 'a late page leaves nothing behind');
  const other = crypto.randomUUID();
  await t('PUT', `/api/uploads/${other}/pages/1`, p[0]!);
  assert.equal((await t('POST', `/api/uploads/${other}/finish`, { names: ['x.jpg'] })).body.status, 'duplicate');
});

test('page by page upload: refused requests, old folders erased', async () => {
  const s = await setup(), t = s.phone((await s.link()).token), id = crypto.randomUUID(), [p] = await photos(1);
  assert.equal((await t('PUT', `/api/uploads/..%2F..%2Fx/pages/1`, p!)).code, 400);
  assert.equal((await t('PUT', `/api/uploads/${id}/pages/0`, p!)).code, 400);
  assert.equal((await t('PUT', `/api/uploads/${id}/pages/1`, Buffer.from('neither image nor pdf'))).code, 204);
  assert.equal((await t('POST', `/api/uploads/${id}/finish`, { names: ['a.jpg'] })).code, 415);
  const d = path.join(s.dir, 'inbox', id), old = new Date(Date.now() - 15 * 86_400_000), store = createFileStore(s.dir);
  await tidyInbox(store);
  assert.ok(fs.existsSync(d));
  fs.utimesSync(d, old, old);
  const telegram = path.join(s.dir, 'inbox', '7-100.jpg');
  fs.writeFileSync(telegram, 'x'); fs.utimesSync(telegram, old, old);
  await tidyInbox(store);
  assert.equal(fs.existsSync(d), false);
  assert.ok(fs.existsSync(telegram), 'a Telegram photo waits for "Done" without any limit');
});

test('same file sent twice at once, one fails: the original stays', async () => {
  const s = await setup(), [p] = await photos(1);
  const r = await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? s.send([p!, Buffer.from('unreadable')]) : s.send([p!]))));
  assert.ok(r.every(({ code }, i) => (i % 2 ? code === 415 : code < 300)), JSON.stringify(r));
  await s.idle();
  const { stored } = s.db.one<{ stored: string }>('SELECT path stored FROM file')!;
  assert.ok(fs.existsSync(path.join(s.dir, stored)));
  assert.equal((await s.api('GET', '/api/documents')).body.total, 1);
});
