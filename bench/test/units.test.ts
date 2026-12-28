import assert from 'node:assert/strict';
import { test } from 'node:test';
import { score, type Run } from '../src/score.ts';

test('score: a failure counts as everything missed', () => {
  const e = { document: 'd', reading: null } as unknown as Run;
  assert.deepEqual(score(e, { verified: true, category: '', sender: '', dates: ['2026-01-01'], amounts: ['2.00'] }), { found: 0, total: 2, missed: ['2026-01-01', '2.00'] });
});
