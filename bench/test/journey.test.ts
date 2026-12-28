// Full journey against a fake OpenRouter server: no key, no real document.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cartafol-bench-'));
const data = path.join(dir, 'data');
let url = '';
let requested: any[] = [];
let cost = 0.001;
let outage = 0;

const invoice = { title: 'March bill', description: 'Electricity', type: 'invoice', category: 'Housing', sender: 'Valley Electricity', document_date: '2026-03-18', possible_dates: [], fields: [
  { key: 'total', kind: 'amount', value: '84.20', page: 1, quote: 'Total to pay €84.20' },
  { key: 'issued', kind: 'date', value: '2026-03-18', page: 1, quote: '18 March 2026' },
  { key: 'made up', kind: 'amount', value: '99.00', page: 1, quote: 'Fees €99.00' }] };

const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body);
  requested.push({ route: req.url, ...b });
  const send = (code: number, v: object) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (outage > 0) { outage--; return send(200, { error: { code: 502, message: 'provider outage' } }); }
  if (req.url === '/embeddings') {
    // Crude vector: one axis per topic.
    const data = b.input.map((t: string, index: number) => ({ index, embedding: Array.from({ length: b.dimensions }, (_, i) => (i === 0 ? 0.1 : i === 1 && /lectricit|power/.test(t) ? 1 : i === 2 && /cat|animal/.test(t) ? 1 : 0)) }));
    return send(200, { data: data.reverse(), usage: { cost: 0.00001, prompt_tokens: 5 } });
  }
  const images = b.messages[1].content.filter((c: any) => c.type === 'image_url').length;
  const retry = b.messages.length > 2;
  const value = b.response_format.json_schema.name === 'extraction'
    ? { pages: Array.from({ length: images }, (_, i) => ({ content: i ? 'Continued' : 'Bill of 18 March 2026\nTotal to pay **€84.20**', starts_document: i === 0 })) }
    : invoice;
  // A model gets the format wrong once, to check the retry.
  const content = b.model.startsWith('mistralai') && !retry ? '{"oops":' : JSON.stringify(value);
  send(200, { choices: [{ finish_reason: 'stop', message: { content: content } }], usage: { cost: cost, prompt_tokens: 100, completion_tokens: 50 } });
});

const bench = (command: string, env: Record<string, string> = {}) => new Promise<{ code: number | null; output: string }>((ok) => {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, '../src/cli.ts'), command], {
    env: { ...process.env, OPENROUTER_URL: url, OPENROUTER_API_KEY: 'test-key', BENCH_DATA: data, BENCH_RESULTS: path.join(dir, 'results'), BENCH_BUDGET: '2', BENCH_PAUSE_MS: '5', ...env } });
  let output = '';
  p.stdout.on('data', (d) => (output += d)); p.stderr.on('data', (d) => (output += d));
  p.on('close', (code) => ok({ code, output }));
});

const pdf = () => {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]/Contents 4 0 R>>', '<</Length 24>>stream\n0 0 1 rg 20 20 90 90 re f\nendstream'];
  let s = '%PDF-1.4\n'; const pos: number[] = [];
  objects.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  const start = s.length;
  return s + `xref\n0 5\n0000000000 65535 f \n${pos.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
};

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const doc = path.join(data, 'documents');
  fs.mkdirSync(path.join(doc, 'invoice', 'telegram'), { recursive: true });
  const image = (l: number, h: number) => sharp({ create: { width: l, height: h, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  fs.writeFileSync(path.join(doc, 'invoice', 'page 2.jpg'), await image(300, 400));
  fs.writeFileSync(path.join(doc, 'invoice', 'page 10.jpg'), await image(300, 400));
  fs.writeFileSync(path.join(doc, 'invoice', 'telegram', '1.jpg'), await image(150, 200));
  fs.writeFileSync(path.join(doc, 'cat-insurance.pdf'), pdf(), 'latin1');
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('full journey', async (t) => {
  await t.test('check counts the documents and the pages', async () => {
    const r = await bench('check');
    assert.equal(r.code, 0, r.output);
    assert.match(r.output, /2 documents, 1 of them also received through Telegram, 4 pages/);
  });
  await t.test('the spending limit stops everything', async () => {
    requested = []; cost = 1;
    const r = await bench('read', { BENCH_BUDGET: '0.5' });
    assert.equal(r.code, 1);
    assert.match(r.output, /Limit of \$0\.5 reached/);
    assert.ok(requested.length <= 12, `${requested.length} calls`);
    cost = 0.001;
  });
  await t.test('read: second tries, then resume without paying again', async () => {
    requested = []; outage = 2;
    const r = await bench('read');
    assert.equal(r.code, 0, r.output);
    assert.doesNotMatch(r.output, /FAILED/);
    assert.ok(requested.every((d) => !('zdr' in (d.provider ?? {})) && !('data_collection' in (d.provider ?? {}))), 'which providers are allowed is set in the OpenRouter account');
    const chat = requested.find((d) => d.route === '/chat/completions');
    assert.equal(chat.provider.require_parameters, true);
    assert.doesNotMatch(JSON.stringify(chat.response_format), /minimum|maximum|\$schema/);
    assert.match(JSON.stringify(chat.messages), /data:image\/jpeg;base64,/);
    requested = [];
    const rerun = await bench('read');
    assert.equal(rerun.code, 0, rerun.output);
    assert.equal(requested.length, 0);
  });
  await t.test('expected: pre-fills without the made-up value, keeps the corrections', async () => {
    const f = path.join(data, 'expected.json');
    assert.equal((await bench('expected')).code, 0);
    const a = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(a.invoice, { verified: false, category: 'Housing', sender: 'Valley Electricity', dates: ['2026-03-18'], amounts: ['84.20'] });
    a.invoice = { ...a.invoice, verified: true, amounts: ['84.20', '12.00'] };
    fs.writeFileSync(f, JSON.stringify(a));
    await bench('expected');
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')).invoice, a.invoice);
  });
  await t.test('search and report', async () => {
    fs.writeFileSync(path.join(data, 'searches.json'), JSON.stringify([{ query: 'power charges', document: 'invoice' }]));
    const r = await bench('search');
    assert.equal(r.code, 0, r.output);
    assert.match(r.output, /1 of 1 in the top 3/);
    const report = await bench('report');
    assert.equal(report.code, 0, report.output);
    assert.match(report.output, /\| qwen\/qwen4-35b-a3b \| 66\.7% \| 100\.0% \| 100\.0% \| 33\.3% \| 0 of 2 \| 0 of 3 \|/);
    assert.match(report.output, /no model reaches 95%/);
    assert.match(report.output, /invoice: 12\.00/);
    assert.match(report.output, /Scan or Telegram photo/);
  });
  await t.test('badly filled file: clear message', async () => {
    fs.writeFileSync(path.join(data, 'searches.json'), '[{"search": "x"}]');
    const r = await bench('check');
    assert.equal(r.code, 1);
    assert.match(r.output, /searches\.json is not filled in correctly/);
  });
});
