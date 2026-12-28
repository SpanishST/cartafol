import { flatten, type Classified } from '@cartafol/core/harness.ts';
import { splitText } from '@cartafol/core/search.ts';
import type { Database } from './database.ts';
import { t } from './i18n.ts';

export const now = () => new Date().toISOString();

export const schedule = (b: Database, type: 'extraction' | 'classification' | 'indexing', target: string | number) =>
  b.run(`INSERT INTO task (type, target) VALUES (?, ?) ON CONFLICT (type, target) DO UPDATE SET status = 'todo', attempts = 0, waits = 0, next_at = 0, error = NULL`, type, String(target));

export const pagesOf = (b: Database, id: number) => b.all<{ content: string }>('SELECT content FROM page WHERE document_id = ? ORDER BY position', id).map((p) => p.content);

const removeFromIndex = (b: Database, id: number) => {
  b.run('DELETE FROM words WHERE rowid IN (SELECT id FROM passage WHERE document_id = ?)', id);
  b.run('DELETE FROM meaning WHERE id IN (SELECT id FROM passage WHERE document_id = ?)', id);
  b.run('DELETE FROM passage WHERE document_id = ?', id);
};

/** Rebuilds the passages. Search by words works right away, search by meaning after the indexing task. */
export const reindex = (b: Database, id: number) => {
  const d = b.one<{ title: string; description: string }>('SELECT title, description FROM document WHERE id = ?', id)!;
  removeFromIndex(b, id);
  for (const p of splitText(d.title, d.description, pagesOf(b, id))) {
    const { lastInsertRowid } = b.run('INSERT INTO passage (document_id, page, text) VALUES (?, ?, ?)', id, p.page, p.text);
    b.run('INSERT INTO words (rowid, text) VALUES (?, ?)', lastInsertRowid, p.text);
  }
  schedule(b, 'indexing', id);
};

/** "EDF S.A." and "edf" are the same sender. */
export const senderKey = (name: string) =>
  flatten(name).normalize('NFD').replace(/\p{M}/gu, '').replace(/\./g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(sa|sas|sarl|sasu|eurl|sci)\b/g, '').replace(/\s+/g, ' ').trim();

/** Creates the sender if it is new. Null if the name is empty. */
export const findOrCreateSender = (b: Database, name: string): number | null => {
  const key = senderKey(name);
  if (!key) return null;
  b.run('INSERT OR IGNORE INTO sender (name, key) VALUES (?, ?)', name.trim(), key);
  return b.one<{ id: number }>('SELECT id FROM sender WHERE key = ?', key)!.id;
};

/** Known senders whose name appears in the text, to avoid variants. */
export const likelySenders = (b: Database, pages: string[]) => {
  const text = ` ${senderKey(pages.join(' '))} `;
  return b.all<{ name: string; key: string }>('SELECT name, key FROM sender').filter((e) => text.includes(` ${e.key} `)).slice(0, 30).map((e) => e.name);
};

export const categoryByName = (b: Database, name: string) => b.one<{ id: number; built_in: number }>('SELECT id, built_in FROM category WHERE name = ?', name);

/** The chosen space, otherwise the default one. A space deleted in the meantime must not lose an upload. */
export const spaceOrDefault = (b: Database, id: number | null | undefined) => b.one<{ id: number }>('SELECT id FROM space WHERE id = ? OR built_in = 1 ORDER BY built_in LIMIT 1', id ?? null)!.id;
export const spaces = (b: Database) => b.all<{ id: number; name: string; built_in: number }>('SELECT id, name, built_in FROM space ORDER BY built_in DESC, id');
/** With their number of documents. */
export const listSpaces = (b: Database) => { const n = new Map(b.all<{ id: number; n: number }>("SELECT space_id id, count(*) n FROM document WHERE status <> 'reading' GROUP BY space_id").map((x) => [x.id, x.n])); return spaces(b).map((e) => ({ ...e, documents: n.get(e.id) ?? 0 })); };
/** The number of documents only counts these spaces, as JSON; null for all of them. */
export const listCategories = (b: Database, within: string | null = null) => b.all<{ id: number; name: string; description: string; built_in: number; documents: number }>("SELECT o.id, o.name, o.description, o.built_in, (SELECT count(*) FROM document WHERE category_id = o.id AND status <> 'reading' AND (?1 IS NULL OR space_id IN (SELECT value FROM json_each(?1)))) documents FROM category o ORDER BY o.position, o.id", within);

/** The category for what fits nowhere else. Its name depends on the language, its protection does not. */
const defaultCategory = (b: Database) => b.one<{ id: number }>('SELECT id FROM category WHERE built_in = 1')!.id;

export const saveClassification = (b: Database, id: number, c: Classified) => {
  const category = categoryByName(b, c.category)?.id ?? defaultCategory(b);
  b.run(`UPDATE document SET title = ?, description = ?, type = ?, sender_id = ?, date = ?, possible_dates = ?, status = ?, reasons = ?, category_id = CASE WHEN category_manual THEN category_id ELSE ? END WHERE id = ?`,
    c.title.trim() || t('Untitled document'), c.description, c.type, findOrCreateSender(b, c.sender), c.date, JSON.stringify(c.possible_dates), c.reasons.length ? 'to_review' : 'filed', JSON.stringify(c.reasons), category, id);
  b.run('DELETE FROM field WHERE document_id = ?', id);
  for (const x of c.fields) b.run('INSERT INTO field (document_id, key, kind, value, page, quote, problem) VALUES (?, ?, ?, ?, ?, ?, ?)', id, x.key, x.kind, x.value, x.page, x.quote, x.problem);
  reindex(b, id);
};

export const CLASSIFICATION_FAILED = 'classification failed';
/** The model could not classify: the document stays readable and can be found by its words. */
export const classificationFailed = (b: Database, id: number, reason: string) => {
  b.run(`UPDATE document SET title = ?, status = 'to_review', reasons = ?, category_id = coalesce(category_id, ?) WHERE id = ?`, t('Untitled document'), JSON.stringify([`${CLASSIFICATION_FAILED}: ${reason}`]), defaultCategory(b), id);
  reindex(b, id);
};

/** Creates the documents from the pages that were read and have none yet. `spaces`: the space of the pages that already had one. */
export const assemble = (b: Database, upload: string, spaces = new Map<number, number>()) => {
  const e = b.one<{ splits: string | null; space_id: number }>('SELECT splits, space_id FROM upload WHERE id = ?', upload);
  if (!e) return;
  const splits = e.splits === null ? null : new Set(JSON.parse(e.splits) as number[]);
  let document = 0, position = 0;
  for (const p of b.all<{ id: number; number: number; starts_document: number }>('SELECT id, number, starts_document FROM page WHERE upload_id = ? AND document_id IS NULL ORDER BY number', upload)) {
    if (!document || (splits ? splits.has(p.number) : p.starts_document)) {
      document = Number(b.run('INSERT INTO document (upload_id, created_at, space_id) VALUES (?, ?, ?)', upload, now(), spaces.get(p.id) ?? e.space_id).lastInsertRowid);
      position = 0;
      schedule(b, 'classification', document);
    }
    b.run('UPDATE page SET document_id = ?, position = ? WHERE id = ?', document, ++position, p.id);
  }
};

const forget = (b: Database, id: number) => {
  removeFromIndex(b, id);
  b.run("DELETE FROM task WHERE type IN ('classification', 'indexing') AND target = ?", String(id));
  b.run('DELETE FROM document WHERE id = ?', id);
};

/** Makes the documents of an upload again without reading the pages again. `splits`: positions of the pages that start a document. */
export const resplit = (b: Database, upload: string, splits: number[]) => {
  const numbers = b.all<{ number: number }>('SELECT number FROM page WHERE upload_id = ? ORDER BY number', upload).map((p) => p.number);
  const old = b.all<{ id: number }>('SELECT id FROM document WHERE upload_id = ?', upload);
  // A document that was moved stays in its new space.
  const spaces = new Map(b.all<{ id: number; space_id: number }>('SELECT p.id, d.space_id FROM page p JOIN document d ON d.id = p.document_id WHERE p.upload_id = ?', upload).map((p) => [p.id, p.space_id]));
  b.run('UPDATE page SET document_id = NULL, position = NULL WHERE upload_id = ?', upload);
  for (const d of old) forget(b, d.id);
  b.run('UPDATE upload SET splits = ? WHERE id = ?', JSON.stringify(splits.map((c) => numbers[c - 1])), upload);
  assemble(b, upload, spaces);
};

/** Deletes the document and returns the paths of the files that are no longer needed. */
export const deleteDocument = (b: Database, id: number): string[] => {
  const pages = b.all<{ image: string; photo: string | null; file_id: number; upload_id: string }>('SELECT image, photo, file_id, upload_id FROM page WHERE document_id = ?', id);
  const paths = pages.flatMap((p) => [p.image, ...(p.photo ? [p.photo] : [])]);
  forget(b, id);
  for (const f of new Set(pages.map((p) => p.file_id))) {
    // A single PDF can hold several documents.
    if (b.one('SELECT 1 FROM page WHERE file_id = ?', f)) continue;
    paths.push(b.one<{ path: string }>('SELECT path FROM file WHERE id = ?', f)!.path);
    b.run('DELETE FROM file WHERE id = ?', f);
  }
  for (const e of new Set(pages.map((p) => p.upload_id))) if (!b.one('SELECT 1 FROM file WHERE upload_id = ?', e)) b.run('DELETE FROM upload WHERE id = ?', e);
  return paths;
};

/** For a failed upload, which therefore has no document. */
export const deleteUpload = (b: Database, id: string): string[] => {
  const paths = b.all<{ c: string }>('SELECT path c FROM file WHERE upload_id = ?1 UNION ALL SELECT image FROM page WHERE upload_id = ?1 UNION ALL SELECT photo FROM page WHERE upload_id = ?1 AND photo IS NOT NULL', id).map((l) => l.c);
  b.run('DELETE FROM upload WHERE id = ?', id);
  return paths;
};
