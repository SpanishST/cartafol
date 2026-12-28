import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { toggleSpace, validSpaces } from '@cartafol/core/shared/spaces.ts';
import { pdfFromImages } from '@cartafol/core/pdf.ts';
import { fakeTelegram } from './fake-telegram.ts';
import { start, DIM, tempDir, fakeEngine, until, photos } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const setup = async (env: Record<string, string> = {}, linked?: (link: string) => void) => {
  const dir = tempDir(), s = await start(dir, fakeEngine(), DIM, env, linked);
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const create = async (name: string): Promise<number> => { const r = await s.api('POST', '/api/spaces', { name }); assert.equal(r.code, 201); return r.body.find((e: any) => e.name === name).id; };
  const titles = async (url: string) => (await s.api('GET', url)).body.documents.map((d: any) => d.title).sort();
  const found = async (q: string, spaces = '') => (await s.api('GET', `/api/search?${new URLSearchParams({ q, spaces })}`)).body.results.map((r: any) => r.document.title).sort();
  return { ...s, create, titles, found };
};
const INVOICE = 'March electricity bill', WARRANTY = 'Washing machine warranty';

test('choosing where to search: none means all, with two it switches', () => {
  assert.deepEqual(toggleSpace([], 2, [1, 2]), [2]);
  assert.deepEqual(toggleSpace([2], 1, [1, 2]), [1]);
  assert.deepEqual(toggleSpace([1], 1, [1, 2]), []);
  assert.deepEqual(toggleSpace([3], 1, [1, 2, 3]), [1, 3]);
  assert.deepEqual(toggleSpace([1, 3], 2, [1, 2, 3]), []);
  assert.deepEqual(validSpaces([9, 3, 1], [1, 2, 3]), [1, 3]);
});

test('a single space: nothing shows it; several: upload, filter, move and undo', async () => {
  const s = await setup(), initial = (await s.api('GET', '/api/spaces')).body;
  assert.deepEqual(initial, [{ id: 1, name: 'Default', built_in: 1, documents: 0 }]);
  await s.send(await photos(1, 2, 3));
  await s.idle();
  assert.equal((await s.api('GET', '/api/documents')).body.documents[0].space, null);

  const pro = await s.create('Pro');
  const e = (await s.send(await photos(4, 5), { space: String(pro) })).body;
  await s.idle();
  assert.deepEqual((await s.api('GET', '/api/documents')).body.documents.map((d: any) => [d.title, d.space]).sort(), [[INVOICE, 'Default'], [WARRANTY, 'Pro']]);
  assert.deepEqual(await s.titles(`/api/documents?spaces=${pro}`), [WARRANTY]);
  assert.deepEqual(await s.titles(`/api/documents?spaces=1,${pro}`), [INVOICE, WARRANTY]);
  assert.equal((await s.api('GET', '/api/documents?spaces=999')).code, 404);
  assert.equal((await s.api('GET', '/api/documents?spaces=a')).code, 400);

  // By exact word and by meaning, in one space then in all of them.
  assert.deepEqual(await s.found('electricity', '1'), [INVOICE]);
  assert.equal((await s.found('electricity', String(pro))).includes(INVOICE), false);
  assert.equal((await s.found('washer', '1')).includes(WARRANTY), false);
  assert.equal((await s.found('washer')).includes(WARRANTY), true);
  const categories = async (spaces: string) => (await s.api('GET', `/api/categories?spaces=${spaces}`)).body.filter((d: any) => d.documents).map((d: any) => d.name);
  assert.deepEqual([await categories('1'), await categories(String(pro)), await categories('')], [['Housing'], ['Purchases'], ['Housing', 'Purchases']]);

  // Move to another space, undo, then split again: the pages stay where their document was moved.
  const [doc] = (await s.api('GET', `/api/uploads/${e.id}`)).body.documents;
  const m = (await s.api('PATCH', `/api/documents/${doc.id}`, { space: 1 })).body;
  assert.deepEqual([m.space, m.space_id, m.corrections.length], ['Default', 1, 1]);
  assert.equal((await s.api('POST', `/api/corrections/${m.corrections[0]}/undo`)).body.space, 'Pro');
  assert.equal((await s.api('PATCH', `/api/documents/${doc.id}`, { space: 999 })).code, 404);
  await s.api('PATCH', `/api/documents/${doc.id}`, { space: 1 });
  assert.equal((await s.api('POST', `/api/uploads/${e.id}/split`, { splits: [1, 2] })).code, 200);
  await s.idle();
  assert.deepEqual((await s.api('GET', `/api/uploads/${e.id}`)).body.documents.map((d: any) => d.space), ['Default', 'Default']);
});

test('managing spaces: unique names, deleting without losing a document or an upload', async () => {
  const s = await setup(), pro = await s.create('Pro');
  assert.equal((await s.api('POST', '/api/spaces', { name: 'pro' })).code, 409);
  assert.equal((await s.api('POST', '/api/spaces', { name: ' ' })).code, 400);
  assert.equal((await s.api('PATCH', '/api/spaces/1', { name: 'Home' })).body[0].name, 'Home');
  assert.equal((await s.api('PATCH', '/api/spaces/1', { name: 'PRO' })).code, 409);
  await s.send(await photos(1), { space: String(pro) });
  await s.idle();
  assert.equal((await s.api('DELETE', `/api/spaces/1?replacement=${pro}`)).code, 409);
  assert.equal((await s.api('DELETE', `/api/spaces/${pro}?replacement=${pro}`)).code, 400);
  assert.equal((await s.api('DELETE', `/api/spaces/${pro}`)).code, 400);
  assert.deepEqual((await s.api('DELETE', `/api/spaces/${pro}?replacement=1`)).body, [{ id: 1, name: 'Home', built_in: 1, documents: 1 }]);
  // An id is never reused: an upload prepared before the deletion goes to the default space, not to the new one.
  const club = await s.create('Club');
  assert.notEqual(club, pro);
  const e = (await s.send(await photos(4), { space: String(pro) })).body;
  await s.idle();
  assert.equal((await s.api('GET', `/api/uploads/${e.id}`)).body.documents[0].space, 'Home');
});

test('phone: the space arrives at the end of the upload, and can be left out', async () => {
  const s = await setup(), pro = await s.create('Pro');
  const send = async (n: number, extra: object) => {
    const id = crypto.randomUUID(), h = { authorization: `Bearer ${s.token}` };
    await s.app.inject({ method: 'PUT', url: `/api/uploads/${id}/pages/1`, headers: { ...h, 'content-type': 'application/octet-stream' }, payload: (await photos(n))[0]! });
    assert.equal((await s.api('POST', `/api/uploads/${id}/finish`, { names: ['page.png'], splits: null, ...extra })).code, 202);
    await s.idle();
    return (await s.api('GET', `/api/uploads/${id}`)).body.documents[0].space;
  };
  assert.equal(await send(1, { space: pro }), 'Pro');
  assert.equal(await send(4, {}), 'Default');
});

test('the starting space follows the language until someone renames it', async () => {
  const s = await setup(), name = async () => (await s.api('GET', '/api/spaces')).body[0].name;
  await s.api('PATCH', '/api/settings', { language: 'fr' });
  assert.equal(await name(), 'Par défaut');
  await s.api('PATCH', '/api/spaces/1', { name: 'Home' });
  await s.api('PATCH', '/api/settings', { language: 'en' });
  assert.equal(await name(), 'Home');
});

test('Telegram: the space is chosen before "Done", remembered, used as a filter and changed', async () => {
  const tg = await fakeTelegram();
  let link = '';
  const s = await setup(tg.env, (l) => { link = l; });
  cleanup.push(() => tg.close());
  await until(() => link);
  const me = tg.account(7), ticked = (m: { buttons: { text: string }[] }) => m.buttons.map((x) => x.text).filter((x) => x.startsWith('✓')), message = (id: number) => me.visible().find((m) => m.id === id)!;
  me.write(`/start ${link.split('start=')[1]!}`);
  await me.read(/Your account is linked/);

  // A single space: no question.
  me.photo((await photos(1))[0]!);
  const single = await me.read(/1 file received/);
  assert.doesNotMatch(single.text, /Space/);
  me.tap('Done', single);
  const c1 = await me.read(/March electricity bill/);
  assert.match(c1.text, /Filed in <b>Housing<\/b>$/);
  assert.equal(c1.buttons.some((x) => x.text === 'Change space'), false);

  // Several: even a PDF on its own waits for an answer.
  const pro = await s.create('Pro');
  me.file(await pdfFromImages(await photos(4)), 'warranty.pdf');
  const m = await me.read(/1 file received/, c1.id);
  assert.match(m.text, /Space: <b>Default<\/b>/);
  assert.deepEqual(ticked(m), ['✓ Default']);
  me.tap('Pro', m);
  await until(() => /Space: <b>Pro<\/b>/.test(message(m.id).text));
  assert.deepEqual(ticked(message(m.id)), ['✓ Pro']);
  assert.equal(s.db.one<{ n: number }>('SELECT count(*) n FROM upload')!.n, 1, 'nothing is sent before "Done"');
  me.tap('Done', message(m.id));
  const c2 = await me.read(/Washing machine warranty/, m.id);
  if (/Is that right/.test(c2.text)) { me.tap(c2.buttons[0]!.text, c2); await until(() => /Filed/.test(message(c2.id).text)); }
  assert.match(message(c2.id).text, /Filed in <b>Purchases<\/b>, space <b>Pro<\/b>/);

  // The last choice is suggested the next time.
  me.write('/add');
  const m2 = await me.read(/Send your pages/, c2.id);
  assert.deepEqual(ticked(m2), ['✓ Pro']);
  me.tap('Cancel', m2);
  await until(() => /Batch cancelled/.test(message(m2.id).text));

  // Search: everywhere, then in one space, then in the other, then everywhere.
  me.write('washing machine');
  const r = await me.read(/1\. Washing machine/, m2.id);
  assert.match(r.text, /Purchases, Pro, page 1/);
  assert.deepEqual(ticked(r), ['✓ All spaces']);
  me.tap('Default', r);
  await until(() => ticked(message(r.id)).join() === '✓ Default');
  assert.doesNotMatch(message(r.id).text, /warranty/);
  me.tap('Pro', message(r.id));
  await until(() => ticked(message(r.id)).join() === '✓ Pro');
  assert.match(message(r.id).text, /warranty/);
  me.tap('All spaces', message(r.id));
  await until(() => ticked(message(r.id)).join() === '✓ All spaces');

  // Move a document, with the buttons then in writing.
  me.tap('Change space', message(c2.id));
  await until(() => message(c2.id).buttons.some((x) => x.text === 'Default'));
  me.tap('Default', message(c2.id));
  await until(() => /space <b>Default<\/b>/.test(message(c2.id).text));
  me.write('space pro', { replyTo: c2.id });
  assert.match((await me.read(/Corrected/)).text, /space <b>Pro<\/b>/);

  // Delete the chosen space: the chat follows.
  await s.api('DELETE', `/api/spaces/${pro}?replacement=1`);
  assert.equal(s.db.one<{ e: number }>('SELECT space_id e FROM telegram_account')!.e, 1);
});
