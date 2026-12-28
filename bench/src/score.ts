import type { Expected } from './config.ts';
import type { Variant } from './documents.ts';
import { flatten } from '@cartafol/core/harness.ts';
import type { Usage } from '@cartafol/core/engine.ts';
import type { Reading } from './reading.ts';

export type Run = { model: string; document: string; variant: Variant; pages: number; usage: Usage; reading: Reading | null; error: string | null };
export type Score = { found: number; total: number; missed: string[] };

/** Expected dates and amounts that were found. A document that failed counts as entirely missed. */
export const score = (e: Run, a: Expected): Score => {
  const fields = e.reading?.fields ?? [];
  const dates = new Set(fields.filter((c) => c.kind === 'date').map((c) => c.value));
  const amounts = new Set(fields.filter((c) => c.kind === 'amount').map((c) => Number(c.value)));
  const missed = [...a.dates.filter((d) => !dates.has(d)), ...a.amounts.filter((m) => !amounts.has(Number(m)))];
  const total = a.dates.length + a.amounts.length;
  return { found: total - missed.length, total, missed };
};

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : 'n/a');
const median = (v: number[]) => { const t = [...v].sort((a, b) => a - b); return t.length ? t[Math.floor(t.length / 2)]! : 0; };

export type Tally = { model: string; found: number; total: number; row: string; missed: string[] };

export const tally = (model: string, runs: Run[], expected: Record<string, Expected>): Tally => {
  const scans = runs.filter((e) => e.variant === 'scan');
  const scores = scans.flatMap((e) => { const a = expected[e.document]; return a?.verified ? [{ e, a, n: score(e, a) }] : []; });
  const sum = (l: { n: Score }[]) => l.reduce((s, x) => ({ found: s.found + x.n.found, total: s.total + x.n.total }), { found: 0, total: 0 });
  const { found, total } = sum(scores);
  const categories = scores.filter((x) => x.e.reading?.category === x.a.category).length;
  const senders = scores.filter((x) => x.a.sender && x.e.reading && flatten(x.e.reading.sender).includes(flatten(x.a.sender))).length;
  const withSender = scores.filter((x) => x.a.sender).length;
  const fields = scans.flatMap((e) => e.reading?.fields ?? []);
  const withReading = scans.filter((e) => e.reading);
  const pages = runs.reduce((s, e) => s + e.pages, 0);
  const cost = runs.reduce((s, e) => s + e.usage.cost, 0);
  const cells = [
    model, pct(found, total), pct(categories, scores.length), pct(senders, withSender),
    pct(fields.filter((c) => c.problem).length, fields.length),
    `${withReading.filter((e) => e.reading!.pages.filter((p) => p.starts_document).length !== 1).length} of ${withReading.length}`,
    `${runs.filter((e) => e.error).length} of ${runs.length}`,
    pages ? `$${((1000 * cost) / pages).toFixed(2)}` : 'n/a',
    `${Math.round(median(withReading.map((e) => e.usage.ms)) / 1000)} s`,
  ];
  return { model, found, total, row: `| ${cells.join(' | ')} |`, missed: scores.filter((x) => x.n.missed.length).map((x) => `${x.e.document}: ${x.n.missed.join(', ')}${x.e.error ? ` (failed: ${x.e.error})` : ''}`) };
};

/** Compares scan and Telegram photo on the same documents. */
export const compareTelegram = (runs: Run[], expected: Record<string, Expected>): { scan: Score; telegram: Score; documents: number } | null => {
  const tg = runs.filter((e) => e.variant === 'telegram' && expected[e.document]?.verified);
  const pairs = tg.flatMap((t) => { const s = runs.find((e) => e.variant === 'scan' && e.document === t.document); return s ? [{ t, s, a: expected[t.document]! }] : []; });
  if (!pairs.length) return null;
  const combine = (l: Score[]): Score => ({ found: l.reduce((s, n) => s + n.found, 0), total: l.reduce((s, n) => s + n.total, 0), missed: l.flatMap((n) => n.missed) });
  return { scan: combine(pairs.map((p) => score(p.s, p.a))), telegram: combine(pairs.map((p) => score(p.t, p.a))), documents: pairs.length };
};

export const asPercent = pct;
