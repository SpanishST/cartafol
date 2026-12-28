import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { start, tempDir, fakeEngine, photos } from './helpers.ts';

const dir = tempDir(), engine = fakeEngine();
let s: Awaited<ReturnType<typeof start>>;
before(async () => { s = await start(dir, engine); await s.send(await photos(1, 2, 3, 4, 5)); await s.idle(); });
after(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const search = async (q: string, extra = '') => (await s.api('GET', `/api/search?q=${encodeURIComponent(q)}${extra}`)).body;
const first = (r: any) => r.results[0]?.document.title;

test('by meaning and by exact word, regardless of accents', async () => {
  assert.equal(first(await search('broken washer')), 'Washing machine warranty');
  assert.equal(first(await search('power charges')), 'March electricity bill');
  const r = await search('LABOUR decor');
  assert.deepEqual([first(r), r.results[0].page], ['Washing machine warranty', 2]);
  assert.equal((await search('"( OR *')).results.length > 0, true); // no syntax error
});

test('filter by category', async () => {
  assert.deepEqual((await search('washing machine', '&category=Housing')).results.map((r: any) => r.document.category), ['Housing']);
  // Several at once, in the search and in the list.
  const found = async (categories: string) => (await search('washing machine', categories)).results.map((r: any) => r.document.category).sort();
  assert.deepEqual(await found('&category=Housing&category=Purchases'), ['Housing', 'Purchases']);
  assert.deepEqual(await found('&category=Health&category=Purchases'), ['Purchases']);
  const total = async (categories: string) => (await s.api('GET', `/api/documents?${categories}`)).body.total;
  assert.deepEqual([await total(''), await total('category=Housing'), await total('category=Housing&category=Purchases')], [2, 1, 2]);
  assert.equal((await s.api('GET', '/api/search?q=x&category=Nothing')).code, 404);
  assert.equal((await s.api('GET', '/api/search?q=x&category=Housing&category=Nothing')).code, 404);
});

test('engine down: search by words goes on', async () => {
  engine.before = () => { throw new Error('outage'); };
  const r = await search('warranty');
  engine.before = () => {};
  assert.deepEqual([r.by_meaning, first(r)], [false, 'Washing machine warranty']);
});

test('correcting clears the doubt, keeps a record and updates the search', async () => {
  const [d] = (await s.api('GET', '/api/documents?status=to_review')).body.documents;
  const field = (await s.api('GET', `/api/documents/${d.id}`)).body.fields[0];
  const r = await s.api('PATCH', `/api/documents/${d.id}`, { fields: [{ id: field.id, value: '449.00' }], title: 'Turbowash warranty', category: 'housing', date: '2026-02-21' });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.reasons, r.body.category, r.body.fields[0].value], ['filed', [], 'Housing', '449.00']);
  await s.idle();
  assert.equal(first(await search('turbowash')), 'Turbowash warranty');
  assert.equal(s.db.one<{ n: number }>("SELECT count(*) n FROM correction WHERE field = 'price' AND before = '494.00' AND after = '449.00' AND sender_id IS NOT NULL")!.n, 1);
  assert.equal((await s.api('PATCH', `/api/documents/${d.id}`, { date: '2026-02-31' })).code, 400);
  assert.equal((await s.api('PATCH', `/api/documents/${d.id}`, { unknown: 1 })).code, 400);
});

test('categories: create, rename, delete without losing a document', async () => {
  const list = (await s.api('POST', '/api/categories', { name: 'Pets', description: 'Vet, vaccines' })).body;
  assert.equal(list.at(-1).name, 'Other'); // always last
  const id = list.find((d: any) => d.name === 'Pets').id, other = list.at(-1).id;
  assert.equal((await s.api('POST', '/api/categories', { name: 'pets', description: 'x' })).code, 409);
  await s.api('PATCH', '/api/documents/1', { category: 'Pets' });
  assert.equal((await s.api('PATCH', `/api/categories/${id}`, { name: 'Cat' })).code, 200);
  assert.equal((await s.api('DELETE', `/api/categories/${id}`)).code, 400);
  assert.equal((await s.api('DELETE', `/api/categories/${id}?replacement=Health`)).code, 200);
  assert.equal((await s.api('GET', '/api/documents/1')).body.category, 'Health');
  assert.equal((await s.api('DELETE', `/api/categories/${other}?replacement=Purchases`)).code, 409);
});

test('abandoned indexing resumes on start', async () => {
  engine.embed = async () => { throw new Error('absurd answer'); };
  const d = (await s.api('PATCH', '/api/documents/1', { title: 'Power bill' })).body;
  await s.idle();
  assert.equal(d.title, 'Power bill');
  assert.ok(s.db.one('SELECT 1 FROM passage WHERE indexed = 0'));
  await s.close();
  s = await start(dir, fakeEngine());
  await s.idle();
  assert.equal(s.db.one('SELECT 1 FROM passage WHERE indexed = 0'), undefined);
});

test('changing the search model rebuilds the index', async () => {
  await s.close();
  const other = fakeEngine();
  other.embed = async (t) => ({ vectors: t.map((x) => Float32Array.from([/wash|laundry/.test(x) ? 1 : 0, 0.1, 0.1, 0.1])), usage: { cost: 0, input: 0, output: 0, ms: 0 } });
  s = await start(dir, other, 4);
  await s.idle();
  const n = (t: string) => s.db.one<{ n: number }>(`SELECT count(*) n FROM ${t}`)!.n;
  assert.equal(n('meaning'), n('passage'));
  assert.equal(first(await search('washer')), 'Turbowash warranty');
});
