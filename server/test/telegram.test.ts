import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { EngineUnavailable } from '@cartafol/core/engine.ts';
import { pdfFromImages } from '@cartafol/core/pdf.ts';
import { readConfig } from '../src/config.ts';
import { createServer } from '../src/server.ts';
import { fakeTelegram, TOKEN } from './fake-telegram.ts';
import { classifyText, start, DIM, tempDir, fakeEngine, until, readPage, readNumber, photos } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const setup = async (env: Record<string, string> = {}) => {
  const dir = tempDir(), engine = fakeEngine(), tg = await fakeTelegram();
  let s!: Awaited<ReturnType<typeof start>>, address = '';
  const launch = async () => { s = await start(dir, engine, DIM, { ...tg.env, ...env }, (l) => { address = l; }); };
  await launch();
  await until(() => address);
  cleanup.push(async () => { await s.close(); tg.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const code = address.split('start=')[1]!, me = tg.account(7);
  const link = async () => { me.write(`/start ${code}`); await me.read(/Your account is linked/); };
  /** Waits for the counter, then taps "Done". */
  const finish = async (n: number, after = 0) => { const m = await me.read(new RegExp(`${n} files? received`), after); me.tap('Done', m); return m.id; };
  return { dir, engine, tg, me, code, link, finish, s: () => s, restart: async () => { await s.close(); await launch(); } };
};
const leftovers = (d: string) => (fs.existsSync(`${d}/inbox`) ? fs.readdirSync(`${d}/inbox`).length : 0);

test('linking: one code, once; a stranger or a group receives nothing', { concurrency: true }, async () => {
  const t = await setup(), unknown = t.tg.account(99);
  unknown.write('/start'); unknown.write('/start wrong-code'); unknown.write('hello'); unknown.photo((await photos(1))[0]!);
  await t.link();
  unknown.write(`/start ${t.code}`); // already used
  t.me.write('/recent', { chat: { id: -5, type: 'group', title: 'g' } });
  t.me.write('/help');
  await t.me.read(/see the latest/, t.me.last()!.id);
  assert.deepEqual([...new Set(t.tg.messages.map((m) => m.chat))], [7]);
  assert.deepEqual([...new Set(t.tg.calls.filter((a) => a.body.chat_id).map((a) => a.body.chat_id))], [7]);
  assert.equal(t.tg.calls.some((a) => a.method === 'getFile'), false, "a stranger's photo is not downloaded");
  // Removing the account makes it unknown.
  const [c] = (await t.s().api('GET', '/api/telegram')).body.accounts;
  assert.equal((await t.s().api('DELETE', `/api/telegram/accounts/${c.id}`)).code, 200);
  const n = t.tg.messages.length;
  t.me.write('/help');
  await until(() => t.tg.pending() === 0);
  assert.equal(t.tg.messages.length, n);
});

test('an album becomes a document, can be found, opened and corrected', { concurrency: true }, async () => {
  const t = await setup();
  await t.link();
  const [first] = (await photos(1, 2, 3)).map((p) => t.me.photo(p));
  await t.finish(3);
  const card = await t.me.read(/March electricity bill/);
  assert.match(card.text, /3 pages/);
  assert.match(card.text, /18 March 2026/);
  assert.match(card.text, /Total amount: €84\.20/);
  assert.equal(card.replyTo, first);
  await until(() => !t.me.visible().some((m) => /^Reading your/.test(m.text)));
  assert.equal(leftovers(t.dir), 0);

  t.me.write('power charges');
  const found = await t.me.read(/1\. March electricity bill/);
  assert.match(found.text, /Housing, page 1/);
  t.me.tap('Open 1', found);
  await until(() => t.me.last()!.file);
  const pdf = t.me.last()!;
  assert.equal(pdf.file!.name, 'March electricity bill.pdf');
  assert.equal(pdf.file!.content.toString('latin1').match(/\/Type\/Page\//g)!.length, 3);

  // Correct by replying to the PDF, then undo.
  t.me.write('Move it to Bank', { replyTo: pdf.id });
  assert.match((await t.me.read(/Corrected/)).text, /Filed in <b>Bank/);
  t.me.tap('Undo this correction');
  await t.me.read(/Filed in <b>Housing/, pdf.id);
  assert.equal(t.s().db.one('SELECT 1 FROM correction'), undefined);

  // Just a category name: no need for the model. With the buttons too.
  t.engine.before = () => { throw new EngineUnavailable('outage'); };
  t.me.write('taxes', { replyTo: card.id });
  await t.me.read(/Filed in <b>Taxes/);
  t.me.write('the date is 12 March', { replyTo: card.id });
  await t.me.read(/model is not answering/);
  t.engine.before = () => {};
  t.me.tap('Change category', pdf);
  await until(() => pdf.buttons.some((k) => k.text === 'Health'));
  t.me.tap('Health', pdf);
  await until(() => /Health/.test(pdf.text));

  t.me.write('impossible date', { replyTo: card.id });
  await t.me.read(/did not understand the correction/);
  t.me.tap('Correct', pdf);
  await until(() => pdf.buttons.some((k) => k.text === 'Write the correction'));
  t.me.tap('Write the correction', pdf);
  const invite = await t.me.read(/What should I correct/);
  assert.equal(invite.force, true);
  t.me.write('the date is 12 March', { replyTo: invite.id });
  await t.me.read(/12 March 2026/, invite.id);

  t.me.tap('Delete', pdf);
  await until(() => pdf.buttons.some((k) => k.text === 'Delete for good'));
  t.me.tap('Delete for good', pdf);
  await until(() => /^Deleted/.test(pdf.text));
  t.me.tap('View PDF', card);
  await until(() => t.tg.calls.some((a) => a.method === 'answerCallbackQuery' && /unknown/i.test(a.body.text)));
});

test('a photo: another page, or done; a PDF is sent on its own', { concurrency: true }, async () => {
  const t = await setup(), [p1, p2, p4] = await photos(1, 2, 4);
  await t.link();
  t.me.photo(p1!);
  const q = await t.me.read(/1 file received[^]*Another page/);
  assert.deepEqual(q.buttons.map((k) => k.text), ['Add a page', 'Done', 'Cancel everything']);
  await new Promise((ok) => setTimeout(ok, 600)); // four times the PDF delay
  assert.equal(t.engine.calls.length, 0, 'without an answer, nothing is read');
  t.me.photo(p2!); // without tapping a button
  await t.me.read(/2 files received/);
  t.me.tap('Done');
  assert.match((await t.me.read(/March electricity bill/)).text, /2 pages/);
  await until(() => !t.me.visible().some((m) => /files? received|Reading your/.test(m.text)));

  t.me.photo(p4!);
  await t.me.read(/1 file received/, q.id);
  t.me.tap('Add a page');
  const d = await t.me.read(/1 file received[^]*Send the next ones/);
  assert.ok(d.buttons.some((k) => k.text === 'Cancel everything'));
  t.me.tap('Cancel everything', d);
  await t.me.read(/nothing was kept/);
  assert.equal(leftovers(t.dir), 0);

  t.me.file(Buffer.from(await pdfFromImages([p4!])), 'warranty.PDF');
  await t.me.read(/Washing machine warranty/);
  assert.equal(t.s().db.one<{ n: number }>('SELECT count(*) n FROM document')!.n, 2);
});

test('long file in several goes, then pages split again', { concurrency: true }, async () => {
  const t = await setup();
  await t.link();
  t.me.write('/add');
  await t.me.read(/in several goes if needed\. I will read them/);
  for (const p of await photos(1, 2, 3)) t.me.photo(p);
  await t.me.read(/3 files received/);
  for (const p of await photos(4, 5, 6)) t.me.photo(p);
  await t.me.read(/6 files received/);
  await until(() => t.me.visible().filter((m) => /received|in several goes if needed\. I will read them/.test(m.text)).length === 1); // a single counter
  assert.equal(t.engine.calls.length, 0, 'nothing is read before "Done"');
  t.me.tap('Remove the last one');
  await t.me.read(/5 files received/);
  t.me.tap('Done'); t.me.tap('Done');
  const r = await t.me.read(/2 documents found in your 5 pages/);
  assert.match(r.text, /1\. March electricity bill, 3 pages, in <b>Housing<\/b>\n2\. Washing machine warranty, 2 pages, in <b>Purchases<\/b>, to review/);

  const readings = t.engine.calls.filter((a) => a === 'extraction').length;
  t.me.tap('Split wrongly?');
  const q = await t.me.read(/first page of each document/);
  t.me.write('1, 9', { replyTo: q.id });
  await t.me.read(/only has 5 pages/);
  t.me.write('1, 3', { replyTo: q.id });
  const r2 = await t.me.read(/2 documents found/, q.id);
  assert.match(r2.text, /bill, 2 pages.*\n2\..*3 pages/);
  t.me.tap('Split wrongly?', r2);
  await t.me.read(/first page of each/, r2.id);
  t.me.tap('A single document');
  assert.match((await t.me.read(/March electricity bill/, r2.id)).text, /5 pages/);
  assert.equal(t.engine.calls.filter((a) => a === 'extraction').length, readings, 'the images are not read again');
  assert.equal(t.s().db.one<{ n: number }>('SELECT count(*) n FROM document')!.n, 1);
});

test('questions: date hard to read, doubtful amount, illegible passage', { concurrency: true }, async () => {
  const t = await setup();
  await t.link();
  const d = t.engine.ask;
  t.engine.ask = async (x) => {
    if (x.name === 'classification' && x.text.includes('Electricity')) return { value: x.schema.parse({ ...classifyText(x.text), document_date: '', possible_dates: ['2026-02-11', '2026-02-17', 'anything'], sender: '' }), usage: { cost: 0, input: 0, output: 0, ms: 0 } };
    if (x.name === 'extraction' && (await readNumber(x.images![0]!)) === 1) return { value: x.schema.parse({ pages: [{ ...readPage(1), content: 'Valley <of> Electricity & Co\nOn 1[illegible] February 2026\nTotal to pay €84.20' }] }), usage: { cost: 0, input: 0, output: 0, ms: 0 } };
    return d.call(t.engine, x) as never;
  };
  const [p1, p4] = await photos(1, 4);
  t.me.photo(p1!);
  await t.finish(1);
  const q = await t.me.read(/What is the date of this document/);
  assert.match(q.text, /“On 1\[illegible\] February 2026”/);
  assert.match(q.text, /send the photo again as a file/);
  t.me.file(p4!, 'warranty.png');
  await t.finish(1, q.id);
  const q2 = await t.me.read(/What is the correct price/);
  assert.deepEqual(q2.buttons.slice(0, 2).map((k) => k.text), ['€449.00', '€494.00']);
  assert.doesNotMatch(q2.text, /send the photo again/);

  t.me.tap('17 February 2026', q);
  await until(() => /Who sent/.test(q.text));
  t.me.tap('I don’t know', q);
  await until(() => /17 February 2026/.test(q.text) && /Filed in/.test(q.text));
  t.me.tap('Next question', q);
  const q3 = await t.me.read(/What is the correct price/, q2.id);
  t.me.tap('€449.00', q3);
  await until(() => /Price: €449\.00/.test(q3.text));
  t.me.write('/review');
  await t.me.read(/Nothing to review/);
  t.me.write('/recent');
  await t.me.read(/1\. Washing machine warranty[^]*2\. March electricity bill/);
});

test('outages: album waiting, then a result to announce', { concurrency: true }, async () => {
  const t = await setup({ TELEGRAM_WAIT_SECONDS: '1' });
  await t.link();
  for (const p of await photos(1, 2)) t.me.photo(p);
  await until(() => t.s().db.one<{ n: number }>('SELECT count(*) n FROM telegram_page')!.n === 2);
  t.engine.before = () => { throw new EngineUnavailable('Monthly limit of $5 reached'); };
  await t.restart(); // both photos were received, "Done" was not tapped
  await t.finish(2);
  await t.me.read(/Received and kept safe[^]*Monthly limit/);
  t.engine.before = () => {};
  await t.restart();
  assert.match((await t.me.read(/March electricity bill/)).text, /2 pages/);
  await until(() => !t.me.visible().some((m) => /Received and kept safe/.test(m.text)));
  assert.equal(t.me.visible().filter((m) => /bill/.test(m.text)).length, 1, 'announced only once');
});

test('a photo that arrives while the batch is being sent is not lost', { concurrency: true }, async () => {
  const t = await setup();
  await t.link();
  const [p1, p4] = await photos(1, 4);
  let slippedIn = false;
  t.tg.refuse((m, body) => { if (m === 'sendMessage' && /^Reading your/.test(body?.text) && !slippedIn) { slippedIn = true; t.me.photo(p4!); return { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } }; } return null; });
  t.me.photo(p1!);
  const c = await t.finish(1);
  await t.me.read(/March electricity bill/);
  await t.finish(1, c);
  await t.me.read(/Washing machine warranty/);
  assert.equal(leftovers(t.dir), 0);
});

test('refusals and duplicates: always a clear answer', { concurrency: true }, async () => {
  const t = await setup();
  await t.link();
  const [p1] = await photos(1);
  t.me.file(p1!, 'huge.pdf', 21 * 1024 * 1024);
  await t.me.read(/over 20 MB/);
  t.me.file(Buffer.from('hello'), 'note <b>.txt');
  await t.me.read(/note &lt;b&gt;\.txt: unsupported format/);
  t.me.file(Buffer.from('%PDF-1.4 broken'), 'broken.pdf');
  await t.me.read(/This PDF cannot be read/);
  t.me.tap('Delete');
  await t.me.read(/Upload deleted/);
  t.me.photo(p1!);
  await t.finish(1);
  const card = await t.me.read(/bill/);
  t.me.photo(p1!);
  await t.finish(1, card.id);
  await t.me.read(/I already have it/);
  await t.me.read(/bill/, card.id);
  t.me.write('/unknown');
  await t.me.read(/do not know this command/);
  assert.equal(t.s().db.one<{ n: number }>('SELECT count(*) n FROM document')!.n, 1);
});

test('photos erased, only if requested and after filing', { concurrency: true }, async () => {
  const t = await setup({ TELEGRAM_DELETE_PHOTOS: 'yes' });
  await t.link();
  const ids = (await photos(1, 2)).map((p) => t.me.photo(p));
  await t.finish(2);
  await t.me.read(/bill/);
  await until(() => t.tg.calls.some((a) => a.method === 'deleteMessages' && ids.every((i) => a.body.message_ids.includes(i))));
});

test('Telegram unreachable: said once in the log, without the token', { concurrency: true }, async () => {
  const dir = tempDir(), printed: string[] = [];
  const s = await createServer(readConfig({ CARTAFOL_DATA: dir, CARTAFOL_LANGUAGE: 'en', TELEGRAM_TOKEN: TOKEN, TELEGRAM_URL: 'http://127.0.0.1:1' }), { engine: fakeEngine(), print: (l) => printed.push(l) }), lines = () => printed.filter((l) => l.includes('Telegram'));
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  await until(() => lines().length);
  await new Promise((r) => setTimeout(r, 500));
  assert.match(lines().join(), /^\S+ WARNING telegram {2}Telegram cannot be reached, retrying \(ECONNREFUSED\)$/);
  assert.doesNotMatch(printed.join(), new RegExp(TOKEN));
});

test('refused token: the rest of the server works', { concurrency: true }, async () => {
  const dir = tempDir(), tg = await fakeTelegram();
  const s = await start(dir, fakeEngine(), DIM, { ...tg.env, TELEGRAM_TOKEN: '999:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi' });
  cleanup.push(async () => { await s.close(); tg.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  assert.equal((await s.api('POST', '/api/telegram/link')).code, 503);
  assert.equal((await s.api('GET', '/api/status')).code, 200);
});
