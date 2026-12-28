import { createHash } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import type { LocalModel } from '../src/local-search.ts';

/** Stands in for Hugging Face, with a tiny model. `dimensions` as in the tests that use it. */
export const fakeModelSite = async (dimensions = 3) => {
  const content: Record<string, Buffer> = { 'tokenizer.json': Buffer.from('{}'), 'onnx/model.data': Buffer.alloc(300_000, 7) };
  const site = { requests: [] as string[], broken: false, hold: null as Promise<void> | null };
  const h = http.createServer(async (req, res) => {
    site.requests.push(req.url!);
    const c = content[req.url!.split('/resolve/rev/')[1]!];
    if (!c) { res.writeHead(404).end(); return; }
    res.writeHead(200); res.write(c.subarray(0, 1)); await site.hold;
    res.end(site.broken ? Buffer.alloc(c.length - 1, 1) : c.subarray(1));
  }).listen(0, '127.0.0.1');
  await once(h, 'listening');
  const model: LocalModel = { id: 'tiny', dimensions, maxTokens: 10, repository: 'some/model', revision: 'rev', prefix: { query: 'Q:', document: 'D:' }, files: Object.entries(content).map(([p, c]) => ({ path: p, size: c.length, sha256: createHash('sha256').update(c).digest('hex') })) };
  return { site, env: { HF_ENDPOINT: `http://127.0.0.1:${(h.address() as { port: number }).port}` }, localSearch: { model, worker: path.join(import.meta.dirname, 'fake-embedding-worker.ts') }, close: () => { h.closeAllConnections(); h.close(); } };
};
