// The real program, against a fake OpenRouter, killed in the middle of its work.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { classifyText, tempDir, until, readPage, readNumber, photos, vector } from './helpers.ts';

test('killed while classifying, it resumes without reading again or losing anything', async () => {
  const dir = tempDir();
  const names: string[] = [];
  let blocked = true;
  const fake = http.createServer(async (req, res) => {
    let t = '';
    for await (const c of req) t += c;
    const d = JSON.parse(t);
    const name = req.url === '/embeddings' ? 'vectors' : d.response_format.json_schema.name;
    names.push(name);
    if (name === 'classification' && blocked) return; // never answers
    const content = d.messages?.[1].content;
    const images = content?.filter((c: any) => c.type === 'image_url').map((c: any) => Buffer.from(c.image_url.url.split(',')[1], 'base64')) ?? [];
    const v = name === 'extraction' ? { pages: await Promise.all(images.map(async (i: Buffer) => readPage(await readNumber(i)))) } : name === 'classification' ? classifyText(content[0].text) : null;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }], usage: { cost: 0.001 } } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vector(x, d.dimensions) })), usage: { cost: 0 } }));
  }).listen(0, '127.0.0.1');
  await once(fake, 'listening');
  const token = 'long-enough-test-token';
  const launch = async () => {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, '../src/index.ts')], {
      env: { ...process.env, CARTAFOL_DATA: dir, CARTAFOL_TOKEN: token, CARTAFOL_LANGUAGE: 'en', PORT: '0', OPENROUTER_API_KEY: 'x', OPENROUTER_URL: `http://127.0.0.1:${(fake.address() as { port: number }).port}` } });
    let output = '';
    p.stdout.on('data', (d) => (output += d)); p.stderr.on('data', (d) => (output += d));
    try { await until(() => { if (p.exitCode !== null) throw new Error(output); return /listening on (\S+)/.test(output); }, 40_000); } catch (e) { p.kill('SIGKILL'); throw e; } // otherwise the test would never end
    return { p, url: /listening on (\S+)/.exec(output)![1]!, output: () => output };
  };
  const headers = { Authorization: `Bearer ${token}` };
  let s = await launch();
  try {
    const f = new FormData();
    (await photos(1, 2, 3, 4, 5)).forEach((b, i) => f.append('pages', new Blob([new Uint8Array(b)]), `${i}.png`));
    const { id } = await (await fetch(`${s.url}/api/uploads`, { method: 'POST', body: f, headers })).json() as { id: string };
    await until(() => names.filter((n) => n === 'classification').length === 2);
    s.p.kill('SIGKILL');
    await once(s.p, 'exit');
    blocked = false;
    s = await launch();
    let e: any;
    await until(async () => { e = await (await fetch(`${s.url}/api/uploads/${id}`, { headers })).json(); return e.status === 'done'; });
    assert.deepEqual(e.documents.map((d: any) => [d.title, d.pages]), [['March electricity bill', 3], ['Washing machine warranty', 2]]);
    assert.equal(names.filter((n) => n === 'extraction').length, 1, 'the images are not read again');
    assert.doesNotMatch(s.output(), new RegExp(token), 'the token does not appear in the log');
  } finally { s.p.kill('SIGKILL'); await once(s.p, 'exit').catch(() => {}); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
