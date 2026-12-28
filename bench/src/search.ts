import { DatabaseSync } from 'node:sqlite';
import { addUsage, type Engine, type Usage } from '@cartafol/core/engine.ts';
import { fuse, toBytes, instructQuery, ftsQuery, INDEX_TABLES, type Passage } from '@cartafol/core/search.ts';
import * as sqliteVec from 'sqlite-vec';
import { config, type Search } from './config.ts';

export type Result = Search & { rank: number | null; top: string[] };

export const evaluate = async (engine: Engine, passages: (Passage & { document: string })[], searches: Search[]): Promise<{ results: Result[]; usage: Usage }> => {
  const db = new DatabaseSync(':memory:', { allowExtension: true });
  try {
    sqliteVec.load(db);
    db.exec(`CREATE TABLE passage (id INTEGER PRIMARY KEY, document TEXT NOT NULL); ${INDEX_TABLES(config.models.embeddings.dimensions)}`);
    const index = await engine.embed(passages.map((p) => p.text));
    const questions = await engine.embed(searches.map((r) => instructQuery(r.query)));
    const p1 = db.prepare('INSERT INTO passage (id, document) VALUES (?, ?)');
    const p2 = db.prepare('INSERT INTO words (rowid, text) VALUES (?, ?)');
    const p3 = db.prepare('INSERT INTO meaning (id, v) VALUES (?, ?)');
    passages.forEach((p, i) => { p1.run(i + 1, p.document); p2.run(i + 1, p.text); p3.run(BigInt(i + 1), toBytes(index.vectors[i]!)); });
    const byWords = db.prepare('SELECT p.document FROM words JOIN passage p ON p.id = words.rowid WHERE words MATCH ? ORDER BY bm25(words) LIMIT 50');
    const byMeaning = db.prepare('SELECT p.document FROM (SELECT id, distance FROM meaning WHERE v MATCH ? AND k = 50) s JOIN passage p ON p.id = s.id ORDER BY s.distance');
    const documents = (rows: unknown[]) => (rows as { document: string }[]).map((l) => l.document);
    const results = searches.map((r, i) => {
      const fts = ftsQuery(r.query);
      const ranking = fuse([fts ? documents(byWords.all(fts)) : [], documents(byMeaning.all(toBytes(questions.vectors[i]!)))]);
      const rank = ranking.indexOf(r.document);
      return { ...r, rank: rank < 0 ? null : rank + 1, top: ranking.slice(0, 3) };
    });
    return { results, usage: addUsage(index.usage, questions.usage) };
  } finally { db.close(); }
};
