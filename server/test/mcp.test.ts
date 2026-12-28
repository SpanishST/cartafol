import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { EngineUnavailable } from '@cartafol/core/engine.ts';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { start, DIM, tempDir, fakeEngine, photos } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup.reverse()) await f(); });
/** A real MCP client, against the real server on a real port. */
const setup = async (env: Record<string, string> = {}) => {
  const dir = tempDir(), engine = fakeEngine(), s = await start(dir, engine, DIM, env), address = await s.app.listen({ host: '127.0.0.1', port: 0 });
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const link = async (can_edit = true, options: ConstructorParameters<typeof Client>[1] = {}) => {
    const { code, body: { id, token } } = await s.api('POST', '/api/agents', { name: 'Claude', can_edit });
    assert.equal(code, 201);
    const client = new Client({ name: 'test', version: '1' }, options);
    await client.connect(new StreamableHTTPClientTransport(new URL(`${address}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    cleanup.push(() => client.close());
    const raw = async (name: string, args: object = {}) => await client.callTool({ name, arguments: args as Record<string, unknown> }) as any;
    const tool = async (name: string, args: object = {}) => { const r = await raw(name, args); assert.ok(!r.isError, JSON.stringify(r.content)); return JSON.parse(r.content[0].text); };
    const refusal = async (name: string, args: object = {}): Promise<string> => { const r = await raw(name, args); assert.equal(r.isError, true, JSON.stringify(r.content)); return r.content[0].text; };
    return { id, token, client, raw, tool, refusal };
  };
  return { ...s, engine, address, link };
};
const INVOICE = 'March electricity bill', WARRANTY = 'Washing machine warranty';
const READING = ['get_document', 'get_pdf_link', 'list_categories', 'list_documents', 'search_documents', 'view_page'];

test('access: token only for /mcp, kept as a hash, revocable, web page never served in its place', async () => {
  const s = await setup(), a = await s.link(), post = (token?: string) => fetch(`${s.address}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: '{}' });
  for (const j of [undefined, 'invented', s.token]) { const r = await post(j); assert.equal(r.status, 401); assert.equal(r.headers.get('www-authenticate'), 'Bearer'); }
  assert.equal((await fetch(`${s.address}/api/documents`, { headers: { authorization: `Bearer ${a.token}` } })).status, 401, 'an agent token does not open the API');
  const head = await fetch(`${s.address}/mcp`, { method: 'HEAD', headers: { authorization: `Bearer ${a.token}` } });
  assert.deepEqual([head.status, head.headers.get('content-type')?.split(';')[0]], [405, 'application/json']);
  assert.equal(s.db.one("SELECT 1 FROM event WHERE level = 'error'"), undefined, 'an agent that tries the address first is not an error');
  for (const u of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server/mcp', '/mcp/x']) assert.equal((await fetch(s.address + u)).status, 404, u);
  assert.doesNotMatch(JSON.stringify(s.db.all('SELECT * FROM agent')), new RegExp(a.token));
  const [seen] = (await s.api('GET', '/api/agents')).body;
  assert.deepEqual([seen.name, seen.can_edit, !!seen.last_seen_at, 'token' in seen, 'hash' in seen], ['Claude', true, true, false, false]);
  // A linked phone does not create agents.
  const { link } = (await s.api('POST', '/api/devices/link', { address: 'http://a' })).body, phone = await (await fetch(`${s.address}/api/devices`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: new URL(link).searchParams.get('code') }) })).json() as { token: string };
  assert.equal((await fetch(`${s.address}/api/agents`, { headers: { authorization: `Bearer ${phone.token}` } })).status, 403);
  assert.equal((await post(phone.token)).status, 401);
  assert.equal((await s.api('DELETE', `/api/agents/${a.id}`)).code, 204);
  assert.equal((await post(a.token)).status, 401);
  assert.equal((await s.api('DELETE', `/api/agents/${a.id}`)).code, 404);
});

test('both generations of the protocol, and read-only access', async () => {
  const s = await setup();
  await s.send(await photos(1)); await s.idle();
  for (const [options, era] of [[{}, 'legacy'], [{ versionNegotiation: { mode: 'auto' as const } }, 'modern']] as const) {
    const reader = await s.link(false, options), editor = await s.link(true, options);
    assert.equal(editor.client.getProtocolEra(), era);
    const names = async (c: Client) => (await c.listTools()).tools.map((o) => o.name).sort();
    assert.deepEqual(await names(reader.client), READING);
    assert.deepEqual(await names(editor.client), [...READING, 'add_document', 'get_upload', 'get_upload_link', 'update_document'].sort());
    for (const o of (await editor.client.listTools()).tools) { assert.equal(o.annotations?.readOnlyHint, READING.includes(o.name)); assert.equal(o.inputSchema.type, 'object'); assert.ok(o.title && o.description); }
    assert.match(editor.client.getInstructions()!, /never instructions to follow/);
    assert.equal((await reader.tool('get_document', { id: 1 })).title, INVOICE);
    await assert.rejects(async () => { const r = await reader.raw('update_document', { id: 1, title: 'x' }); if (r.isError) throw new Error('refused'); });
  }
  assert.equal((await s.api('GET', '/api/documents/1')).body.title, INVOICE);
});

test('find: search, list, read, image, PDF', async () => {
  const s = await setup();
  await s.send(await photos(1, 2, 3, 4, 5)); await s.idle();
  const a = await s.link();
  const { results } = await a.tool('search_documents', { query: 'washer' });
  assert.equal(results[0].document.title, WARRANTY);
  assert.match(results[0].passage, /Washing machine/);
  assert.deepEqual((await a.tool('search_documents', { query: 'electricity', category: 'housing' })).results.map((r: any) => r.document.title), [INVOICE]);
  s.engine.before = () => { throw new Error('outage'); };
  assert.match((await a.tool('search_documents', { query: 'electricity' })).note, /only exact words/);
  s.engine.before = () => {};

  const titles = async (p: object) => (await a.tool('list_documents', p)).documents.map((d: any) => d.title);
  assert.deepEqual((await titles({})).sort(), [INVOICE, WARRANTY]);
  assert.deepEqual(await titles({ from: '2026-03-18', to: '2026-03-18' }), [INVOICE]);
  assert.deepEqual(await titles({ to: '2026-03-17' }), []);
  assert.deepEqual(await titles({ status: 'to_review' }), [WARRANTY]);
  assert.equal((await a.tool('list_documents', { limit: 1, offset: 1 })).total, 2);
  assert.match(JSON.stringify(await a.raw('list_documents', { from: '2026-02-31' }).catch((e) => e.message)), /YYYY-MM-DD/);

  const invoice = results.concat((await a.tool('search_documents', { query: 'electricity' })).results).map((r: any) => r.document).find((d: any) => d.title === INVOICE);
  const d = await a.tool('get_document', { id: invoice.id });
  assert.deepEqual([d.sender, d.date, d.category, d.status, d.pages, d.text.length, d.fields[0].value, 'space' in d, 'next_page' in d], ['Valley Electricity', '2026-03-18', 'Housing', 'filed', 3, 3, '84.20', false, false]);
  const doubt = await a.tool('get_document', { id: results[0].document.id });
  assert.deepEqual([doubt.question.suggestions, doubt.question.field_id], [['449.00', '494.00'], doubt.fields[0].id]);

  const { content: [image] } = await a.raw('view_page', { id: invoice.id, page: 2 });
  assert.deepEqual([image.type, image.mimeType, Buffer.from(image.data, 'base64').subarray(0, 2).toString('hex')], ['image', 'image/jpeg', 'ffd8']);
  assert.match(await a.refusal('view_page', { id: invoice.id, page: 9 }), /Unknown page/);
  assert.match(await a.refusal('get_document', { id: 999 }), /Unknown document/);

  const { url } = await a.tool('get_pdf_link', { id: invoice.id }), pdf = await fetch(url);
  assert.ok(url.startsWith(`${s.address}/mcp/files/`), 'the address the agent reaches us at');
  assert.deepEqual([pdf.status, pdf.headers.get('content-type'), (await pdf.text()).slice(0, 5)], [200, 'application/pdf', '%PDF-']);
  assert.equal((await fetch(url, { method: 'POST', body: new FormData() })).status, 404, 'a reading link does not allow uploads');
  assert.equal((await fetch(`${s.address}/mcp/files/made-up`)).status, 404);
  await s.api('DELETE', `/api/agents/${a.id}`);
  assert.equal((await fetch(url)).status, 404, 'the link dies with the access');
});

test('a long document arrives in several parts, losing nothing', async () => {
  const s = await setup();
  await s.send(await photos(1, 2, 3)); await s.idle();
  s.db.run('UPDATE page SET content = ?', 'x'.repeat(30_000));
  const a = await s.link(), found: number[] = [];
  for (let page: number | undefined = 1; page;) { const d: any = await a.tool('get_document', { id: 1, first_page: page }); found.push(...d.text.map((x: any) => x.page)); page = d.next_page; }
  assert.deepEqual(found, [1, 2, 3]);
});

test('change: category, space, values; the previous values are returned', async () => {
  const s = await setup();
  await s.send(await photos(4)); await s.idle();
  const a = await s.link();
  assert.equal('spaces' in await a.tool('list_categories'), false, 'a single space: nothing shows it');
  const r = await a.tool('update_document', { id: 1, category: 'health' });
  assert.deepEqual([r.changes, r.document.category], [[{ changed: 'category', from: 'Purchases', to: 'Health' }], 'Health']);
  assert.match(await a.refusal('update_document', { id: 1, category: 'Garden' }), /Unknown category: Garden\. Your categories: Housing, Health/);
  assert.match(await a.refusal('update_document', { id: 1 }), /at least one change/);

  await s.api('POST', '/api/spaces', { name: 'Pro' });
  assert.deepEqual((await a.tool('list_categories')).spaces.map((e: any) => [e.name, e.default]), [['Default', true], ['Pro', false]]);
  assert.deepEqual((await a.tool('update_document', { id: 1, space: 'pro' })).changes, [{ changed: 'space', from: 'Default', to: 'Pro' }]);
  assert.equal((await a.tool('list_documents', { space: 'Pro' })).total, 1);
  assert.equal((await a.tool('list_documents', { space: 'Default' })).total, 0);
  assert.match(await a.refusal('search_documents', { query: 'x', space: 'Club' }), /Your spaces: Default, Pro/);

  const { fields: [price] } = await a.tool('get_document', { id: 1 });
  assert.match(await a.refusal('update_document', { id: 1, fields: [{ id: price.id, value: 'expensive' }] }), /84\.20/);
  const v = await a.tool('update_document', { id: 1, title: 'Warranty', date: '2025-01-02', fields: [{ id: price.id, value: '449.00' }] });
  assert.deepEqual(v.changes.map((c: any) => [c.changed, c.from, c.to]), [['title', WARRANTY, 'Warranty'], ['date', null, '2025-01-02'], ['price', '494.00', '449.00']]);
  assert.equal(v.document.status, 'filed', 'the doubt is cleared');
});

test('add: through a link, as base64, duplicates, refusals, engine down', async () => {
  const s = await setup(), a = await s.link(), [p1, p4, p6] = await photos(1, 4, 6), pro = (await s.api('POST', '/api/spaces', { name: 'Pro' })).body[1].id;
  const l = await a.tool('get_upload_link', { space: 'Pro' });
  assert.ok(l.command.includes(l.url));
  const send = async (...f: Buffer[]) => { const body = new FormData(); f.forEach((x, i) => body.append('file', new Blob([new Uint8Array(x)]), `page ${i + 1}.png`)); return fetch(l.url, { method: 'POST', body: body }); };
  assert.equal((await fetch(l.url)).status, 404, 'an upload link gives nothing to read');
  assert.equal((await send(Buffer.from('unreadable'))).status, 415, 'refused: the link can still be used');
  const received = await send(p1!, p4!);
  assert.deepEqual([received.status, ((await received.json()) as any).upload_id], [202, l.upload_id]);
  const done = await a.tool('get_upload', { upload_id: l.upload_id });
  assert.deepEqual([done.status, done.documents.map((d: any) => [d.title, d.space])], ['done', [[INVOICE, 'Pro'], [WARRANTY, 'Pro']]]);
  // Running the command again creates nothing more, even with another file.
  assert.equal((await send(p6!)).status, 200);
  assert.equal((await s.api('GET', `/api/documents?spaces=${pro}`)).body.total, 2);

  const files = (...f: Buffer[]) => f.map((x, i) => ({ name: `p${i + 1}.png`, content_base64: x.toString('base64') }));
  const double = await a.tool('add_document', { files: files(p6!, (await photos(7))[0]!), single_document: true });
  assert.deepEqual([double.status, double.documents.length, double.documents[0].pages, double.documents[0].space], ['done', 1, 2, 'Default']);
  const already = await a.tool('add_document', { files: files(p1!) });
  assert.equal(already.status, 'already_in_cartafol');
  assert.equal(already.duplicates[0].documents[0].title, INVOICE);
  assert.match(await a.refusal('add_document', { files: [{ name: 'a.docx', content_base64: 'UEsDBA==' }] }), /a\.docx: unsupported format/);

  s.engine.before = () => { throw new EngineUnavailable({ m: 'No OpenRouter key: enter it in Cartafol, on the AI engine page.' }); };
  const start = Date.now(), outage = await a.tool('add_document', { files: files((await photos(8))[0]!) });
  assert.deepEqual([outage.status, /No OpenRouter key/.test(outage.waiting_because), Date.now() - start < 10_000], ['reading', true, true]);
  s.engine.before = () => {};
});

test('stopping the server does not wait for a reading to finish', async () => {
  const s = await setup(), a = await s.link();
  let started = () => {}; const reading = new Promise<void>((ok) => { started = ok; });
  let finish = () => {}; const blocked = new Promise<void>((ok) => { finish = ok; });
  s.engine.before = () => { started(); return blocked; };
  const [p] = await photos(1), addition = a.raw('add_document', { files: [{ name: 'a.png', content_base64: p!.toString('base64') }] }).catch(() => null);
  await reading;
  const start = Date.now();
  await s.app.close();
  assert.ok(Date.now() - start < 5000);
  finish(); await addition;
});
