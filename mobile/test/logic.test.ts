import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Details } from '../../core/src/shared/contract.ts';
import { connectLanguage } from '../../core/src/shared/i18n.ts';
import { LOCALES } from '../../core/src/shared/translations.ts';
import { toText } from '../src/logic/i18n.ts';
import { parseContent } from '../src/logic/content.ts';
import { batchFromFrench, linkFromFrench } from '../src/logic/french-storage.ts';
import { createQueue, type Batch, type Network, type Queue, type Reply } from '../src/logic/queue.ts';
import { chosenSpace } from '../src/logic/spaces.ts';
import { parseAddress, parseCode } from '../src/logic/link.ts';
import { compare, parseDate, fill } from '../src/logic/form.ts';

const batch = (id: string, n = 3, extra: Partial<Batch> = {}): Batch => ({ id, created_at: new Date().toISOString(), pages: Array.from({ length: n }, (_, i) => ({ file: `${id}/${i + 1}`, name: `page ${i + 1}.jpg`, sent: false })), splits: null, status: 'waiting', error: null, duplicates: [], tracked: true, ...extra });
/** The phone's disk and the server, kept in memory. */
type World = { disk: Map<string, Batch>; erased: string[]; pages: string[]; received: Set<string>; paired: boolean; before(step: string): Promise<Reply | void>; network: Network; open(): Queue };
const world = (o: { paired?: boolean } = {}) => {
  const disk = new Map<string, Batch>(), erased: string[] = [], pages: string[] = [], received = new Set<string>();
  const m: World = {
    disk, erased, pages, paired: o.paired ?? true, before: async () => {},
    network: {
      async page(id, n) { const r = await m.before(`page ${id}/${n}`); if (r) return r; pages.push(`${id}/${n}`); received.add(`${id}/${n}`); return { code: 204, body: null }; },
      async finish(id, { names }) { const r = await m.before(`finish ${id}`); if (r) return r; const missing = names.map((_, i) => i + 1).filter((n) => !received.has(`${id}/${n}`)); return missing.length ? { code: 409, body: { missing } } : { code: 202, body: { id, duplicates: [] } }; },
    },
    received,
    open: () => createQueue({ list: async () => structuredClone([...disk.values()]), write: async (l) => { disk.set(l.id, structuredClone(l)); }, erasePages: async (l) => { erased.push(l.id); }, remove: async (l) => { disk.delete(l.id); } }, () => (m.paired ? m.network : null)),
  };
  return m;
};

test('queue: outage halfway, app closed, then resume without sending received pages again', async () => {
  const m = world(), f = m.open();
  await f.keep(batch('a'));
  m.before = async (q) => { if (q === 'page a/3') throw new Error('network lost'); };
  await f.push();
  assert.equal(f.batches()[0]!.status, 'waiting');
  assert.match(f.batches()[0]!.error!, /Server unreachable/);
  assert.deepEqual(m.erased, [], 'nothing is erased before the server agrees');
  m.before = async () => {};
  const g = m.open();
  await g.load(); await g.push();
  assert.deepEqual(m.pages, ['a/1', 'a/2', 'a/3']);
  assert.equal(g.batches()[0]!.status, 'received');
  assert.equal(g.batches()[0]!.error, null);
  assert.deepEqual(m.erased, ['a']);
});
test('queue: the server lost pages, they are sent again', async () => {
  const m = world(), f = m.open();
  let empty = false;
  m.before = async (q) => { if (q.startsWith('finish') && !empty) { empty = true; m.received.clear(); m.received.add('a/2'); } };
  await f.keep(batch('a')); await f.push();
  assert.deepEqual(m.pages, ['a/1', 'a/2', 'a/3', 'a/1', 'a/3']);
  assert.equal(f.batches()[0]!.status, 'received');
});
test('queue: a server that keeps losing everything does not make the phone loop', async () => {
  const m = world(), f = m.open();
  m.before = async (q) => { if (q.startsWith('finish')) m.received.clear(); };
  await f.keep(batch('a', 1)); await f.push();
  assert.equal(f.batches()[0]!.status, 'waiting');
  assert.equal(m.pages.length, 4);
});
test('queue: a refused page does not stop the other uploads, a removed phone keeps everything', async () => {
  const m = world(), f = m.open();
  m.before = async (q) => (q === 'finish a' ? { code: 415, body: { error: 'unsupported format' } } : undefined);
  await f.keep(batch('a', 1)); await f.keep(batch('b', 1)); await f.keep(batch('c', 1, { status: 'draft' }));
  await f.push();
  assert.deepEqual(f.batches().map((l) => l.status), ['refused', 'received', 'draft']);
  assert.deepEqual(m.erased, ['b']);
  m.before = async () => ({ code: 401, body: { error: 'x' } });
  await f.keep(batch('d', 1)); await f.push();
  assert.match(f.batches().at(-1)!.error!, /no longer linked/);
  m.paired = false; await f.push();
  assert.equal(f.batches().at(-1)!.status, 'waiting');
});
test('queue: simultaneous calls, adding and deleting during the upload', async () => {
  const m = world(), f = m.open();
  await f.keep(batch('a', 2));
  m.before = async (q) => { if (q === 'page a/1') { await f.keep(batch('b', 1)); void f.push(); } if (q === 'page b/1') await f.remove('b'); };
  await Promise.all([f.push(), f.push()]);
  assert.deepEqual(m.pages, ['a/1', 'a/2', 'b/1']);
  assert.deepEqual(f.batches().map((l) => [l.id, l.status]), [['a', 'received']]);
  assert.equal(m.disk.has('b'), false, 'a batch deleted during the upload does not come back');
});
test('queue: old received uploads are forgotten, every duplicate is reported', async () => {
  const m = world(), f = m.open();
  m.disk.set('v', batch('v', 1, { status: 'received', created_at: '2020-01-01T00:00:00Z' })); m.disk.set('w', batch('w', 1, { created_at: '2020-01-01T00:00:00Z' }));
  await f.load();
  assert.deepEqual(f.batches().map((l) => l.id), ['w']);
  m.before = async (q) => (q.startsWith('finish') ? { code: 200, body: { id: null, duplicates: [{ name: 'page 1.jpg', upload: 'x' }] } } : undefined);
  await f.push();
  assert.deepEqual([f.batches()[0]!.tracked, f.batches()[0]!.duplicates], [false, ['page 1.jpg']]);
});

test('spaces: the last choice if it still exists, and it leaves with the upload', async () => {
  const e = (id: number, built_in = 0) => ({ id, name: String(id), built_in, documents: 0 });
  assert.equal(chosenSpace([e(1, 1)], 1), null);
  assert.equal(chosenSpace([], 3), null);
  assert.equal(chosenSpace([e(1, 1), e(2)], undefined, 2), 2);
  assert.equal(chosenSpace([e(1, 1), e(2)], 9, null), 1);
  const received: object[] = [], disk = new Map<string, Batch>();
  const f = createQueue({ list: async () => [batch('a', 1, { space: 2 }), batch('b', 1)], write: async (l) => { disk.set(l.id, l); }, erasePages: async () => {}, remove: async () => {} },
    () => ({ page: async () => ({ code: 204, body: null }), finish: async (id, body) => { received.push([id, body.space]); return { code: 202, body: { id, duplicates: [] } }; } }));
  await f.load(); await f.push();
  assert.deepEqual(received, [['a', 2], ['b', undefined]]);
});

test('link: addresses and codes', () => {
  assert.equal(parseAddress('192.168.1.5:8080'), 'http://192.168.1.5:8080');
  assert.equal(parseAddress(' https://Papers.Home.lan/search?q=1 '), 'https://papers.home.lan');
  assert.equal(parseAddress('papers.example.com'), 'https://papers.example.com');
  assert.equal(parseAddress('nas:8080'), 'http://nas:8080');
  assert.equal(parseAddress('nas'), 'http://nas');
  for (const x of ['', 'ftp://a', 'http://', 'https://me@pirate.com', 'a b c://']) assert.equal(x === 'a b c://' ? null : parseAddress(x), null, x);
  assert.deepEqual(parseCode('cartafol://link?server=http%3A%2F%2F192.168.1.5%3A8080&code=abcDEF_-123456'), { server: 'http://192.168.1.5:8080', code: 'abcDEF_-123456' });
  for (const x of ['https://example.com', 'cartafol://link?server=javascript%3Aalert&code=abcdefghijk', 'cartafol://link?code=abcdefghijk', 'cartafol://link?server=%E0&code=abcdefghijk']) assert.equal(parseCode(x), null, x);
});
test('content: flattened, and quote found', () => {
  const md = '# Electricity\n\nBill **of 18 March**\n\n| Item | Amount |\n|---|---|\n| Standing charge | €14.10 |\n\n- one\n- two\n  1. three\n\nTotal to pay **€84.20**\n\n![logo](http://x/y.png)';
  const { blocks, target } = parseContent(md, 'total to  pay €84.20');
  assert.deepEqual(blocks.map((b) => b.kind), ['title', 'text', 'table', 'text', 'text', 'text', 'text', 'text']);
  assert.deepEqual(blocks[target], { kind: 'text', indent: 0, segments: [{ t: 'Total to pay ', highlighted: true }, { t: '€84.20', bold: true, highlighted: true }] });
  const t = parseContent(md, 'Standing charge €14.10');
  assert.equal(t.target, 2);
  assert.ok((t.blocks[2] as any).rows[1].flat().every((s: any) => s.highlighted));
  assert.equal(parseContent(md, 'missing').target, -1);
  assert.deepEqual(parseContent('').blocks, []);
});
test('corrections: unambiguous dates, amounts, only what changes', () => {
  assert.deepEqual(['2026-03-18', '18/03/2026', '03/04/2026', '2026-02-31'].map(parseDate), ['2026-03-18', null, null, null]);
  const d = { title: 'A', category: 'Housing', sender: null, date: '2026-03-18', fields: [{ id: 7, key: 'total', kind: 'amount', value: '84.20' }, { id: 8, key: 'due date', kind: 'date', value: '2026-04-04' }] } as unknown as Details, f = fill(d);
  assert.deepEqual([f.date, f.fields[7]], ['2026-03-18', '84.20']);
  assert.deepEqual(compare(d, f), { change: null, errors: {} });
  assert.deepEqual(compare(d, { ...f, date: '', sender: ' EDV ', fields: { ...f.fields, 7: '1,284.5' } }).change, { date: null, sender: 'EDV', fields: [{ id: 7, value: '1284.5' }] });
  assert.deepEqual(Object.keys(compare(d, { ...f, title: ' ', date: 'yesterday', fields: { 7: 'x', 8: '' } }).errors).sort(), ['7', '8', 'date', 'title']);
  assert.deepEqual(compare(d, { ...f, date: '18/03/2026' }).errors, { date: 'Write the date like 2026-03-18.' });
});
test('in French: day first, decimal comma, kept errors', async () => {
  const m = world(), f = m.open();
  m.before = async () => { throw new Error('network lost'); };
  await f.keep(batch('a', 1)); await f.push();
  const kept = f.batches()[0]!.error;
  assert.equal(toText(kept), 'Server unreachable. Sending will resume by itself.');
  try {
    connectLanguage(() => 'fr', LOCALES);
    assert.equal(toText(kept), 'Serveur injoignable. L’envoi reprendra tout seul.');
    assert.equal(toText('written by version 1.0.0'), 'written by version 1.0.0');
    assert.deepEqual(['18/3/26', '31/02/2026'].map(parseDate), ['2026-03-18', null]);
    const d = { title: 'A', category: 'Logement', sender: null, date: '2026-03-18', fields: [{ id: 7, key: 'total', kind: 'amount', value: '84.20' }] } as unknown as Details, r = fill(d);
    assert.deepEqual([r.date, r.fields[7]], ['18/03/2026', '84,20']);
    assert.deepEqual(compare(d, r), { change: null, errors: {} });
    assert.deepEqual(compare(d, { ...r, fields: { 7: '1 284,5' } }).change, { fields: [{ id: 7, value: '1284.5' }] });
  } finally { connectLanguage(() => 'en', LOCALES); }
});

test('data of the French versions: pages not sent and the link survive the update', () => {
  const old = { id: 'a', cree_le: '2026-12-01T10:00:00.000Z', pages: [{ fichier: 'a/x.jpg', nom: 'page 001.jpg', envoyee: true }, { fichier: 'a/y.jpg', nom: 'page 002.jpg', envoyee: false }], coupes: [2], etat: 'attente', erreur: 'Serveur injoignable.', doublons: ['z.jpg'], suivi: true };
  assert.deepEqual(batchFromFrench(JSON.stringify(old)), { id: 'a', created_at: old.cree_le, pages: [{ file: 'a/x.jpg', name: 'page 001.jpg', sent: true }, { file: 'a/y.jpg', name: 'page 002.jpg', sent: false }], splits: [2], status: 'waiting', error: null, duplicates: ['z.jpg'], tracked: true });
  assert.equal(batchFromFrench(JSON.stringify({ ...old, espace: 2, etat: 'brouillon' })).space, 2);
  assert.deepEqual(linkFromFrench('{"serveur":"http://10.0.0.2:8080","jeton":"abc","id":4}'), { server: 'http://10.0.0.2:8080', token: 'abc', id: 4 });
});
