import { fork, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EngineUnavailable, NO_USAGE, type Engine, type Use } from '@cartafol/core/engine.ts';
import { msg } from '@cartafol/core/messages.ts';
import { errorMessage, TranslatableError, type Message } from '@cartafol/core/shared/i18n.ts';

export type LocalModel = {
  id: string; dimensions: number; maxTokens: number;
  /** Repository on Hugging Face, at a fixed revision: the files checked are those that were tested. */
  repository: string; revision: string; files: { path: string; size: number; sha256: string }[];
  /** What the model expects before a text. */
  prefix: Record<Use, string>;
};

/** Chosen by measuring: on invented French papers it finds far better than the multilingual E5 models, in about 450 MB of memory. */
export const LOCAL_MODEL: LocalModel = {
  id: 'embeddinggemma-300m-q4', dimensions: 768, maxTokens: 2048,
  repository: 'onnx-community/embeddinggemma-300m-ONNX', revision: '5090578d9565bb06545b4552f76e6bc2c93e4a66',
  files: [
    { path: 'tokenizer.json', size: 20_323_312, sha256: '4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47' },
    { path: 'tokenizer_config.json', size: 1_156_830, sha256: '3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a' },
    { path: 'onnx/model_q4.onnx', size: 519_322, sha256: 'ad1dfee81a70f7944b9b9d1cc6e48075b832881cf33fab2f2b248be78f3f0043' },
    { path: 'onnx/model_q4.onnx_data', size: 196_725_760, sha256: '599962c3143b040de2dd05e5975be3e9091dd067cacc6a8f7186e3203bab9e02' },
  ],
  prefix: { query: 'task: search result | query: ', document: 'title: none | text: ' },
};

export type LocalState = { state: 'absent' | 'installing' | 'ready'; done: number; total: number; error: Message | null };
type Job = { text: string; resolve: (v: Float32Array) => void; reject: (e: Error) => void };
export type WorkerReply = { ready: true } | { vector: Float32Array } | { error: string; loading: boolean };

/** Search by meaning computed on this server. The model lives in its own process: the computation would block the server, and stopping it gives the memory back. */
export const createLocalSearch = (dataDir: string, o: { source: string; model?: LocalModel; worker?: string; idleMs?: number }) => {
  const model = o.model ?? LOCAL_MODEL, dir = path.join(dataDir, 'models', model.id), total = model.files.reduce((s, f) => s + f.size, 0);
  const complete = () => model.files.every((f) => fs.statSync(path.join(dir, f.path), { throwIfNoEntry: false })?.size === f.size);
  let ready = complete(), done = 0, error: Message | null = null, installing: { finished: Promise<void>; abort: AbortController } | null = null;

  const download = async (signal: AbortSignal) => {
    for (const f of model.files) {
      const target = path.join(dir, f.path), part = `${target}.part`;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (fs.statSync(target, { throwIfNoEntry: false })?.size === f.size) { done += f.size; continue; }
      const r = await fetch(`${o.source}/${model.repository}/resolve/${model.revision}/${f.path}`, { signal });
      if (!r.ok || !r.body) throw new Error(`${r.status} ${r.statusText}`);
      const hash = createHash('sha256');
      let size = 0;
      await pipeline(Readable.fromWeb(r.body as never), async function* (chunks) {
        for await (const c of chunks) { size += c.length; if (size > f.size) break; done += c.length; hash.update(c); yield c; }
      }, fs.createWriteStream(part), { signal });
      if (hash.digest('hex') !== f.sha256) { fs.rmSync(part, { force: true }); throw new TranslatableError(msg('the file received is not the expected one')); }
      fs.renameSync(part, target);
    }
  };
  /** Resolves once the model is there. Two calls share the same download. */
  const install = (): Promise<void> => {
    if (ready) return Promise.resolve();
    if (installing) return installing.finished;
    done = 0; error = null;
    const abort = new AbortController();
    const finished = download(abort.signal).then(() => { ready = true; }, (e: Error) => {
      const cause = (e.cause as { code?: string } | undefined)?.code;
      if (!abort.signal.aborted) error = msg('The model could not be downloaded: {detail}', { detail: cause ?? errorMessage(e) });
      throw error ? new EngineUnavailable(error) : e;
    }).finally(() => { installing = null; });
    installing = { finished, abort };
    return finished;
  };

  let child: ChildProcess | null = null, loaded = false, running: Job | null = null, waiting: Job[] = [], idle: NodeJS.Timeout | undefined;
  const failure = (detail: string) => new EngineUnavailable(msg('Search model on this server: {detail}', { detail }));
  const close = () => { const c = child; child = null; loaded = false; clearTimeout(idle); c?.kill(); };
  const failAll = (e: Error) => { const jobs = [...(running ? [running] : []), ...waiting]; running = null; waiting = []; for (const j of jobs) j.reject(e); };
  const open = () => {
    // ONNX Runtime reports its use to Microsoft by default. This turns it off, and only counts if set before the process starts.
    const c = fork(o.worker ?? path.join(import.meta.dirname, 'embedding-worker.ts'), [dir, String(model.maxTokens)], { env: { ...process.env, ORT_DISABLE_TELEMETRY: '1' }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    c.on('message', (r: WorkerReply) => {
      if (c !== child) return;
      if ('ready' in r) loaded = true;
      else if ('error' in r && r.loading) { close(); failAll(failure(r.error)); return; }
      else { const j = running; running = null; if ('vector' in r) j?.resolve(r.vector); else j?.reject(new TranslatableError(failure(r.error).content)); }
      advance();
    });
    // Out of memory for example: what was waiting will be tried again later.
    const lost = (detail: string) => { if (c === child) { close(); failAll(failure(detail)); } };
    c.on('error', (e) => lost(e.message));
    c.on('exit', (code, signal) => lost(`stopped (${signal ?? code})`));
    child = c;
  };
  const advance = () => {
    clearTimeout(idle);
    if (!running && !waiting.length) { if (child) idle = setTimeout(close, o.idleMs ?? 30 * 60_000).unref(); return; }
    if (!child) open();
    if (!loaded || running) return;
    running = waiting.shift()!;
    child!.send({ text: running.text });
  };

  const embed: Engine['embed'] = async (texts, use = 'document') => {
    if (!ready) { if (!installing) install().catch(() => {}); throw new EngineUnavailable(error ?? msg('The search model is still being downloaded.')); }
    const jobs = texts.map((text) => new Promise<Float32Array>((resolve, reject) => {
      const job = { text: model.prefix[use] + text, resolve, reject };
      // Someone waits for a search, not for the indexing.
      if (use === 'query') waiting.unshift(job); else waiting.push(job);
    }));
    advance();
    return { vectors: await Promise.all(jobs), usage: NO_USAGE };
  };
  return {
    model, install, embed,
    state: (): LocalState => ({ state: installing ? 'installing' : ready ? 'ready' : 'absent', done: ready ? total : done, total, error }),
    /** Stops everything and frees the disk. */
    async remove() { await stop(); ready = false; error = null; await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
    stop: () => stop(),
  };
  async function stop() {
    const i = installing, c = child;
    i?.abort.abort();
    failAll(failure('stopped'));
    close();
    await i?.finished.catch(() => {});
    if (c && c.exitCode === null && c.signalCode === null) await new Promise((r) => c.once('exit', r));
  }
};
export type LocalSearch = ReturnType<typeof createLocalSearch>;
