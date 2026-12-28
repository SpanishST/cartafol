/** Process apart that turns texts into vectors, one at a time. Started by local-search.ts, which gives the folder of the model. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorkerOptions, WorkerReply } from './local-search.ts';

const { dir, graph, output, maxTokens: max } = JSON.parse(process.argv[2]!) as WorkerOptions;
const reply = (r: WorkerReply) => { process.send!(r); };
const detail = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
process.on('disconnect', () => process.exit());
// The rest of the machine goes first. Some systems refuse: too bad.
try { os.setPriority(10); } catch { /* same priority as the server */ }

const load = async () => {
  const [{ default: ort }, { Tokenizer }] = await Promise.all([import('onnxruntime-node'), import('@huggingface/tokenizers')]);
  const json = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const tokenizer = new Tokenizer(json('tokenizer.json'), json('tokenizer_config.json'));
  const session = await ort.InferenceSession.create(path.join(dir, graph), { intraOpNumThreads: Math.min(4, os.availableParallelism()), logSeverityLevel: 3 });
  return async (text: string) => {
    let { ids } = tokenizer.encode(text);
    if (ids.length > max) ids = [...ids.slice(0, max - 1), ids.at(-1)!];
    const tensor = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [1, v.length]);
    const inputs = { input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)), ...(session.inputNames.includes('token_type_ids') ? { token_type_ids: tensor(ids.map(() => 0)) } : {}) };
    if (output === 'text') return Float32Array.from((await session.run(inputs, ['sentence_embedding'])).sentence_embedding!.data as Float32Array);
    const { data, dims } = (await session.run(inputs, ['last_hidden_state'])).last_hidden_state!, size = dims[2]!, mean = new Float32Array(size);
    (data as Float32Array).forEach((v, i) => { mean[i % size]! += v / ids.length; });
    return mean;
  };
};

try {
  const embed = await load();
  process.on('message', ({ text }: { text: string }) => { embed(text).then((vector) => reply({ vector }), (e) => reply({ error: detail(e), loading: false })); });
  reply({ ready: true });
} catch (e) { reply({ error: detail(e), loading: true }); }
