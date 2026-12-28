import fs from 'node:fs';
import path from 'node:path';
import { config, writeJson, readExpected, readSearches, type Expected, type Model } from './config.ts';
import { hash, listDocuments, preparePages, type Entry } from './documents.ts';
import { VERSION } from '@cartafol/core/harness.ts';
import { BudgetReached, EngineUnavailable, InvalidReply, NO_USAGE } from '@cartafol/core/engine.ts';
import { splitText } from '@cartafol/core/search.ts';
import { spent, read, engineFor } from './reading.ts';
import { evaluate, type Result } from './search.ts';
import { tally, compareTelegram, asPercent, type Run } from './score.ts';

const PARALLEL = 4; // documents read at the same time, per model
const dollars = (n: number) => `$${n.toFixed(4)}`;
const slug = (id: string) => id.replace(/[^\w.-]+/g, '_');
const runFile = (m: Model, e: Pick<Entry, 'id' | 'variant'>) => path.join(config.results, 'readings', slug(m.id), `${e.id}.${e.variant}.json`);

type Kept = Run & { key: string };
const keyOf = (m: Model, e: Entry) => JSON.stringify([VERSION, m.reasoning, config.categories, hash(e)]);
const load = (m: Model, e: Entry): Kept | null => {
  const f = runFile(m, e);
  if (!fs.existsSync(f)) return null;
  const g = JSON.parse(fs.readFileSync(f, 'utf8')) as Kept;
  return g.key === keyOf(m, e) ? g : null;
};

const documentsOrError = () => {
  const d = listDocuments();
  if (!d.length) throw new Error(`No document in ${path.join(config.data, 'documents')}.`);
  return d;
};

const checkCommand = async () => {
  const entries = documentsOrError();
  let pages = 0;
  const issues: string[] = [];
  for (const e of entries) {
    try { pages += (await preparePages(e)).length; } catch (err) { issues.push(`${e.id}: ${err instanceof Error ? err.message : err}`); }
  }
  const ids = new Set(entries.map((e) => e.id));
  const expected = readExpected(), searches = readSearches();
  for (const [id, a] of Object.entries(expected)) {
    if (!ids.has(id)) issues.push(`expected.json: no document "${id}"`);
    if (!config.categories.some((d) => d.name === a.category)) issues.push(`expected.json, ${id}: unknown category "${a.category}"`);
  }
  for (const r of searches) if (!ids.has(r.document)) issues.push(`searches.json: no document "${r.document}"`);
  if (!config.key) issues.push('no OpenRouter key in the .env file');
  console.log(`${ids.size} documents, ${entries.filter((e) => e.variant === 'telegram').length} of them also received through Telegram, ${pages} pages in total.`);
  console.log(`${Object.values(expected).filter((a) => a.verified).length} documents with checked values, ${searches.length} sample searches.`);
  console.log(issues.length ? `To fix:\n- ${issues.join('\n- ')}` : 'Everything is ready.');
  if (issues.length) process.exitCode = 1;
};

const readCommand = async () => {
  const entries = documentsOrError();
  let stop: EngineUnavailable | null = null;
  await Promise.all(config.models.reading.map(async (m) => {
    const queue = entries.filter((e) => { const g = load(m, e); return !g || g.error; });
    if (queue.length < entries.length) console.log(`${m.id}: ${entries.length - queue.length} results already obtained`);
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let e = queue.shift(); e && !stop; e = queue.shift()) {
        const start = performance.now();
        const kept: Kept = { key: keyOf(m, e), model: m.id, document: e.id, variant: e.variant, pages: 0, usage: NO_USAGE, reading: null, error: null };
        try {
          const images = await preparePages(e);
          kept.pages = images.length;
          kept.reading = await read(m, images);
          kept.usage = kept.reading.usage;
        } catch (err) {
          // Key refused or limit reached: no point in trying the other documents.
          if (err instanceof BudgetReached || !config.key) { stop = err as EngineUnavailable; return; }
          kept.error = err instanceof Error ? err.message : String(err);
          if (err instanceof InvalidReply) kept.usage = err.usage;
        }
        writeJson(runFile(m, e), kept);
        console.log(`${kept.error ? 'FAILED' : 'read  '} ${m.id} · ${e.id} (${e.variant}) · ${Math.round((performance.now() - start) / 1000)} s · ${dollars(kept.usage.cost)}${kept.error ? ` · ${kept.error}` : ''}`);
      }
    }));
  }));
  console.log(`Spent in this run: ${dollars(spent.total)}`);
  if (stop) throw stop;
};

const firstModel = () => config.models.reading[0]!;

const expectedCommand = () => {
  const expected: Record<string, Expected> = readExpected();
  let added = 0;
  for (const e of documentsOrError()) {
    if (e.variant !== 'scan' || expected[e.id]) continue;
    const l = load(firstModel(), e)?.reading;
    if (!l) continue;
    const values = (n: 'date' | 'amount') => [...new Set(l.fields.filter((c) => c.kind === n && !c.problem).map((c) => (n === 'amount' ? Number(c.value).toFixed(2) : c.value)))];
    expected[e.id] = { verified: false, category: l.category, sender: l.sender, dates: values('date'), amounts: values('amount') };
    added++;
  }
  const f = path.join(config.data, 'expected.json');
  writeJson(f, expected);
  console.log(`${added} documents added to ${f}.\nCompare each one with the paper, correct it, add what is missing, then set "verified": true.`);
};

const searchCommand = async () => {
  const searches = readSearches();
  if (!searches.length) throw new Error(`No search in ${path.join(config.data, 'searches.json')}.`);
  const passages = documentsOrError().filter((e) => e.variant === 'scan').flatMap((e) => { const l = load(firstModel(), e)?.reading; return l ? splitText(l.title, l.description, l.pages.map((p) => p.content)).map((p) => ({ ...p, document: e.id })) : []; });
  if (!passages.length) throw new Error('Run "npm run bench -- read" first.');
  const { results, usage } = await evaluate(engineFor(firstModel()), passages, searches);
  writeJson(path.join(config.results, 'search.json'), results);
  for (const r of results) console.log(`${r.rank && r.rank <= 3 ? 'ok   ' : 'MISSED '} "${r.query}" → ${r.document}: ${r.rank ? `rank ${r.rank}` : 'missing'}`);
  console.log(`${results.filter((r) => r.rank && r.rank <= 3).length} of ${results.length} in the top 3, ${passages.length} passages, ${dollars(usage.cost)}`);
};

const reportCommand = () => {
  const entries = documentsOrError(), expected = readExpected();
  const verified = Object.values(expected).filter((a) => a.verified).length;
  const byModel = config.models.reading.map((m) => ({ m, runs: entries.flatMap((e) => load(m, e) ?? []) })).filter((x) => x.runs.length);
  if (!byModel.length) throw new Error('No results. Run "npm run bench -- read" first.');
  const tallies = byModel.map(({ m, runs }) => tally(m.id, runs, expected));
  const l: string[] = ['# Benchmark', '', `${new Set(entries.map((e) => e.id)).size} documents, ${verified} of them checked by hand. Thresholds: 95% of dates and amounts, right document in the top 3 for 90% of searches.`, '',
    '| Model | Dates and amounts | Category | Sender | Unproven fields | Split wrongly | Failures | Cost per 1,000 pages | Median time |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...tallies.map((b) => b.row), ''];
  for (const { m, runs } of byModel) if (runs.length < entries.length) l.push(`**Incomplete:** ${m.id} read ${runs.length} entries out of ${entries.length}.`, '');
  if (!verified) l.push('**No checked values:** the accuracy columns mean nothing yet. Run "npm run bench -- expected".', '');
  else {
    const ok = tallies.filter((b) => b.total && b.found / b.total >= 0.95).map((b) => b.model);
    l.push(`**Reading:** ${ok.length ? `threshold reached by ${ok.join(', ')}` : 'no model reaches 95%'}.`, '');
  }
  const tg = byModel.flatMap(({ m, runs }) => { const c = compareTelegram(runs, expected); return c ? [`| ${m.id} | ${asPercent(c.scan.found, c.scan.total)} | ${asPercent(c.telegram.found, c.telegram.total)} | ${c.documents} |`] : []; });
  if (tg.length) l.push('## Scan or Telegram photo', '', '| Model | Scan | Telegram | Documents |', '| --- | --- | --- | --- |', ...tg, '');
  const searchFile = path.join(config.results, 'search.json');
  if (fs.existsSync(searchFile)) {
    const r = JSON.parse(fs.readFileSync(searchFile, 'utf8')) as Result[];
    const good = r.filter((x) => x.rank && x.rank <= 3).length;
    l.push('## Search', '', `Right document in the top 3: ${good} of ${r.length}, threshold ${good / r.length >= 0.9 ? 'reached' : 'not reached'}.`, '', ...r.filter((x) => !x.rank || x.rank > 3).map((x) => `- "${x.query}": expected ${x.document}, got ${x.top.join(', ') || 'nothing'}`), '');
  }
  if (tallies.some((b) => b.missed.length)) l.push('## Missed values', '', ...tallies.filter((b) => b.missed.length).flatMap((b) => [`### ${b.model}`, '', ...b.missed.map((x) => `- ${x}`), '']));
  const f = path.join(config.results, 'report.md');
  fs.mkdirSync(config.results, { recursive: true });
  fs.writeFileSync(f, l.join('\n'));
  console.log(l.join('\n') + `\nReport: ${f}`);
};

const commands: Record<string, () => void | Promise<void>> = { check: checkCommand, read: readCommand, expected: expectedCommand, search: searchCommand, report: reportCommand };
const command = commands[process.argv[2] ?? ''];
if (!command) { console.error(`Usage: npm run bench -- <${Object.keys(commands).join(' | ')}>`); process.exit(2); }
try { await command(); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
