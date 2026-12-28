import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { EngineUnavailable, InvalidReply, NO_USAGE } from '@cartafol/core/engine.ts';
import { pdfFromImages } from '@cartafol/core/pdf.ts';
import sharp from 'sharp';
import { start, tempDir, fakeEngine, until, readPage, readNumber, photos } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const setup = async () => {
  const dir = tempDir(), engine = fakeEngine(), s = await start(dir, engine);
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, engine, ...s };
};
const files = (d: string) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /originals|pages/.test(e.parentPath)).length;

test('5 photos make 2 filed documents with their content', async () => {
  const s = await setup();
  const r = await s.send(await photos(1, 2, 3, 4, 5));
  assert.equal(r.code, 202);
  await s.idle();
  const { body } = await s.api('GET', `/api/uploads/${r.body.id}`);
  assert.equal(body.status, 'done');
  assert.deepEqual(body.documents.map((d: any) => [d.title, d.category, d.sender, d.date, d.pages, d.status]), [
    ['March electricity bill', 'Housing', 'Valley Electricity', '2026-03-18', 3, 'filed'],
    ['Washing machine warranty', 'Purchases', 'Verdier Stores Ltd', null, 2, 'to_review']]);
  // The price that was read (494) does not match the quote (449).
  assert.deepEqual(body.documents[1].reasons, ['price: amount missing from the quote']);
  const d = (await s.api('GET', `/api/documents/${body.documents[0].id}`)).body;
  assert.match(d.content[0].content, /€84\.20/);
  const image = await s.api('GET', `/api/pages/${d.content[0].id}/image`);
  assert.deepEqual([...(image.body as Buffer).subarray(0, 2)], [0xff, 0xd8]);
});

test('nothing gets out without a token', async () => {
  const s = await setup();
  for (const url of ['/api/documents', '/api/status', '/api/unknown']) assert.equal((await s.app.inject({ url })).statusCode, 401, url);
  assert.equal((await s.app.inject({ url: '/api/documents', headers: { authorization: 'Bearer wrong' } })).statusCode, 401);
  assert.equal((await s.app.inject({ url: '/api/health' })).statusCode, 200);
});

test('splits chosen by hand, and a single document', async () => {
  const s = await setup();
  await s.send(await photos(1, 2, 3), { splits: '3' });
  await s.idle(); // uploads are read in parallel: without waiting, the second one can finish first
  await s.send(await photos(4, 6, 7), { splits: '' });
  await s.idle();
  assert.deepEqual(s.db.all<{ n: number }>('SELECT count(*) n FROM page GROUP BY document_id ORDER BY document_id').map((l) => l.n), [2, 1, 3]);
});

test('duplicates and repeated upload', async () => {
  const s = await setup(), id = crypto.randomUUID(), p = await photos(1, 2);
  await s.send([...p, p[0]!], { id });
  await s.idle();
  assert.equal(s.db.one<{ n: number }>('SELECT count(*) n FROM page')!.n, 2);
  const again = await s.send(p, { id });
  assert.equal(again.code, 200);
  assert.equal(again.body.status, 'done');
  await s.send(await photos(4), { id }); // same upload, another file: ignored without leaving a trace
  assert.equal(files(s.dir), 4);
  const other = await s.send(p);
  assert.equal(other.body.status, 'duplicate');
  assert.equal(other.body.duplicates[0].upload, id);
});

test('a long upload is read in batches, a paid batch is not read again', async () => {
  const s = await setup();
  let n = 0;
  s.engine.before = (name) => { if (name === 'extraction' && ++n === 2) throw new EngineUnavailable('outage'); };
  await s.send(await photos(1, 2, 3, 4, 5, 6, 7, 8));
  await s.idle();
  assert.equal(n, 3); // batch 1, batch 2 failing, batch 2 alone
  assert.equal(s.db.one<{ n: number }>('SELECT count(*) n FROM page WHERE content IS NULL')!.n, 0);
});

test('engine down: wait without losing anything, and the reason is visible', async () => {
  const s = await setup();
  let outage = true;
  s.engine.before = () => { if (outage) throw new EngineUnavailable('out of credit'); };
  const { body } = await s.send(await photos(1));
  await until(() => s.db.one('SELECT 1 FROM task WHERE waits >= 4')); // more than the number of attempts allowed
  assert.deepEqual(((e) => [e.status, e.waiting_reason])((await s.api('GET', `/api/uploads/${body.id}`)).body), ['reading', 'out of credit']);
  outage = false;
  await s.idle();
  assert.equal((await s.api('GET', `/api/uploads/${body.id}`)).body.status, 'done');
});

test('classification failed: document to review, but readable and searchable', async () => {
  const s = await setup();
  s.engine.before = (name) => { if (name === 'classification') throw new InvalidReply('not JSON', NO_USAGE); };
  const { body } = await s.send(await photos(4));
  await s.idle();
  const [d] = (await s.api('GET', `/api/uploads/${body.id}`)).body.documents;
  assert.equal(d.status, 'to_review');
  assert.equal(d.category, 'Other');
  assert.equal((await s.api('GET', '/api/search?q=40-218')).body.results[0].document.id, d.id);
});

test('refused or damaged files', async () => {
  const s = await setup();
  const text = await s.send([...(await photos(1)), Buffer.from('hello')]);
  assert.equal(text.code, 415);
  assert.equal(files(s.dir), 0, 'no orphan file');
  assert.equal((await s.send([])).code, 400);
  const broken = await s.send([Buffer.from('%PDF-1.4 anything')]);
  assert.equal(broken.code, 202);
  await s.idle();
  const e = (await s.api('GET', `/api/uploads/${broken.body.id}`)).body;
  assert.deepEqual([e.status, e.error], ['failed', 'This PDF cannot be read.']);
  assert.equal((await s.api('POST', `/api/uploads/${broken.body.id}/retry`)).body.status, 'reading');
  await s.idle();
  assert.equal((await s.api('DELETE', `/api/uploads/${broken.body.id}`)).code, 204);
  assert.equal(files(s.dir), 0);
});

test('deleting a document erases its files and its index', async () => {
  const s = await setup();
  await s.send(await photos(1, 4));
  await s.idle();
  assert.equal(files(s.dir), 4);
  // Reduced images are made on request, kept, and go away with their page.
  const thumbnail = async () => { const r = await s.api('GET', '/api/pages/1/image?width=160'); assert.equal(r.code, 200); return r.body as Buffer; };
  const [a, b] = await Promise.all([thumbnail(), thumbnail()]);
  assert.deepEqual([a, await thumbnail()], [b, b]);
  assert.equal((await s.api('GET', '/api/pages/1/image?width=480')).code, 200);
  assert.equal(files(s.dir), 6);
  assert.equal((await s.api('DELETE', '/api/documents/1')).code, 204);
  assert.equal(files(s.dir), 2);
  assert.equal((await s.api('DELETE', '/api/documents/2')).code, 204);
  assert.equal(files(s.dir), 0);
  for (const t of ['upload', 'file', 'page', 'field', 'passage', 'words', 'meaning']) assert.equal(s.db.one<{ n: number }>(`SELECT count(*) n FROM ${t}`)!.n, 0, t);
  assert.equal((await s.send(await photos(1))).code, 202, 'it can be sent again');
  await s.idle();
  assert.ok(fs.existsSync(path.join(s.dir, 'cartafol.db')));
});

test('photo cropped from the corners given by the model, then made whole again', async () => {
  const s = await setup(), d = s.engine.ask, corners = [[200, 200], [800, 200], [800, 800], [200, 800]].map(([x, y]) => ({ x, y }));
  s.engine.ask = async (x) => {
    if (x.name !== 'extraction') return d.call(s.engine, x) as never;
    const pages = await Promise.all(x.images!.map(async (i) => { const n = await readNumber(i); return { ...readPage(n), corners: n === 2 ? 'unreadable' : n === 3 ? [] : corners }; }));
    return { value: x.schema.parse({ pages }), usage: { cost: 0, input: 0, output: 0, ms: 0 } };
  };
  const size = async (id: number) => { const m = await sharp((await s.api('GET', `/api/pages/${id}/image`)).body).metadata(); return [m.width, m.height]; };
  await s.send(await photos(1, 2, 3));
  await s.idle();
  const [{ id }] = (await s.api('GET', '/api/documents')).body.documents, { content } = (await s.api('GET', `/api/documents/${id}`)).body;
  assert.deepEqual(content.map((p: any) => p.cropped), [true, false, false], 'malformed corners do not make the reading fail');
  assert.deepEqual(await size(content[0].id), [37, 49]);
  assert.deepEqual(await size(content[1].id), [60, 80]);
  assert.equal(files(s.dir), 7); // 3 originals, 3 photos, 1 crop

  const image = (etag?: string) => s.app.inject({ url: `/api/pages/${content[0].id}/image`, headers: { authorization: `Bearer ${s.token}`, ...(etag ? { 'if-none-match': etag } : {}) } });
  const etag = (await image()).headers.etag as string;
  assert.equal((await image(etag)).statusCode, 304);
  const after = await s.api('DELETE', `/api/pages/${content[0].id}/crop`);
  assert.equal(after.body.content[0].cropped, false);
  assert.equal((await image(etag)).statusCode, 200, 'the old image kept by the browser is no longer valid');
  assert.deepEqual(await size(content[0].id), [60, 80]);
  assert.equal(files(s.dir), 6);
  assert.equal((await s.api('DELETE', `/api/pages/${content[0].id}/crop`)).code, 404);

  // A PDF is never cropped, and deleting a cropped document leaves nothing.
  await s.send([await pdfFromImages(await photos(6))]);
  await s.send(await photos(7));
  await s.idle();
  const docs = (await s.api('GET', '/api/documents')).body.documents;
  const cropped = (await Promise.all(docs.map(async (x: any) => (await s.api('GET', `/api/documents/${x.id}`)).body.content))).flat().filter((p: any) => p.cropped);
  assert.equal(cropped.length, 1);
  for (const x of docs) await s.api('DELETE', `/api/documents/${x.id}`);
  assert.equal(files(s.dir), 0);
});
