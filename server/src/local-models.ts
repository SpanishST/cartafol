import type { Use } from '@cartafol/core/engine.ts';
import type { LocalModelId } from '@cartafol/core/shared/contract.ts';

export type LocalModel = {
  id: LocalModelId; dimensions: number; maxTokens: number;
  /** Measured in the Docker image, while indexing. */
  memoryMb: number;
  /** Repository on Hugging Face, at a fixed revision: the files checked are those that were tested. */
  repository: string; revision: string; files: { path: string; size: number; sha256: string }[];
  /** File to open, and what it gives: the vector of the text, or one per token to average. */
  graph: string; output: 'text' | 'tokens';
  /** What the model expects before a text. */
  prefix: Record<Use, string>;
  /** Beyond this, two documents usually have nothing in common. Each model has its own scale. */
  similarDistance: number;
};

const GEMMA = {
  dimensions: 768, maxTokens: 2048, output: 'text', similarDistance: 0.5,
  repository: 'onnx-community/embeddinggemma-300m-ONNX', revision: '5090578d9565bb06545b4552f76e6bc2c93e4a66',
  prefix: { query: 'task: search result | query: ', document: 'title: none | text: ' },
} as const;
const GEMMA_TOKENIZER = [
  { path: 'tokenizer.json', size: 20_323_312, sha256: '4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47' },
  { path: 'tokenizer_config.json', size: 1_156_830, sha256: '3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a' },
];

/**
 * From the least to the most demanding. Right document first, in 65 searches among invented papers: 45, 59 and 61; 63 for Qwen3 Embedding 8B online.
 * Tried and left out, heavier than the recommended one without finding better: BGE-M3, Arctic Embed L 2.0, Qwen3 Embedding 0.6B.
 */
export const LOCAL_MODELS: LocalModel[] = [
  {
    id: 'multilingual-e5-small', dimensions: 384, maxTokens: 512, memoryMb: 450, graph: 'onnx/model_int8.onnx', output: 'tokens', similarDistance: 0.105,
    repository: 'Xenova/multilingual-e5-small', revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78',
    files: [
      { path: 'tokenizer.json', size: 17_082_730, sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39' },
      { path: 'tokenizer_config.json', size: 443, sha256: 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b' },
      { path: 'onnx/model_int8.onnx', size: 118_054_593, sha256: '4d24e2bc01a447951524466ef533e52944bf48509e6552810bcee1a2711cb02c' },
    ],
    prefix: { query: 'query: ', document: 'passage: ' },
  },
  {
    ...GEMMA, id: 'embeddinggemma-300m-q4', memoryMb: 450, graph: 'onnx/model_q4.onnx',
    files: [
      ...GEMMA_TOKENIZER,
      { path: 'onnx/model_q4.onnx', size: 519_322, sha256: 'ad1dfee81a70f7944b9b9d1cc6e48075b832881cf33fab2f2b248be78f3f0043' },
      { path: 'onnx/model_q4.onnx_data', size: 196_725_760, sha256: '599962c3143b040de2dd05e5975be3e9091dd067cacc6a8f7186e3203bab9e02' },
    ],
  },
  {
    ...GEMMA, id: 'embeddinggemma-300m', memoryMb: 750, graph: 'onnx/model.onnx',
    files: [
      ...GEMMA_TOKENIZER,
      { path: 'onnx/model.onnx', size: 479_932, sha256: 'ea91fd315a7c152d427d231746f0f811a1ac93beaba656abfdf2b24e091265e4' },
      { path: 'onnx/model.onnx_data', size: 1_234_521_088, sha256: 'ef835ae565d8695236652475903078e8ed794c7c35faf1164d78ec3238e8a88d' },
    ],
  },
];
export const LOCAL_IDS = LOCAL_MODELS.map((m) => m.id);
export const RECOMMENDED: LocalModelId = 'embeddinggemma-300m-q4';
