import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { createServer } from '../src/server.ts';
import { readConfig } from '../src/config.ts';
import { fakeModelSite } from './fake-model.ts';
import { DIM, fakeEngine, tempDir, until } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup.reverse()) await f(); });

const setup = async (env: Record<string, string> = {}) => {
  const m = await fakeModelSite(), { site } = m;
  const dir = tempDir(), engine = fakeEngine(), config = readConfig({ CARTAFOL_DATA: dir, SEARCH_DIMENSIONS: String(DIM), ...m.env, ...env });
  const open = () => createServer(config, { engine, delayMs: 20, localSearch: m.localSearch });
  let x = await open();
  cleanup.push(async () => { await x.close(); m.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const api = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => { const r = await x.app.inject({ method, url, headers: { authorization: `Bearer ${x.token}` }, ...(payload ? { payload } : {}) }); return r.json(); };
  return { dir, engine, site, api, files: path.join(dir, 'models/tiny'), get db() { return x.db; }, restart: async () => { await x.close(); x = await open(); } };
};

test('local search: downloads, switches once ready, survives a restart, then frees the disk', async () => {
  const s = await setup();
  let let_go = () => {};
  s.site.hold = new Promise((r) => { let_go = r; });
  let v = await s.api('POST', '/api/settings/local-search');
  assert.deepEqual([v.local_search.state, v.local_search.total, v.search_url], ['installing', 300_002, ''], 'the previous service keeps answering');
  await s.api('POST', '/api/settings/test-search');
  assert.deepEqual(s.engine.calls, ['vectors']);
  let_go();
  await until(async () => (v = await s.api('GET', '/api/settings')).search_url === 'local');
  assert.deepEqual([v.local_search.state, v.local_search.done, s.site.requests.length], ['ready', 300_002, 2]);
  assert.match(s.db.signature()!, /tiny.*3/);
  assert.equal((await s.api('POST', '/api/settings/test-search')).error, null);
  assert.deepEqual(s.engine.calls, ['vectors'], 'nothing goes to the online service any more');

  await s.restart();
  assert.equal((await s.api('POST', '/api/settings/test-search')).error, null);
  assert.equal(s.site.requests.length, 2, 'not downloaded again');

  v = await s.api('PATCH', '/api/settings', { search_url: '' });
  assert.deepEqual([v.search_url, v.local_search.state, fs.existsSync(s.files)], ['', 'absent', false]);
  assert.match(s.db.signature()!, new RegExp(`${DIM}`));
});

test('local search: a wrong file is refused, and another choice stops the download', async () => {
  const s = await setup();
  s.site.broken = true;
  await s.api('POST', '/api/settings/local-search');
  let v = await s.api('GET', '/api/settings');
  await until(async () => (v = await s.api('GET', '/api/settings')).local_search.state !== 'installing');
  assert.deepEqual([v.local_search.state, v.search_url], ['absent', '']);
  assert.match(v.local_search.error, /not the expected one/);
  s.site.broken = false;
  s.site.hold = new Promise(() => {});
  await s.api('POST', '/api/settings/local-search');
  v = await s.api('PATCH', '/api/settings', { search_url: '' });
  assert.deepEqual([v.local_search.state, v.local_search.error, v.search_url], ['absent', null, '']);
});

test('local search: chosen in .env, it installs itself; a crash of the model is reported and does not last', async () => {
  const s = await setup({ SEARCH_URL: 'local' });
  assert.match((await s.api('POST', '/api/settings/test-search')).error, /still being downloaded/);
  await until(async () => (await s.api('GET', '/api/settings')).local_search.state === 'ready');
  assert.equal((await s.api('POST', '/api/settings/test-search')).error, null);
  fs.writeFileSync(path.join(s.files, 'crash'), '');
  assert.match((await s.api('POST', '/api/settings/test-search')).error, /Search model on this server: stopped/);
  fs.rmSync(path.join(s.files, 'crash'));
  assert.equal((await s.api('POST', '/api/settings/test-search')).error, null);
  assert.equal(s.engine.calls.length, 0);
});
