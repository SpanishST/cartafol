import { classify, extract, PAGES_PER_CALL, type Classified, type ReadPage } from '@cartafol/core/harness.ts';
import { addUsage, BudgetReached, NO_USAGE, type Usage } from '@cartafol/core/engine.ts';
import { createOpenRouter } from '@cartafol/core/openrouter.ts';
import { config, type Model } from './config.ts';

export type Reading = Classified & { pages: ReadPage[]; usage: Usage };

/** What this run has spent, all models together. */
export const spent = { total: 0 };

export const engineFor = (m: Model) => createOpenRouter({
  url: config.url, key: config.key, model: m.id, reasoning: m.reasoning, embeddings: config.models.embeddings,
  pauseMs: Number(process.env.BENCH_PAUSE_MS ?? 2000),
  before: () => { if (spent.total >= config.budget) throw new BudgetReached(`Limit of $${config.budget} reached. Raise BENCH_BUDGET to continue, the results so far are kept.`); },
  after: (a) => { spent.total += a.usage.cost; },
});

/** The same path as the server, for a single document. */
export const read = async (m: Model, images: Buffer[]): Promise<Reading> => {
  const engine = engineFor(m);
  const pages: ReadPage[] = [];
  let usage = NO_USAGE;
  for (let i = 0; i < images.length; i += PAGES_PER_CALL) {
    const batch = await extract(engine, images.slice(i, i + PAGES_PER_CALL), pages.at(-1)?.content ?? null);
    pages.push(...batch.pages);
    usage = addUsage(usage, batch.usage);
  }
  const c = await classify(engine, pages.map((p) => p.content), config.categories);
  return { ...c.value, pages, usage: addUsage(usage, c.usage) };
};
