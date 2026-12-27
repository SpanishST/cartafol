import assert from 'node:assert/strict';
import { test } from 'node:test';
import { noter, type Essai } from '../src/score.ts';

test('note : un échec compte comme tout raté', () => {
  const e = { document: 'd', lecture: null } as unknown as Essai;
  assert.deepEqual(noter(e, { verifie: true, domaine: '', emetteur: '', dates: ['2026-01-01'], montants: ['2.00'] }), { trouves: 0, total: 2, manques: ['2026-01-01', '2.00'] });
});
