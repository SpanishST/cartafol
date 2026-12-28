import { setTimeout as wait } from 'node:timers/promises';
import type { Engine } from '@cartafol/core/engine.ts';
import { fuse, toBytes, ftsQuery } from '@cartafol/core/search.ts';
import { msg } from '@cartafol/core/messages.ts';
import type { Message } from '@cartafol/core/shared/i18n.ts';
import type { Database } from './database.ts';
import { LOCAL_MODELS } from './local-models.ts';
import { reasonOf, type Log } from './log.ts';
import { cut } from './questions.ts';

/** The local model that filled the index, if it is one. */
const localModel = (b: Database) => { const s = b.signature(), { id } = s ? JSON.parse(s) as { id: string } : { id: '' }; return LOCAL_MODELS.find((m) => m.id === id); };

export type Found = { document: number; page: number; excerpt: string };

/** Documents with a passage that resembles the text, from the closest to the least close. */
export const searchByMeaning = async (b: Database, engine: Engine, text: string, limit: number): Promise<number[]> => {
  const { vectors: [v] } = await engine.embed([text], 'query');
  const l = v ? b.all<{ d: number }>("SELECT p.document_id d FROM (SELECT id, distance FROM meaning WHERE v MATCH ? AND k = 100) s JOIN passage p ON p.id = s.id JOIN document o ON o.id = p.document_id WHERE o.status <> 'reading' ORDER BY s.distance", toBytes(v)) : [];
  return [...new Set(l.map((x) => x.d))].slice(0, limit);
};

/** Beyond this, two documents usually have nothing in common. To be adjusted with use. Each model has its own scale. */
const similarDistance = (b: Database) => localModel(b)?.similarDistance ?? 0.45;
/** Documents of the same space whose title and description resemble those of `id`. */
export const similar = (b: Database, id: number, limit = 3): number[] => {
  // The first passage of a document holds its title and description.
  const v = b.one<{ v: Uint8Array }>('SELECT v FROM meaning WHERE id = (SELECT min(id) FROM passage WHERE document_id = ?)', id)?.v;
  if (!v) return []; // not indexed yet
  return b.all<{ d: number }>('SELECT p.document_id d FROM (SELECT id, distance FROM meaning WHERE v MATCH ?1 AND k = ?2 AND id IN (SELECT min(p.id) FROM passage p JOIN document d ON d.id = p.document_id WHERE d.id <> ?3 AND d.space_id = (SELECT space_id FROM document WHERE id = ?3) GROUP BY d.id)) s JOIN passage p ON p.id = s.id WHERE s.distance < ?4 ORDER BY s.distance', v, limit, id, similarDistance(b)).map((x) => x.d);
};

/** Exact words and meaning, fused. If the engine does not answer quickly, search by words is enough. The local model needs a few seconds when it was asleep. `categories` and `spaces`: ids as JSON, null for all of them. */
export const search = async (b: Database, engine: Engine, log: Log, q: string, { categories = null as string | null, spaces = null as string | null, limit = 10, delayMs = localModel(b) ? 8000 : 4000 } = {}): Promise<{ by_meaning: boolean; results: Found[] }> => {
  const filter = "SELECT p.id FROM passage p JOIN document d ON d.id = p.document_id WHERE d.status <> 'reading' AND (?1 IS NULL OR d.category_id IN (SELECT value FROM json_each(?1))) AND (?3 IS NULL OR d.space_id IN (SELECT value FROM json_each(?3)))";
  const fts = ftsQuery(q);
  const byWords = fts ? b.all<{ id: number }>(`SELECT rowid id FROM words WHERE words MATCH ?2 AND rowid IN (${filter}) ORDER BY bm25(words) LIMIT 50`, categories, fts, spaces).map((l) => l.id) : [];

  // The words searched for stay out of the log.
  let answered = false;
  const without = (reason: Message) => { log.warning('search', 'Search by meaning did not answer, only the exact words were searched. {reason}', { params: { reason } }); return null; };
  const vector = await Promise.race([
    engine.embed([q], 'query').then((r) => { answered = true; return r.vectors[0] ?? null; }, (e: unknown) => { if (answered) return null; answered = true; return without(reasonOf(e).reason); }),
    wait(delayMs, null, { ref: false }).then(() => { if (answered) return null; answered = true; return without(msg('No answer after {n} second.|No answer after {n} seconds.', { n: delayMs / 1000 })); }),
  ]);
  const byMeaning = vector ? b.all<{ id: number }>(`SELECT id FROM meaning WHERE v MATCH ?2 AND k = 50 AND id IN (${filter}) ORDER BY distance`, categories, toBytes(vector), spaces).map((l) => l.id) : [];

  // A single result per document, with its best passage.
  const results = new Map<number, Found>();
  for (const id of fuse([byWords, byMeaning])) {
    if (results.size >= limit) break;
    const p = b.one<Found>('SELECT document_id document, page, text excerpt FROM passage WHERE id = ?', id);
    if (p && !results.has(p.document)) results.set(p.document, p);
  }
  return { by_meaning: vector !== null, results: [...results.values()] };
};

/** The line of the passage that best resembles the search. */
export const excerpt = (passage: string, q: string): string => {
  const simple = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const words = (simple(q).match(/[\p{L}\p{N}]+/gu) ?? []).filter((m) => m.length > 2 || /\d/.test(m));
  const lines = passage.split('\n').map((l) => l.replace(/[*_#|`]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));
  const score = (l: string) => words.filter((m) => simple(l).includes(m)).length;
  const line = lines.reduce((a, l) => (score(l) > score(a) ? l : a), lines[0] ?? '');
  const start = Math.max(0, Math.min(...words.map((m) => simple(line).indexOf(m)).filter((i) => i >= 0), Infinity) - 40);
  return cut(Number.isFinite(start) && start > 0 ? `…${line.slice(start)}` : line, 140);
};
