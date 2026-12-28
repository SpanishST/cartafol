import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { NO_USAGE, type Engine } from '@cartafol/core/engine.ts';
import sharp from 'sharp';
import { readConfig } from '../src/config.ts';
import type { LocalModel } from '../src/local-models.ts';
import type { Database } from '../src/database.ts';
import { createServer } from '../src/server.ts';

export const DIM = 8;
export const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cartafol-'));

/** An image whose colour identifies the page: the fake model "reads" that colour. */
export const photo = (n: number) => sharp({ create: { width: 60, height: 80, channels: 3, background: { r: n * 20, g: 0, b: 0 } } }).png().toBuffer();
export const readNumber = async (jpeg: Buffer) => Math.round((await sharp(jpeg).stats()).channels[0]!.mean / 20);

// Pages 1 to 3: an electricity bill. Pages 4 and 5: a washing machine warranty.
export const CONTENTS: Record<number, string> = {
  1: 'Valley Electricity\nBill of 18 March 2026\nTotal to pay **€84.20**', 2: 'Details of use', 3: 'General terms',
  4: 'Verdier Stores\nWashing machine warranty, contract no. 40-218\nPrice €449.00', 5: 'Parts, labour and enamel décor covered for 24 months',
};
export const readPage = (n: number) => ({ content: CONTENTS[n] ?? `Page ${n}`, starts_document: n === 1 || n === 4 || n > 5 });
/** What the fake model understands of written corrections. */
export const correctText = (text: string) => {
  const { sentence, document } = JSON.parse(text);
  const field = Object.keys(document).find((k) => k.startsWith('field_'));
  if (/move it to/i.test(sentence)) return { target: 'category', value: /to (\S+)/.exec(sentence)![1]! };
  if (/date/.test(sentence)) return { target: 'date', value: /impossible/.test(sentence) ? '2026-02-31' : '2026-03-12' };
  if (/amount/.test(sentence)) return { target: field!, value: '99.90' };
  return { target: 'none', value: '' };
};
export const classifyText = (text: string) => {
  const power = text.includes('Electricity');
  return power
    ? { title: 'March electricity bill', description: 'Use in February and March', type: 'invoice', category: 'Housing', sender: 'Valley Electricity', document_date: '2026-03-18', possible_dates: [], fields: [{ key: 'total amount', kind: 'amount', value: '84.20', page: 1, quote: 'Total to pay €84.20' }] }
    : { title: 'Washing machine warranty', description: 'Appliance covered for two years', type: 'warranty', category: 'Purchases', sender: 'Verdier Stores Ltd', document_date: '', possible_dates: [], fields: [{ key: 'price', kind: 'amount', value: '494.00', page: 1, quote: 'Price €449.00' }] };
};
/** Crude vector: one axis per topic, to simulate search by meaning. */
export const vector = (t: string, d = DIM) => Array.from({ length: d }, (_, i) => (i === 0 ? 0.1 : i === 1 && /electricit|power/i.test(t) ? 1 : i === 2 && /washing machine|washer/i.test(t) ? 1 : 0));

export type FakeEngine = Engine & { calls: string[]; before: (name: string) => Promise<void> | void };
export const fakeEngine = (): FakeEngine => {
  const f: FakeEngine = {
    calls: [], before: () => {},
    async ask(d) {
      f.calls.push(d.name);
      await f.before(d.name);
      const v = d.name === 'extraction' ? { pages: await Promise.all(d.images!.map(async (i) => readPage(await readNumber(i)))) } : d.name === 'sorting' ? { documents: [...JSON.parse(d.text).documents.filter((x: any) => /Washing machine/.test(x.title)).map((x: any) => x.id), 999] } : d.name === 'correction' ? correctText(d.text) : classifyText(d.text);
      return { value: d.schema.parse(v), usage: NO_USAGE };
    },
    async embed(texts) { f.calls.push('vectors'); await f.before('vectors'); return { vectors: texts.map((t) => Float32Array.from(vector(t))), usage: NO_USAGE }; },
  };
  return f;
};

export const start = async (dir: string, engine: Engine, dim = DIM, env: Record<string, string> = {}, onLink?: (link: string) => void, localSearch?: { models: LocalModel[]; worker: string }) => {
  const s = await createServer(readConfig({ CARTAFOL_DATA: dir, SEARCH_DIMENSIONS: String(dim), ...env }), { engine, delayMs: 20, ...(onLink ? { onLink } : {}), ...(localSearch ? { localSearch } : {}) });
  const api = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const r = await s.app.inject({ method, url, headers: { authorization: `Bearer ${s.token}` }, ...(payload ? { payload } : {}) });
    return { code: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : r.rawPayload };
  };
  const send = async (files: Buffer[], fields: Record<string, string> = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    files.forEach((b, i) => f.append('pages', new Blob([new Uint8Array(b)]), `photo ${i + 1}.png`));
    const q = new Request('http://x', { method: 'POST', body: f });
    const r = await s.app.inject({ method: 'POST', url: '/api/uploads', headers: { authorization: `Bearer ${s.token}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) });
    return { code: r.statusCode, body: r.json() };
  };
  /** Waits for the queue to be empty. */
  const idle = () => until(() => !s.db.one('SELECT 1 FROM task'));
  return { ...s, api, send, idle };
};
export const until = async (condition: () => unknown, ms = 30_000) => {
  for (const end = Date.now() + ms; ; await wait(10)) { if (await condition()) return; if (Date.now() > end) throw new Error('Timed out.'); }
};
export const photos = (...n: number[]) => Promise.all(n.map(photo));
/** Many old documents, copies of a real one, to go down a long list. Returns what removes them. */
export const addOldPapers = (db: Database, n: number) => {
  const { id } = db.one<{ id: number }>("SELECT document_id id FROM page WHERE document_id IN (SELECT id FROM document WHERE status <> 'reading') ORDER BY document_id LIMIT 1")!;
  for (let i = 1; i <= n; i++) {
    const copy = Number(db.run("INSERT INTO document (upload_id, created_at, title, category_id, date, status, space_id) SELECT upload_id, created_at, ?, category_id, '1990-01-01', 'filed', space_id FROM document WHERE id = ?", `Old paper ${i}`, id).lastInsertRowid);
    db.run('INSERT INTO page (upload_id, file_id, number, image, content, document_id, position) SELECT upload_id, file_id, ?, image, content, ?, 1 FROM page WHERE document_id = ? ORDER BY position LIMIT 1', 100_000 + copy, copy, id);
  }
  return () => { db.run("DELETE FROM document WHERE title LIKE 'Old paper %'"); };
};
