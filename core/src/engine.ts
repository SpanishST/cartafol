import type { z } from 'zod';
import { TranslatableError, type Message } from './shared/i18n.ts';

export type Usage = { cost: number; input: number; output: number; ms: number };
export const NO_USAGE: Usage = { cost: 0, input: 0, output: 0, ms: 0 };
export const addUsage = (a: Usage, b: Usage): Usage => ({ cost: a.cost + b.cost, input: a.input + b.input, output: a.output + b.output, ms: a.ms + b.ms });

/** The service does not answer, refuses the key, or the limit is reached: try again later, the document is not to blame. */
export class EngineUnavailable extends TranslatableError {
  /** It will not come back by itself: a key, a credit or a setting has to be fixed. */
  blocked: boolean;
  constructor(message: Message | string, blocked = false) { super(message); this.blocked = blocked; }
}
export class BudgetReached extends EngineUnavailable { constructor(message: Message | string) { super(message, true); } }
/** The model answered, but not in the requested format, even after a second try. */
export class InvalidReply extends TranslatableError {
  usage: Usage;
  constructor(message: Message | string, usage: Usage) { super(message); this.usage = usage; }
}

export type EngineRequest<T> = { name: string; schema: z.ZodType<T>; prompt: string; text: string; images?: Buffer[] };

/** Search models do not prepare a question and a document in the same way. */
export type Use = 'query' | 'document';

/** The contract shared by all engines: an OpenAI-compatible API today, Claude Code and Codex later. */
export type Engine = {
  ask<T>(d: EngineRequest<T>): Promise<{ value: T; usage: Usage }>;
  /** `document` by default. */
  embed(texts: string[], use?: Use): Promise<{ vectors: Float32Array[]; usage: Usage }>;
};
