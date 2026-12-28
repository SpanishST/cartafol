import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { readConfig } from '../src/config.ts';
import { createServer } from '../src/server.ts';
import { fakeTelegram, TOKEN } from './fake-telegram.ts';
import { classifyText, CONTENTS, start, DIM, tempDir, fakeEngine, until, photos, vector } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const setup = async (env: Record<string, string> = {}) => {
  const dir = tempDir(), engine = fakeEngine(), s = await start(dir, engine, DIM, env);
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, engine, ...s };
};
const browser = (app: Awaited<ReturnType<typeof createServer>>['app']) => {
  let cookie = '';
  return async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method, url, headers: { host: 'cartafol.home', cookie, ...headers }, ...(payload ? { payload } : {}) });
    const setCookie = r.headers['set-cookie']?.toString();
    if (setCookie) cookie = setCookie.split(';')[0]!;
    return { code: r.statusCode, setCookie, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body };
  };
};

test('password: creation, sign-in, sessions', async () => {
  const s = await setup(), a = browser(s.app), other = browser(s.app);
  assert.deepEqual((await a('GET', '/api/session')).body, { configured: false, signed_in: false, language_chosen: false });
  assert.equal((await a('GET', '/api/documents')).code, 401);
  assert.equal((await a('POST', '/api/session', { password: 'short' })).code, 400);
  const r = await a('POST', '/api/session', { password: 'drawer of papers' });
  assert.match(r.setCookie!, /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(r.setCookie!, /Secure/);
  assert.equal((await a('GET', '/api/documents')).code, 200);
  assert.equal((await other('POST', '/api/session', { password: 'taking over' })).code, 401, 'the password is only created once');
  assert.match((await other('POST', '/api/session', { password: 'drawer of papers' }, { 'x-forwarded-proto': 'https' })).setCookie!, /Secure/);
  // Changing it closes the other sessions, not this one.
  assert.equal((await a('PATCH', '/api/account', { current: 'wrong', next: 'new secret' })).code, 401);
  assert.equal((await a('PATCH', '/api/account', { current: 'drawer of papers', next: 'new secret' })).code, 200);
  assert.equal((await a('GET', '/api/documents')).code, 200);
  assert.equal((await other('GET', '/api/documents')).code, 401);
  assert.equal((await a('DELETE', '/api/account')).code, 403);
  await a('DELETE', '/api/session');
  assert.equal((await a('GET', '/api/documents')).code, 401);
  assert.equal((await s.api('DELETE', '/api/account')).code, 204);
  assert.equal((await a('GET', '/api/session')).body.configured, false);
  const raw = JSON.stringify([s.db.all('SELECT * FROM setting'), s.db.all('SELECT * FROM session')]);
  assert.doesNotMatch(raw, /secret|drawer/);
});

test('repeated attempts: blocked even when sent together', async () => {
  const s = await setup(), a = browser(s.app);
  await a('POST', '/api/session', { password: 'drawer of papers' });
  const codes = await Promise.all(Array.from({ length: 12 }, () => browser(s.app)('POST', '/api/session', { password: 'at random' }).then((r) => r.code)));
  assert.equal(codes.filter((c) => c === 401).length, 5);
  assert.equal(codes.filter((c) => c === 429).length, 7);
});

test('another site cannot act with my session', async () => {
  const s = await setup(), a = browser(s.app);
  await a('POST', '/api/session', { password: 'drawer of papers' });
  const d = { name: 'Pirate', description: 'x' };
  assert.equal((await a('POST', '/api/categories', d, { origin: 'https://other.home' })).code, 403);
  assert.equal((await a('POST', '/api/categories', d, { origin: 'null' })).code, 403);
  assert.equal((await a('POST', '/api/categories', d, { origin: 'http://cartafol.home' })).code, 201);
  assert.equal((await a('POST', '/api/categories', { ...d, name: 'B' }, { origin: 'https://docs.example', 'x-forwarded-host': 'docs.example' })).code, 201);
});

test('new category: suggests documents, only moves the chosen ones', async () => {
  const s = await setup();
  await s.send(await photos(1, 2, 3, 4, 5));
  await s.idle();
  const { body } = await s.api('POST', '/api/categories/candidates', { name: 'Appliances', description: 'Warranties and manuals' });
  assert.deepEqual(body.map((c: any) => c.title), ['Washing machine warranty']);
  assert.equal((await s.api('GET', `/api/documents/${body[0].id}`)).body.category, 'Purchases', 'nothing moves before the user agrees');
  assert.equal((await s.api('POST', '/api/categories', { name: 'Appliances', description: 'Warranties', documents: [body[0].id, 999] })).code, 201);
  assert.equal((await s.api('GET', `/api/documents/${body[0].id}`)).body.category, 'Appliances');
});

test('document: question, checked correction, undo, list and similar ones', async () => {
  const s = await setup();
  await s.send(await photos(1, 2, 3, 4, 5, 6, 7));
  assert.equal((await s.api('GET', '/api/uploads')).body.length, 1);
  await s.idle();
  assert.deepEqual((await s.api('GET', '/api/uploads')).body, []);
  const l = (await s.api('GET', '/api/documents?limit=1')).body;
  assert.deepEqual([l.total, l.documents.length], [4, 1]);
  const power = (await s.api('GET', '/api/documents?category=Housing')).body.documents[0];
  assert.equal(power.amount, '€84.20');
  const d = (await s.api('GET', '/api/documents?status=to_review')).body.documents.at(-1);
  const f = (await s.api('GET', `/api/documents/${d.id}`)).body;
  assert.deepEqual([f.question.kind, f.question.choices.map((c: any) => c.label)], ['field', ['€449.00', '€494.00']]);
  assert.equal((await s.api('PATCH', `/api/documents/${d.id}`, { fields: [{ id: f.fields[0].id, value: 'a lot' }] })).code, 400);
  const r = (await s.api('PATCH', `/api/documents/${d.id}`, { fields: [{ id: f.fields[0].id, value: '449.00' }] })).body;
  assert.deepEqual([r.question, r.corrections.length], [null, 1]);
  const undone = (await s.api('POST', `/api/corrections/${r.corrections[0]}/undo`)).body;
  assert.deepEqual([undone.fields[0].value, undone.status, undone.question.kind], ['494.00', 'to_review', 'field']);
  // Documents 6 and 7 have the same details as the warranty: very similar. The invoice does not.
  const p = (await s.api('GET', `/api/documents/${d.id}/similar`)).body;
  assert.deepEqual(p.map((x: any) => x.title), ['Washing machine warranty', 'Washing machine warranty']);
  assert.ok(p.every((x: any) => x.id !== d.id));
  s.db.run('DELETE FROM meaning');
  assert.deepEqual((await s.api('GET', `/api/documents/${d.id}/similar`)).body, []);
  const mini = await s.api('GET', `/api/pages/${f.content[0].id}/image?width=160`);
  assert.equal(mini.code, 200);
});

test('settings: the typed key unblocks the queue, stays secret and survives a restart', async () => {
  const KEY = 'sk-or-very-secret-1234';
  const received: { model: string; url: string; key: string }[] = [];
  const fake = http.createServer(async (req, res) => {
    let t = ''; for await (const c of req) t += c;
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/models') { res.end(JSON.stringify({ data: [{ id: 'z/vision', architecture: { input_modalities: ['text', 'image'] } }, { id: 'a/text', architecture: { input_modalities: ['text'] } }] })); return; }
    const d = JSON.parse(t), name = d.response_format?.json_schema.name;
    received.push({ model: d.model, url: req.url!, key: req.headers.authorization! });
    if (!req.headers.authorization!.endsWith(KEY)) { res.statusCode = 401; res.end(JSON.stringify({ error: { code: 401, message: 'No auth' } })); return; }
    const v = name === 'extraction' ? { pages: [{ content: CONTENTS[1], starts_document: true }] } : name ? classifyText(d.messages[1].content[0].text) : null;
    res.end(JSON.stringify(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }], usage: { cost: 0.001 } } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vector(x) })), usage: { cost: 0 } }));
  }).listen(0, '127.0.0.1');
  await once(fake, 'listening');
  const dir = tempDir(), config = readConfig({ CARTAFOL_DATA: dir, SEARCH_DIMENSIONS: String(DIM), OPENROUTER_URL: `http://127.0.0.1:${(fake.address() as { port: number }).port}` });
  const lines: string[] = [], log = (o: object, m: string) => { lines.push(m + JSON.stringify(o)); };
  const open = async () => { const x = await createServer(config, { delayMs: 60_000, pauseMs: 5, logger: { info: log, warn: log } }); return { x, api: async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => { const r = await x.app.inject({ method, url, headers: { authorization: `Bearer ${x.token}` }, ...(payload ? { payload } : {}) }); return { code: r.statusCode, body: r.json(), raw: r.body }; } }; };
  let { x, api } = await open();
  cleanup.push(async () => { await x.close(); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  const body = new FormData();
  body.append('f', new Blob([new Uint8Array((await photos(1))[0]!)]), 'a.png');
  const q = new Request('http://x', { method: 'POST', body: body });
  const upload = (await x.app.inject({ method: 'POST', url: '/api/uploads', headers: { authorization: `Bearer ${x.token}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) })).json();
  await until(async () => (await api('GET', `/api/uploads/${upload.id}`)).body.waiting_reason);
  assert.match((await api('POST', '/api/settings/test')).body.error, /No OpenRouter key/);

  // The next probe is in a minute: only typing the key can start it right away.
  const r = await api('PATCH', '/api/settings', { key: KEY, model: 'z/vision', text_model: 'a/text', limit: 3 });
  assert.equal(r.body.key, '1234');
  assert.doesNotMatch(r.raw, new RegExp(KEY));
  await until(async () => (await api('GET', `/api/uploads/${upload.id}`)).body.status === 'done');
  await until(() => !x.db.one('SELECT 1 FROM task'));
  assert.deepEqual(received.map((k) => k.model), ['z/vision', 'a/text', 'qwen/qwen3-embedding-8b']);
  const probe = (await api('POST', '/api/settings/test')).body;
  assert.deepEqual([probe.ok, probe.amount_read, probe.date_read, probe.search_error], [true, true, true, null]);
  assert.ok(probe.cost > 0);
  assert.deepEqual((await api('GET', '/api/settings/models')).body, ['z/vision']);

  assert.equal((await api('PATCH', '/api/settings', { url: 'http://127.0.0.1:1' })).code, 400, 'the key is not sent to another address');
  assert.equal((await api('PATCH', '/api/settings', { url: 'file:///etc' })).code, 400);
  assert.equal((await api('PATCH', '/api/settings', { limit: 0 })).code, 200);
  assert.match((await api('POST', '/api/settings/test')).body.error, /Monthly limit of \$0/);
  await api('PATCH', '/api/settings', { limit: 3 });

  const n = received.length;
  await x.close();
  ({ x, api } = await open());
  await until(() => !x.db.one('SELECT 1 FROM task'));
  assert.equal(received.length, n, 'a restart does not rebuild the index');
  assert.deepEqual([(await api('GET', '/api/settings')).body.key, (await api('GET', '/api/settings')).body.model], ['1234', 'z/vision']);
  await api('PATCH', '/api/settings', { search_model: 'other/model' });
  await until(async () => { const { index } = (await api('GET', '/api/settings')).body; return index.total && index.total === index.done; });
  assert.equal(received.at(-1)!.model, 'other/model');

  // Nothing readable on disk or in the log, and a lost key does not prevent starting.
  await x.close();
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith('cartafol.db'))) assert.equal(fs.readFileSync(path.join(dir, f)).includes(KEY), false, f);
  assert.equal(lines.some((l) => l.includes(KEY)), false);
  fs.rmSync(path.join(dir, 'secret-key'));
  ({ x, api } = await open());
  assert.deepEqual([(await api('GET', '/api/settings')).body.key, (await api('GET', '/api/settings')).body.to_reenter], [null, ['OPENROUTER_API_KEY']]);
});

test('settings: search can go through another service, with its own key', async () => {
  const service = async (key: string) => {
    const received: { url: string; key: string; body: any }[] = [], status = { code: 200 };
    const h = http.createServer(async (req, res) => {
      let t = ''; for await (const c of req) t += c;
      const d = JSON.parse(t);
      received.push({ url: req.url!, key: req.headers.authorization!, body: d });
      res.setHeader('Content-Type', 'application/json');
      const code = req.headers.authorization === `Bearer ${key}` ? status.code : 401;
      if (code !== 200) { res.statusCode = code; res.end(JSON.stringify({ error: { code, message: 'refusal' } })); return; }
      const name = d.response_format?.json_schema.name;
      const v = name === 'extraction' ? { pages: [{ content: CONTENTS[1], starts_document: true }] } : name ? classifyText(d.messages[1].content[0].text) : null;
      res.end(JSON.stringify(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }] } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vector(x) })) }));
    }).listen(0, '127.0.0.1');
    await once(h, 'listening');
    cleanup.push(() => { h.closeAllConnections(); h.close(); });
    return { received, status, url: `http://127.0.0.1:${(h.address() as { port: number }).port}` };
  };
  const reading = await service('reading-key-1111'), searchService = await service('meaning-key-2222'), dir = tempDir();
  const x = await createServer(readConfig({ CARTAFOL_DATA: dir, SEARCH_DIMENSIONS: String(DIM), OPENROUTER_URL: reading.url, OPENROUTER_API_KEY: 'reading-key-1111' }), { delayMs: 20, pauseMs: 5 });
  cleanup.push(async () => { await x.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const api = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => { const r = await x.app.inject({ method, url, headers: { authorization: `Bearer ${x.token}` }, ...(payload ? { payload } : {}) }); return { code: r.statusCode, body: r.json(), raw: r.body }; };
  const probe = async () => (await api('POST', '/api/settings/test-search')).body.error;

  // By default, the same service and the same key.
  let v = (await api('GET', '/api/settings')).body;
  assert.deepEqual([v.search_url, v.search_key], ['', null]);
  assert.equal(await probe(), null);
  assert.deepEqual([reading.received.at(-1)!.url, reading.received.at(-1)!.body.provider.zdr, searchService.received.length], ['/embeddings', true, 0]);

  assert.equal((await api('PATCH', '/api/settings', { search_url: searchService.url })).code, 400, 'the reading key is not used elsewhere');
  assert.equal((await api('PATCH', '/api/settings', { search_url: 'file:///etc', search_key: 'x' })).code, 400);
  const r = await api('PATCH', '/api/settings', { search_url: `${searchService.url}/`, search_key: 'meaning-key-2222' });
  assert.deepEqual([r.body.search_url, r.body.search_key, r.body.key], [searchService.url, '2222', '1111']);
  assert.doesNotMatch(r.raw, /meaning-key/);

  // Repeated errors make the server give up indexing; fixing the settings starts it again, without changing model.
  searchService.status.code = 400;
  const body = new FormData();
  body.append('f', new Blob([new Uint8Array((await photos(1))[0]!)]), 'a.png');
  const q = new Request('http://x', { method: 'POST', body: body });
  await x.app.inject({ method: 'POST', url: '/api/uploads', headers: { authorization: `Bearer ${x.token}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) });
  await until(() => x.db.one('SELECT 1 FROM passage') && !x.db.one('SELECT 1 FROM task'));
  assert.equal((await api('GET', '/api/settings')).body.index.done, 0);
  assert.match(await probe(), /Search service, error 400/);
  searchService.status.code = 200;
  await api('PATCH', '/api/settings', { search_url: searchService.url });
  await until(async () => { const { index } = (await api('GET', '/api/settings')).body; return index.total && index.total === index.done; });
  assert.ok(searchService.received.every((k) => k.url === '/embeddings' && k.key === 'Bearer meaning-key-2222' && !('provider' in k.body)));
  assert.ok(reading.received.every((k) => k.key === 'Bearer reading-key-1111'));
  assert.equal(reading.received.filter((k) => k.url === '/embeddings').length, 1);
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith('cartafol.db'))) assert.equal(fs.readFileSync(path.join(dir, f)).includes('meaning-key-2222'), false, f);

  // Back to the same service: the other key is forgotten.
  v = (await api('PATCH', '/api/settings', { search_url: '' })).body;
  assert.deepEqual([v.search_url, v.search_key, x.settings.read().SEARCH_API_KEY], ['', null, '']);
  const n = searchService.received.length;
  assert.equal(await probe(), null);
  assert.equal(searchService.received.length, n);
});

test('Telegram can be set, changed and removed without a restart', async () => {
  const tg = await fakeTelegram();
  cleanup.push(() => tg.close());
  const s = await setup({ TELEGRAM_URL: tg.env.TELEGRAM_URL, TELEGRAM_WAIT_SECONDS: '0.15' });
  const token = (j: string) => s.app.inject({ method: 'PUT', url: '/api/telegram/token', headers: { authorization: `Bearer ${s.token}` }, payload: { token: j } });
  assert.deepEqual((await s.api('GET', '/api/telegram')).body, { active: false, status: 'stopped', bot: null, accounts: [], erase: false });
  assert.equal((await s.api('POST', '/api/telegram/link')).code, 409);
  assert.equal((await token('anything')).statusCode, 400);
  assert.match((await token('999:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi')).json().error, /does not recognise/);
  const r = await token(TOKEN);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.includes(TOKEN), false);
  await until(async () => (await s.api('GET', '/api/telegram')).body.status === 'connected');
  const { link, qr } = (await s.api('POST', '/api/telegram/link')).body;
  assert.match(qr, /^<svg/);
  const me = tg.account(7);
  me.write(`/start ${link.split('start=')[1]}`);
  await me.read(/account is linked/);
  me.photo((await photos(1))[0]!);
  await me.read(/1 file received/);
  me.tap('Done');
  await me.read(/bill/);
  await token(TOKEN); // the same bot: the accounts stay
  assert.equal((await s.api('GET', '/api/telegram')).body.accounts.length, 1);
  assert.equal((await s.api('PATCH', '/api/telegram', { erase: true })).body.erase, true);
  assert.equal(JSON.parse((await token('')).body).active, false);
  const n = tg.messages.length;
  me.write('/help');
  await new Promise((ok) => setTimeout(ok, 400));
  assert.equal(tg.messages.length, n);
});

test('interface: pages are served, unknown API addresses answer in JSON', async () => {
  const s = await setup();
  const r = await s.app.inject({ url: '/documents/3', headers: { accept: 'text/html' } });
  assert.ok([200, 503].includes(r.statusCode));
  assert.match(r.headers['content-security-policy']!.toString(), /frame-ancestors 'none'/);
  assert.equal((await s.app.inject({ url: '/../package.json' })).body.includes('workspaces'), false);
  assert.equal((await s.api('GET', '/api/nothing')).code, 404);
});
