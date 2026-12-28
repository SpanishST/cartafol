import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const here = path.resolve(import.meta.dirname, '..');
const readJson = (f: string): unknown => JSON.parse(fs.readFileSync(f, 'utf8'));

const Models = z.object({
  reading: z.array(z.object({ id: z.string(), reasoning: z.enum(['none', 'low', 'medium', 'high']) })).min(1),
  embeddings: z.object({ id: z.string(), dimensions: z.number().int().positive() }),
});
export type Model = z.infer<typeof Models>['reading'][number];

/** The BENCH_* variables let the tests work in a separate folder. */
export const config = {
  data: process.env.BENCH_DATA ?? path.join(here, 'data'),
  results: process.env.BENCH_RESULTS ?? path.join(here, 'results'),
  url: process.env.OPENROUTER_URL ?? 'https://openrouter.ai/api/v1',
  key: process.env.OPENROUTER_API_KEY ?? '',
  budget: Number(process.env.BENCH_BUDGET || 2),
  models: Models.parse(readJson(path.join(here, 'models.json'))),
  categories: z.array(z.object({ name: z.string(), description: z.string() })).parse(readJson(path.join(here, 'categories.json'))),
};

const Expected = z.object({
  verified: z.boolean(),
  category: z.string(),
  sender: z.string(),
  dates: z.array(z.iso.date()),
  amounts: z.array(z.string().regex(/^-?\d+\.\d{2}$/, 'write 84.20, with a point and two decimals')),
});
export type Expected = z.infer<typeof Expected>;
const ExpectedValues = z.record(z.string(), Expected);
const Searches = z.array(z.object({ query: z.string().min(1), document: z.string().min(1) }));
export type Search = z.infer<typeof Searches>[number];

const readOrEmpty = <T>(name: string, schema: z.ZodType<T>, empty: T): T => {
  const f = path.join(config.data, name);
  if (!fs.existsSync(f)) return empty;
  const parsed = schema.safeParse(readJson(f));
  if (!parsed.success) throw new Error(`${f} is not filled in correctly:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
};
export const readExpected = () => readOrEmpty('expected.json', ExpectedValues, {});
export const readSearches = () => readOrEmpty('searches.json', Searches, []);
export const writeJson = (f: string, v: unknown) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
};
