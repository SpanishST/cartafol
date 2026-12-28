/** Process apart that turns texts into vectors, one at a time. Started by local-search.ts, which gives the folder of the model. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WorkerReply } from './local-search.ts';

const [dir, max] = [process.argv[2]!, Number(process.argv[3])];
const reply = (r: WorkerReply) => { process.send!(r); };
const detail = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
process.on('disconnect', () => process.exit());
// The rest of the machine goes first. Some systems refuse: too bad.
try { os.setPriority(10); } catch { /* same priority as the server */ }

const load = async () => {
  const [{ default: ort }, { Tokenizer }] = await Promise.all([import('onnxruntime-node'), import('@huggingface/tokenizers')]);
  const json = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const tokenizer = new Tokenizer(json('tokenizer.json'), json('tokenizer_config.json'));
  const session = await ort.InferenceSession.create(path.join(dir, 'onnx/model_q4.onnx'), { intraOpNumThreads: Math.min(4, os.availableParallelism()), logSeverityLevel: 3 });
  return async (text: string) => {
    let { ids } = tokenizer.encode(text);
    if (ids.length > max) ids = [...ids.slice(0, max - 1), ids.at(-1)!];
    const tensor = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [1, v.length]);
    const r = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) });
    return Float32Array.from(r.sentence_embedding!.data as Float32Array);
  };
};

try {
  const embed = await load();
  process.on('message', ({ text }: { text: string }) => { embed(text).then((vector) => reply({ vector }), (e) => reply({ error: detail(e), loading: false })); });
  reply({ ready: true });
} catch (e) { reply({ error: detail(e), loading: true }); }
