import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../src/harness.ts';
import { splitText, fuse, ftsQuery } from '../src/search.ts';
import { BATCH, gather, nextOffset } from '../src/shared/views.ts';

const pages = ['# Perrin Garage\n\n| Total | **1 389,00 €** |\n\non 1[illegible] February 2026, customer’s copy'];
const field = (kind: 'date' | 'amount' | 'other', value: string, quote: string) => check({ key: 'x', kind, value, page: 1, quote }, pages);

test('check: accepts evidence despite the formatting', () => {
  assert.equal(field('amount', '1389.00', 'Total 1 389,00 €'), null);
  assert.equal(field('amount', '1389', '1 389,00 €'), null);
  assert.equal(field('other', 'yes', "customer's copy"), null);
});
test('check: refuses what is not proven', () => {
  assert.equal(field('amount', '1398.00', 'Total 1 389,00 €'), 'amount missing from the quote');
  assert.equal(field('amount', '12.00', 'Discount 12,00 €'), 'quote not found');
  assert.equal(field('date', '2026-02-31', 'February 2026'), 'impossible date');
  assert.equal(field('other', 'x', ' '), 'no quote');
});
test('splitting: never two pages in a passage, nothing lost', () => {
  const long = Array.from({ length: 200 }, (_, i) => `line ${i} of the contract`).join('\n');
  const p = splitText('t', 'desc', [long, 'z'.repeat(4000)]);
  assert.ok(p.every((x) => x.text.length <= 1601));
  assert.equal(p.filter((x) => x.page === 1).slice(1).map((x) => x.text).join('\n'), long);
  assert.equal(p.filter((x) => x.page === 2).map((x) => x.text).join('').length, 4000);
});
test('search: FTS query without dangerous syntax', () => {
  assert.equal(ftsQuery('contract n° "40" AND (x* OR'), '"contract" OR "40" OR "AND"');
  assert.equal(ftsQuery('?!'), '');
});
test('fusion: a document ranked well in both lists comes first', () => {
  assert.deepEqual(fuse([['a', 'b', 'b'], ['b', 'c']]), ['b', 'a', 'c']);
});
test('batches: they follow each other until the total, and a document pushed down comes once', () => {
  const batch = (from: number, total: number) => ({ total, documents: Array.from({ length: Math.min(BATCH, total - from) }, (_, i) => ({ id: from + i })) });
  const one = batch(0, 120), two = batch(BATCH, 120), three = batch(2 * BATCH, 120);
  assert.deepEqual([nextOffset(one, [one]), nextOffset(two, [one, two]), nextOffset(three, [one, two, three])], [BATCH, 2 * BATCH, undefined]);
  assert.equal(nextOffset(batch(0, BATCH), [batch(0, BATCH)]), undefined);
  assert.equal(gather([one, two, three]).length, 120);
  assert.deepEqual(gather([{ total: 3, documents: [{ id: 1 }, { id: 2 }] }, { total: 3, documents: [{ id: 2 }, { id: 3 }] }]).map((d) => d.id), [1, 2, 3]);
});
