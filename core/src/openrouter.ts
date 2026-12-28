import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import { addUsage, EngineUnavailable, InvalidReply, NO_USAGE, type EngineRequest, type Engine, type Usage } from './engine.ts';
import { msg } from './messages.ts';
import { instructQuery } from './search.ts';
import { TranslatableError, type Message } from './shared/i18n.ts';

export type Reasoning = 'none' | 'low' | 'medium' | 'high';
export type Purpose = 'query' | 'document' | (string & {});
export type Call = {
  route: string; model: string; usage: Usage; error: string | null; /** The error, to show. */ shown: Message | null;
  /** Name of the request, or what a text to embed is for. */ purpose: Purpose; attempt: number; /** Pause before the next attempt, null if there is none. */ retryMs: number | null;
  /** Given by OpenRouter: who really answered, and the number to quote to its support. */ provider: string | undefined; request: string | undefined;
};
type Service = { url: string; key: string };
export type Options = Service & {
  model: string;
  /** For requests without images. The same one by default. */
  textModel?: string;
  reasoning: Reasoning;
  /** Without `service`, embeddings go through the same one as everything else. */
  embeddings: { id: string; dimensions: number; service?: Service | undefined };
  /** Called before each request: throw BudgetReached to stop everything. */
  before?: () => void;
  /** Called after each request, successful or not. */
  after?: (a: Call) => void;
  /** The model answered, but not in the requested format. `last`: no other try. */
  refused?: (r: { purpose: Purpose; model: string; reason: Message; last: boolean }) => void;
  pauseMs?: number;
};

type Reply = {
  id?: string;
  provider?: string;
  error?: { code?: number; message?: string };
  choices?: { finish_reason?: string; message?: { content?: string | null }; error?: { code?: number; message?: string } }[];
  data?: { index: number; embedding: number[] }[];
  usage?: { cost?: number; prompt_tokens?: number; completion_tokens?: number };
};

const RETRY = new Set([408, 429, 500, 502, 503, 504, 529]);
/** Account, key, credit or setting to fix: the document is not to blame. */
const WAIT = new Set([401, 402, 403, 404]);

// Only providers that declare they keep no data.
const PRIVATE = { zdr: true, data_collection: 'deny' };
const isOpenRouter = (url: string) => /(^|\.)openrouter\.ai$/.test(new URL(url).hostname);

export const createOpenRouter = (o: Options): Engine => {
  const pauseMs = o.pauseMs ?? 2000;

  const call = async (purpose: Purpose, route: string, model: string, body: object, service: Service = o): Promise<{ r: Reply; usage: Usage }> => {
    const separate = service !== o;
    if (!service.key) throw new EngineUnavailable(separate ? msg('No key for the search service: enter it in Cartafol, on the AI engine page.') : msg('No OpenRouter key: enter it in Cartafol, on the AI engine page.'), true);
    for (let attempt = 1; ; attempt++) {
      o.before?.();
      const start = performance.now();
      let code = 0, message = '', provider: string | undefined, request: string | undefined, usage = NO_USAGE, pause = pauseMs * 2 ** (attempt - 1);
      try {
        const http = await fetch(service.url + route, {
          method: 'POST',
          headers: { Authorization: `Bearer ${service.key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: model, ...body }),
          signal: AbortSignal.timeout(180_000),
        });
        const r = (await http.json()) as Reply;
        usage = { cost: r.usage?.cost ?? 0, input: r.usage?.prompt_tokens ?? 0, output: r.usage?.completion_tokens ?? 0, ms: Math.round(performance.now() - start) };
        provider = r.provider; request = r.id;
        // OpenRouter can answer 200 with an error in the body.
        const err = r.error ?? r.choices?.[0]?.error;
        if (http.ok && !err) { o.after?.({ route, model, usage, error: null, shown: null, purpose, attempt, retryMs: null, provider, request }); return { r, usage }; }
        code = err?.code ?? http.status;
        message = err?.message ?? http.statusText;
        const after = Number(http.headers.get('retry-after'));
        if (after > 0) pause = Math.min(after * 1000, 60_000);
      } catch (e) {
        code = 503;
        const cause = e instanceof Error ? (e.cause as { code?: string } | undefined)?.code : undefined;
        message = `${e instanceof Error ? e.message : e}${cause ? ` (${cause})` : ''}`;
      }
      const error = `error ${code}: ${message}`, shown = msg(separate ? 'Search service, error {code}: {detail}' : 'OpenRouter, error {code}: {detail}', { code, detail: message });
      const again = RETRY.has(code) && attempt < 4;
      o.after?.({ route, model, usage: { ...usage, ms: Math.round(performance.now() - start) }, error, shown, purpose, attempt, retryMs: again ? pause : null, provider, request });
      if (WAIT.has(code)) throw new EngineUnavailable(shown, true);
      if (!RETRY.has(code)) throw new TranslatableError(shown);
      if (!again) throw new EngineUnavailable(shown);
      await wait(pause);
    }
  };

  return {
    /** Output that matches the schema, or a single second try with the error, then InvalidReply. */
    async ask<T>({ name, schema, prompt, text, images = [] }: EngineRequest<T>) {
      // Some providers refuse the bounds Zod adds to integers.
      const { $schema: _, ...json } = z.toJSONSchema(schema, { override: ({ jsonSchema }) => { delete jsonSchema.minimum; delete jsonSchema.maximum; } }) as Record<string, unknown>;
      const messages: object[] = [
        { role: 'system', content: prompt },
        { role: 'user', content: [{ type: 'text', text: text }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${i.toString('base64')}` } }))] },
      ];
      const model = images.length ? o.model : o.textModel || o.model;
      let total = NO_USAGE;
      for (let attempt = 1; ; attempt++) {
        const { r, usage } = await call(name, '/chat/completions', model, {
          messages,
          max_tokens: 32_000,
          reasoning: { effort: o.reasoning },
          response_format: { type: 'json_schema', json_schema: { name: name, strict: true, schema: json } },
          // Without require_parameters, a provider can silently ignore the schema.
          provider: { ...PRIVATE, require_parameters: true },
        });
        total = addUsage(total, usage);
        const choice = r.choices?.[0];
        const raw = choice?.message?.content ?? '';
        let error: string, shown: Message;
        if (choice?.finish_reason === 'length') { error = 'the answer was cut off, too long'; shown = msg('the answer was cut off, too long'); }
        else {
          try {
            const parsed = schema.safeParse(JSON.parse(raw));
            if (parsed.success) return { value: parsed.data, usage: total };
            error = z.prettifyError(parsed.error); shown = { m: error };
          } catch { error = "it is not valid JSON"; shown = msg('it is not valid JSON'); }
        }
        o.refused?.({ purpose: name, model, reason: shown, last: attempt === 2 });
        if (attempt === 2) throw new InvalidReply(msg('Invalid answer after a second try: {error}', { error: shown }), total);
        messages.push({ role: 'assistant', content: raw || '(empty)' }, { role: 'user', content: `Answer refused: ${error}. Return only the complete, corrected JSON.` });
      }
    },

    async embed(texts, use) {
      const { id, dimensions, service } = o.embeddings;
      // "provider" is specific to OpenRouter: other services, such as OpenAI, refuse an unknown parameter.
      const privacy = !service || isOpenRouter(service.url) ? { provider: PRIVATE } : {};
      const vectors: Float32Array[] = [];
      let total = NO_USAGE;
      for (let i = 0; i < texts.length; i += 32) {
        const batch = texts.slice(i, i + 32).map((x) => (use === 'query' ? instructQuery(x) : x));
        const { r, usage } = await call(use ?? 'document', '/embeddings', id, { input: batch, dimensions, encoding_format: 'float', ...privacy }, service);
        total = addUsage(total, usage);
        const data = [...(r.data ?? [])].sort((a, b) => a.index - b.index);
        if (data.length !== batch.length) throw new TranslatableError(msg('Embeddings: {n} vectors received for {total} texts.', { n: data.length, total: batch.length }));
        for (const d of data) {
          if (d.embedding.length < dimensions) throw new TranslatableError(msg('Embeddings: {n} dimensions received, {expected} expected.', { n: d.embedding.length, expected: dimensions }));
          // If the provider ignores "dimensions", keep the first ones: Qwen3 Embedding is designed for that.
          vectors.push(Float32Array.from(d.embedding.slice(0, dimensions)));
        }
      }
      return { vectors, usage: total };
    },
  };
};
