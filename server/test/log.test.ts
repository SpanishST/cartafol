import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import type { LogEvent, LogPage } from '@cartafol/core/shared/contract.ts';
import { readConfig } from '../src/config.ts';
import { openDatabase } from '../src/database.ts';
import { concerning, createLog, redact } from '../src/log.ts';
import { createServer } from '../src/server.ts';
import { classifyText, CONTENTS, DIM, fakeEngine, photos, start, tempDir, until, vector } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const texts = (p: LogPage) => p.events.map((e) => e.text).reverse();

test('the log tells the whole story of a document, and who did what', async () => {
  const dir = tempDir(), s = await start(dir, fakeEngine());
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const read = async (q = ''): Promise<LogPage> => (await s.api('GET', `/api/events${q}`)).body;
  assert.deepEqual(texts(await read()), ['Cartafol started']);

  const e = (await s.send(await photos(1, 2, 3, 4, 5))).body;
  await s.idle();
  const all = texts(await read());
  for (const x of ['5 files received', 'photo 1.png prepared: 1 page', '2 documents found in these pages', 'Filed in Housing', 'Filed in Purchases, with something to review']) assert.ok(all.includes(x), `${x} in ${all.join(' / ')}`);
  assert.ok(all.some((x) => /^Pages 1 to \d read$/.test(x)));
  const received = (await read()).events.find((x) => x.text === '5 files received')!;
  assert.deepEqual([received.by, received.subject, received.details[0]!.label], ['Access token', { text: 'photo 1.png (+4)', document: null }, 'Files']);
  const doubt = (await read()).events.find((x) => /something to review/.test(x.text))!;
  assert.deepEqual([doubt.by, doubt.subject!.text, doubt.details.map((d) => `${d.label}: ${d.value}`)], [null, 'Washing machine warranty', ['Doubts: Price to confirm']], 'a job does not belong to whoever sent the document');

  // The history of a single document includes its upload, not its neighbours.
  const { documents } = (await s.api('GET', `/api/uploads/${e.id}`)).body, [bill, warranty] = documents;
  await s.api('PATCH', `/api/documents/${bill.id}`, { title: 'Secret title', sender: 'Somebody' });
  await s.idle();
  const story = texts(await read(`?document=${bill.id}`));
  assert.ok(story.includes('5 files received') && story.includes('Filed in Housing') && !story.some((x) => /Purchases/.test(x)));
  assert.equal((await read(`?document=${bill.id}`)).events.find((x) => x.text === 'Document corrected')!.details[0]!.value, 'Title, Sender');
  assert.equal((await read('?limit=1')).more, true);

  await s.api('DELETE', `/api/documents/${warranty.id}`);
  const [deleted] = (await read('?area=documents&limit=1')).events;
  assert.deepEqual([deleted!.text, deleted!.subject, deleted!.details[0]!.value], ['Document deleted', { text: 'Deleted document', document: null }, 'Washing machine warranty']);

  // Refused file, wrong token: visible as problems. What was read stays out of the log.
  assert.equal((await s.send([Buffer.from('not an image')])).code, 415);
  assert.equal((await s.app.inject({ method: 'GET', url: '/api/documents', headers: { authorization: 'Bearer wrong' } })).statusCode, 401);
  const problems = await read('?show=problems');
  assert.deepEqual(texts(problems).map((x) => x.split('.')[0]), ['File refused', 'Access refused to 127']);
  assert.doesNotMatch(JSON.stringify(s.db.all('SELECT * FROM event')), /Parts, labour|84\.20|Secret title|Bearer wrong/);
  const file = await s.app.inject({ method: 'GET', url: '/api/events/export?language=fr', headers: { authorization: `Bearer ${s.token}` } });
  assert.match(file.headers['content-disposition'] as string, /cartafol-log-\d{4}-\d\d-\d\d\.txt/);
  assert.match(file.body, /INFO {4}documents 5 fichiers reçus \| photo 1\.png \(\+2\) \| Jeton d’accès \| Fichiers\s?: photo 1\.png/);

  // A linked phone sends documents, but does not read the log.
  const phone = (await s.app.inject({ method: 'POST', url: '/api/devices', payload: { code: new URL((await s.api('POST', '/api/devices/link', { address: 'http://x' })).body.link).searchParams.get('code'), name: 'Pixel' } })).json();
  assert.equal((await s.app.inject({ method: 'GET', url: '/api/events', headers: { authorization: `Bearer ${phone.token}` } })).statusCode, 403);
  assert.ok(texts(await read('?area=access')).includes('Phone linked: Pixel'));
});

test('service in trouble: every attempt is logged, the key is not, and what lasts is counted', async () => {
  const KEY = 'my-very-secret-key', dir = tempDir();
  let answer: (name: string | undefined) => [number, object] | null = () => [503, { error: { code: 503, message: 'overloaded' } }];
  const fake = http.createServer(async (req, res) => {
    let t = ''; for await (const c of req) t += c;
    const d = JSON.parse(t), name = d.response_format?.json_schema.name, special = answer(name);
    res.setHeader('Content-Type', 'application/json');
    if (special) { res.statusCode = special[0]; res.end(JSON.stringify(special[1])); return; }
    const v = name === 'extraction' ? { pages: [{ content: CONTENTS[1], starts_document: true }] } : name ? classifyText(d.messages[1].content[0].text) : null;
    res.end(JSON.stringify({ id: 'gen-42', provider: 'Some host', usage: { cost: 0.001, prompt_tokens: 1200, completion_tokens: 80 }, ...(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }] } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vector(x) })) }) }));
  }).listen(0, '127.0.0.1');
  await once(fake, 'listening');
  const printed: string[] = [];
  const s = await createServer(readConfig({ CARTAFOL_DATA: dir, CARTAFOL_LANGUAGE: 'en', SEARCH_DIMENSIONS: String(DIM), OPENROUTER_URL: `http://127.0.0.1:${(fake.address() as { port: number }).port}`, OPENROUTER_API_KEY: KEY }), { delayMs: 20, pauseMs: 1, print: (l) => printed.push(l) });
  cleanup.push(async () => { await s.close(); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const api = async (method: 'GET' | 'POST', url: string) => { const r = await s.app.inject({ method, url, headers: { authorization: `Bearer ${s.token}` } }); return r.body ? r.json() : null; };
  const find = async (x: RegExp): Promise<LogEvent | undefined> => ((await api('GET', '/api/events')) as LogPage).events.find((e) => x.test(e.text));
  const value = (e: LogEvent, label: string) => e.details.find((d) => d.label === label)?.value;

  const body = new FormData(); body.append('f', new Blob([new Uint8Array((await photos(1))[0]!)]), 'a.png');
  const q = new Request('http://x', { method: 'POST', body });
  await s.app.inject({ method: 'POST', url: '/api/uploads', headers: { authorization: `Bearer ${s.token}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) });

  await until(async () => (await find(/^Reading pages: a new attempt will follow\. .*overloaded/))?.times === 2);
  const outage = (await find(/^OpenRouter, error 503: overloaded$/))!;
  assert.ok(outage.times >= 8, 'four attempts each time, in a single event');
  assert.deepEqual([outage.level, outage.subject!.text, value(outage, 'Purpose')], ['warning', 'a.png', 'Reading pages']);
  assert.equal((await api('GET', '/api/status')).unseen_errors, 0, 'it may come back by itself');

  // A refused key does not come back by itself. The service quotes it: it must not end up in the log.
  answer = () => [401, { error: { code: 401, message: `Incorrect API key: ${KEY}` } }];
  await until(() => find(/^Reading pages: on hold until this is solved/));
  assert.equal((await find(/on hold/))!.level, 'error');
  assert.ok((await api('GET', '/api/status')).unseen_errors > 0);
  const { jobs } = await api('GET', '/api/events') as LogPage;
  assert.deepEqual([jobs.length, jobs[0]!.step, jobs[0]!.subject!.text], [1, 'Reading pages', 'a.png']);

  // An answer out of format, then everything works again.
  let bad = 1;
  answer = (name) => (name === 'extraction' && bad-- > 0 ? [200, { choices: [{ finish_reason: 'stop', message: { content: 'Sorry' } }] }] : null);
  await until(() => !s.db.one('SELECT 1 FROM task'));
  assert.match((await find(/does not have the expected format/))!.text, /it is not valid JSON/);
  const good = (await find(/^The model has answered$/))!;
  assert.deepEqual([value(good, 'Provider'), value(good, 'Tokens sent'), value(good, 'Cost'), value(good, 'Request')], ['Some host', '1,200', '$0.0010', 'gen-42']);
  await api('POST', '/api/events/seen');
  assert.equal((await api('GET', '/api/status')).unseen_errors, 0);

  // Search falls back on words: the log says so, without what was searched for.
  answer = (name) => (name ? null : [401, { error: { code: 401, message: 'no' } }]);
  assert.equal((await api('GET', '/api/search?q=confidential')).by_meaning, false);
  assert.ok(await find(/^Search by meaning did not answer, only the exact words were searched\./));
  const everything = JSON.stringify(s.db.all('SELECT * FROM event')) + printed.join('\n');
  assert.doesNotMatch(everything, new RegExp(`${KEY}|confidential`));
  assert.match(everything, /Incorrect API key: •••/);
  assert.ok(printed.some((l) => /ERROR {3}documents Reading pages: on hold/.test(l)));
});

test('unexpected error: the page says where to look, the log has the details', async () => {
  const dir = tempDir(), s = await start(dir, fakeEngine());
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  s.db.run('ALTER TABLE sender RENAME TO lost');
  const r = await s.api('GET', '/api/documents');
  assert.deepEqual([r.code, r.body.error], [500, 'Internal error, see the Log page.']);
  const [e] = (await s.api('GET', '/api/events')).body.events as LogEvent[];
  assert.match(e!.text, /^Internal error: no such table/);
  assert.deepEqual([e!.level, e!.details.map((d) => d.label), e!.details[0]!.value], ['error', ['Request', 'Technical details'], 'GET /api/documents']);
});

test('the log survives a restart, notices an abrupt stop, and forgets what is old', async () => {
  const dir = tempDir(), open = () => start(dir, fakeEngine(), DIM, { LOG_DAYS: '30' });
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  let s = await open();
  await s.close();
  s = await open();
  assert.deepEqual(texts((await s.api('GET', '/api/events')).body), ['Cartafol started', 'Cartafol stopped', 'Cartafol started']);
  await s.close();
  // As after a power cut, a long time ago.
  const db = new DatabaseSync(path.join(dir, 'cartafol.db'));
  db.exec("INSERT INTO setting VALUES ('running', 'x'); UPDATE event SET last_at = '2020-01-01T00:00:00.000Z'");
  db.close();
  s = await open();
  const p = (await s.api('GET', '/api/events')).body as LogPage;
  assert.deepEqual(p.events.map((e) => [e.level, e.text.split(':')[0]]), [['info', 'Cartafol started'], ['warning', 'Cartafol had stopped without warning']]);
  await s.close();
});

test('a database without a log gets one, and keeps the rest', () => {
  const dir = tempDir(), file = path.join(dir, 'cartafol.db');
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  openDatabase(dir).close();
  const old = new DatabaseSync(file);
  old.exec("DROP TABLE event; INSERT INTO space (name) VALUES ('Work'); PRAGMA user_version = 9");
  old.close();
  const b = openDatabase(dir);
  assert.deepEqual([b.one<{ user_version: number }>('PRAGMA user_version')!.user_version, b.one<{ n: number }>('SELECT count(*) n FROM space')!.n, b.all('SELECT * FROM event')], [10, 2, []]);
  b.close();
});

test('repetitions: counted while it lasts, a new event once it had worked again', () => {
  const dir = tempDir(), b = openDatabase(dir), log = createLog(b, { days: 90, secrets: () => [] });
  cleanup.push(() => { b.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const fail = (upload: string) => log.warning('telegram', 'File refused. {reason}', { upload, params: { reason: 'x' } });
  fail('a'); fail('a'); fail('b'); fail('a');
  log.info('telegram', 'Telegram is answering again', { upload: 'a' });
  fail('a');
  concerning({ by: () => 'Anna' }, () => fail('a'));
  assert.deepEqual(b.all<{ upload_id: string; times: number }>("SELECT upload_id, times FROM event WHERE level = 'warning' ORDER BY id").map((x) => [x.upload_id, x.times]), [['a', 3], ['b', 1], ['a', 1], ['a', 1]]);
  // A log that cannot be written never stops what it reports on.
  b.run('DROP TABLE event');
  const said = console.error; console.error = () => {};
  try { log.info('system', 'Cartafol started'); } finally { console.error = said; }
});

test('what the server prints stays in English, the web page follows its reader', async () => {
  const dir = tempDir(), printed: string[] = [];
  const s = await createServer(readConfig({ CARTAFOL_DATA: dir, CARTAFOL_LANGUAGE: 'fr', SEARCH_DIMENSIONS: String(DIM) }), { engine: fakeEngine(), print: (l) => printed.push(l) });
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  assert.match(printed.join('\n'), /INFO +system +Cartafol started \| Version: \d+\.\d+\.\d+$/m);
  const page = (await s.app.inject({ url: '/api/events', headers: { authorization: `Bearer ${s.token}`, 'accept-language': 'fr' } })).json() as LogPage;
  assert.ok(texts(page).includes('Cartafol a démarré'), JSON.stringify(page));
});

test('secrets are removed even when they are not in the settings', () => {
  assert.equal(redact('https://x/bot123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi/getMe, Authorization: Bearer abc.def, sk-or-v1-0123456789abcdef, p4ssw0rd!', ['p4ssw0rd!']), 'https://x/bot•••/getMe, Authorization: •••, •••, •••');
});
