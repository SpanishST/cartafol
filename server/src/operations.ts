import { createHash } from 'node:crypto';
import { IMPOSSIBLE_DATE, UNCLEAR_DATE, isValidDate, UNKNOWN_SENDER, isValidAmount } from '@cartafol/core/harness.ts';
import { recognize } from '@cartafol/core/images.ts';
import { pdfFromImages } from '@cartafol/core/pdf.ts';
import { msg } from '@cartafol/core/messages.ts';
import { TranslatableError, type Message, type Params } from '@cartafol/core/shared/i18n.ts';
import type { Database } from './database.ts';
import { categoryByName, spaceOrDefault, now, schedule, resplit as resplitInDatabase, reindex, deleteDocument, deleteUpload, findOrCreateSender } from './documents.ts';
import { toText, type Key } from './i18n.ts';
import { readableValue } from './questions.ts';
import type { FileStore } from './storage.ts';
import type { Queue } from './tasks.ts';
import { reasonOf, type Log } from './log.ts';

/** Impossible request, with a message to show. The code is an HTTP code. */
export class Refusal extends TranslatableError { statusCode: number; constructor(code: number, key: Key, p: Params = {}) { super({ m: key, p }); this.statusCode = code; } }

export type Row = { id: number; title: string; description: string; type: string; category: string | null; space: string | null; space_id: number; sender: string | null; date: string | null; possible_dates: string; status: 'reading' | 'filed' | 'to_review'; reasons: string; pages: number; added_at: string; upload: string; first_page: number; amount: string | null; amount_quote: string | null };
/** The main amount is guessed from its key, which is in the language of the document. The name of the space is only given when there are several: otherwise there is nothing to show. */
export const DOCUMENT = `SELECT d.id, d.title, d.description, d.type, o.name category, d.space_id, CASE WHEN (SELECT count(*) FROM space) > 1 THEN (SELECT name FROM space WHERE id = d.space_id) END space, e.name sender, d.date, d.possible_dates, d.status, d.reasons, d.created_at added_at, d.upload_id upload,
  (SELECT count(*) FROM page WHERE document_id = d.id) pages, (SELECT id FROM page WHERE document_id = d.id ORDER BY position LIMIT 1) first_page, m.value amount, m.quote amount_quote FROM document d
  LEFT JOIN field m ON m.id = (SELECT id FROM field WHERE document_id = d.id AND kind = 'amount' AND problem IS NULL ORDER BY key LIKE '%total%' OR key LIKE '%to pay%' OR key LIKE '%payer%' OR key LIKE '%net%' OR key LIKE '%due%' DESC, id LIMIT 1) LEFT JOIN category o ON o.id = d.category_id LEFT JOIN sender e ON e.id = d.sender_id`;
/** The amount becomes readable, for example "€84.20". */
export const present = ({ amount_quote, ...l }: Row) => ({ ...l, amount: l.amount === null ? null : readableValue({ kind: 'amount', value: l.amount, quote: amount_quote }), reasons: JSON.parse(l.reasons) as string[], possible_dates: JSON.parse(l.possible_dates) as string[] });
export type StoredField = { id: number; key: string; kind: string; value: string; page: number | null; quote: string | null; problem: string | null };
export type Change = { title?: string | undefined; description?: string | undefined; type?: string | undefined; category?: string | undefined; space?: number | undefined; sender?: string | undefined; date?: string | null | undefined; fields?: { id: number; value: string }[] | undefined; verified?: true | undefined };

const FIELDS: { [field: string]: Message } = { title: msg('Title'), description: msg('Description'), type: msg('Type'), category: msg('Category'), space: msg('Space'), sender: msg('Sender'), date: msg('Document date') };
/** Everything the API and Telegram can do with uploads and documents. */
export const createOperations = (b: Database, store: FileStore, queue: Queue, log: Log) => {
  /** Originals held by uploads being received: the failure of one must not erase another one's file. */
  const held = new Map<string, number>();
  const erase = async (paths: string[]) => { for (const f of paths) await store.remove(f, () => !held.has(f) && !b.one('SELECT 1 FROM file WHERE path = ?', f)); };

  const uploadStatus = (id: string) => {
    const e = b.one<{ id: string; received_at: string; error: string | null }>('SELECT id, received_at, error FROM upload WHERE id = ?', id);
    if (!e) throw new Refusal(404, 'Unknown upload.');
    const documents = b.all<Row>(`${DOCUMENT} WHERE d.upload_id = ? ORDER BY d.id`, id).map(present);
    const pages = b.one<{ n: number; read_count: number }>('SELECT count(*) n, count(content) read_count FROM page WHERE upload_id = ?', id)!;
    const waiting_reason = b.one<{ error: string }>(`SELECT error FROM task WHERE error IS NOT NULL AND ((type = 'extraction' AND target = ?1) OR (type = 'classification' AND target IN (SELECT id FROM document WHERE upload_id = ?1)))`, id)?.error ?? null;
    const status = e.error ? 'failed' : documents.length && documents.every((d) => d.status !== 'reading') ? 'done' : 'reading';
    return { ...e, error: e.error && toText(e.error), status: status as 'failed' | 'done' | 'reading', waiting_reason: waiting_reason && toText(waiting_reason), pages: pages.n, pages_read: pages.read_count, documents };
  };

  const document = (id: number) => {
    const l = b.one<Row>(`${DOCUMENT} WHERE d.id = ?`, id);
    if (!l) throw new Refusal(404, 'Unknown document.');
    return { ...present(l),
      fields: b.all<StoredField>('SELECT id, key, kind, value, page, quote, problem FROM field WHERE document_id = ? ORDER BY id', id),
      content: b.all<{ id: number; page: number; content: string; file: number; cropped: number }>('SELECT p.id, p.position page, p.content, p.file_id file, p.photo IS NOT NULL cropped FROM page p WHERE document_id = ? ORDER BY position', id).map((p) => ({ ...p, cropped: !!p.cropped })) };
  };
  const ready = (id: number) => { const d = document(id); if (d.status === 'reading') throw new Refusal(409, 'This document is still being read, try again in a moment.'); return d; };
  const categoryId = (name: string | undefined) => { if (name === undefined) return null; const d = categoryByName(b, name); if (!d) throw new Refusal(404, 'Unknown category: {name}.', { name }); return d.id; };

  /** Category ids as JSON for an SQL filter, or null for all of them. */
  const categoryFilter = (names: string[] | undefined) => (names?.length ? JSON.stringify(names.map(categoryId)) : null);
  /** Space ids as JSON for an SQL filter, or null for all of them. */
  const spaceFilter = (ids: number[] | undefined) => { if (!ids?.length) return null; for (const id of ids) spaceExists(id); return JSON.stringify(ids); };
  const spaceExists = (id: number) => { if (!b.one('SELECT 1 FROM space WHERE id = ?', id)) throw new Refusal(404, 'This space no longer exists.'); };

  /** Receives files one by one, then creates the upload. Always finish with `cleanUp`. */
  const receive = () => {
    const received: { name: string; sha256: string; path: string }[] = [];
    const duplicates: { name: string; upload: string | null }[] = [];
    return {
      async add(name: string, content: Buffer) {
        const format = recognize(content);
        if (!format) { const e = new Refusal(415, '{name}: unsupported format. Use JPEG, PNG, WebP or PDF.', { name }); log.warning('documents', 'File refused. {reason}', { params: reasonOf(e) }); throw e; }
        const sha256 = createHash('sha256').update(content).digest('hex');
        const already = b.one<{ upload_id: string }>('SELECT upload_id FROM file WHERE sha256 = ?', sha256);
        if (already || received.some((r) => r.sha256 === sha256)) { duplicates.push({ name, upload: already?.upload_id ?? null }); return; }
        const path = `originals/${sha256.slice(0, 2)}/${sha256}.${format}`;
        received.push({ name, sha256, path });
        held.set(path, (held.get(path) ?? 0) + 1);
        await store.write(path, content);
      },
      /** `splits`: null to let the AI split, otherwise the pages that start a document. Without a space, or if it no longer exists: the default one. */
      finish(id: string, splits: number[] | null, space?: number | null): { upload: string | null; created: boolean; duplicates: typeof duplicates } {
        // Same upload received twice after an outage: give the same answer as the first time.
        if (b.one('SELECT 1 FROM upload WHERE id = ?', id)) return { upload: id, created: false, duplicates: [] };
        // The same file may have arrived through another upload since `add`.
        const fresh = received.filter((r) => { const already = b.one<{ upload_id: string }>('SELECT upload_id FROM file WHERE sha256 = ?', r.sha256); if (already) duplicates.push({ name: r.name, upload: already.upload_id }); return !already; });
        if (duplicates.length) log.info('documents', '{n} file already known, skipped.|{n} files already known, skipped.', { params: { n: duplicates.length }, details: { files: duplicates.map((d) => d.name) } });
        if (!fresh.length) {
          if (!duplicates.length) throw new Refusal(400, 'No file received.');
          return { upload: null, created: false, duplicates };
        }
        b.transaction(() => {
          b.run('INSERT INTO upload (id, received_at, splits, space_id) VALUES (?, ?, ?, ?)', id, now(), splits && JSON.stringify(splits), spaceOrDefault(b, space));
          fresh.forEach((r, i) => b.run('INSERT INTO file (upload_id, position, sha256, name, path) VALUES (?, ?, ?, ?, ?)', id, i + 1, r.sha256, r.name, r.path));
          schedule(b, 'extraction', id);
        });
        log.info('documents', '{n} file received|{n} files received', { upload: id, params: { n: fresh.length }, details: { files: fresh.map((r) => r.name) } });
        queue.wake();
        return { upload: id, created: true, duplicates };
      },
      /** Upload refused or already known: leave no orphan file. */
      async cleanUp() {
        for (const { path } of received) { const n = held.get(path)! - 1; if (n) held.set(path, n); else held.delete(path); }
        await erase(received.map((r) => r.path));
      },
    };
  };

  /** Applies a change and returns the ids of the recorded corrections, so that it can be undone. */
  const correct = (id: number, p: Change): number[] => {
    const before = ready(id), category = categoryId(p.category), recorded: number[] = [];
    if (p.space !== undefined) spaceExists(p.space);
    b.transaction(() => {
      let reasons = p.verified ? [] : before.reasons;
      const without = (...r: string[]) => { reasons = reasons.filter((x) => !r.includes(x)); };
      const record = (field: string, a: string | null, n: string | null, c: StoredField | null = null) => { if (a !== n) recorded.push(Number(b.run('INSERT INTO correction (document_id, sender_id, field, before, after, made_at, field_id, problem, reasons) SELECT id, sender_id, ?, ?, ?, ?, ?, ?, ? FROM document WHERE id = ?', field, a, n, now(), c?.id ?? null, c?.problem ?? null, JSON.stringify(before.reasons), id).lastInsertRowid)); };
      for (const k of ['title', 'description', 'type'] as const) { const v = p[k]; if (v !== undefined) { record(k, before[k], v); b.run(`UPDATE document SET ${k} = ? WHERE id = ?`, v, id); } }
      if (category !== null) { record('category', before.category, b.one<{ name: string }>('SELECT name FROM category WHERE id = ?', category)!.name); b.run('UPDATE document SET category_id = ?, category_manual = 1 WHERE id = ?', category, id); }
      if (p.space !== undefined) { record('space', String(before.space_id), String(p.space)); b.run('UPDATE document SET space_id = ? WHERE id = ?', p.space, id); }
      if (p.date !== undefined) { record('date', before.date, p.date); b.run('UPDATE document SET date = ? WHERE id = ?', p.date, id); without(IMPOSSIBLE_DATE, UNCLEAR_DATE); }
      if (p.sender !== undefined) { record('sender', before.sender, p.sender.trim() || null); b.run('UPDATE document SET sender_id = ? WHERE id = ?', findOrCreateSender(b, p.sender), id); without(UNKNOWN_SENDER); }
      for (const { id: n, value } of p.fields ?? []) {
        const ch = before.fields.find((c) => c.id === n);
        if (!ch) throw new Refusal(404, 'Unknown field {id} in this document.', { id: String(n) });
        if (value !== ch.value && ch.kind === 'date' && !isValidDate(value)) throw new Refusal(400, '{field}: write a date as YYYY-MM-DD.', { field: ch.key });
        if (value !== ch.value && ch.kind === 'amount' && !isValidAmount(value)) throw new Refusal(400, '{field}: write an amount like 84.20.', { field: ch.key });
        record(ch.key, ch.value, value, ch);
        b.run('UPDATE field SET value = ?, problem = NULL WHERE id = ?', value, n);
        const i = reasons.indexOf(`${ch.key}: ${ch.problem}`);
        if (i >= 0) reasons = reasons.toSpliced(i, 1);
      }
      b.run('UPDATE document SET reasons = ?, status = ? WHERE id = ?', JSON.stringify(reasons), reasons.length ? 'to_review' : 'filed', id);
      if (p.title !== undefined || p.description !== undefined) reindex(b, id);
    });
    if (recorded.length) log.info('documents', 'Document corrected', { document: id, details: { changes: b.all<{ field: string; field_id: number | null }>('SELECT field, field_id FROM correction WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id', JSON.stringify(recorded)).map((c) => (c.field_id === null ? FIELDS[c.field] : undefined) ?? { m: c.field }) } });
    else if (p.verified) log.info('documents', 'Document reviewed', { document: id });
    queue.wake();
    return recorded;
  };

  /** Undoes the last correction of a document, and forgets it: it will not serve as an example. */
  const undo = (correction: number): number => {
    const c = b.one<{ document_id: number | null; field: string; field_id: number | null; before: string | null; problem: string | null; reasons: string | null }>('SELECT * FROM correction WHERE id = ?', correction);
    if (!c?.document_id) throw new Refusal(409, 'This correction has already been undone.');
    const id = c.document_id;
    ready(id);
    if (b.one('SELECT 1 FROM correction WHERE document_id = ? AND id > ?', id, correction)) throw new Refusal(409, 'Another correction was made since, this one can no longer be undone.');
    b.transaction(() => {
      if (c.field_id !== null) b.run('UPDATE field SET value = ?, problem = ? WHERE id = ?', c.before, c.problem, c.field_id);
      else if (c.field === 'category') b.run('UPDATE document SET category_id = coalesce((SELECT id FROM category WHERE name = ?), category_id) WHERE id = ?', c.before, id);
      else if (c.field === 'space') b.run('UPDATE document SET space_id = coalesce((SELECT id FROM space WHERE id = ?), space_id) WHERE id = ?', Number(c.before), id);
      else if (c.field === 'sender') b.run('UPDATE document SET sender_id = ? WHERE id = ?', findOrCreateSender(b, c.before ?? ''), id);
      else if (['title', 'description', 'type', 'date'].includes(c.field)) b.run(`UPDATE document SET ${c.field} = ? WHERE id = ?`, c.before, id);
      const reasons = c.reasons ?? '[]';
      b.run('UPDATE document SET reasons = ?, status = ? WHERE id = ?', reasons, reasons === '[]' ? 'filed' : 'to_review', id);
      b.run('DELETE FROM correction WHERE id = ?', correction);
      if (c.field === 'title' || c.field === 'description') reindex(b, id);
    });
    log.info('documents', 'Correction undone', { document: id });
    queue.wake();
    return id;
  };

  return {
    uploadStatus, document, categoryId, categoryFilter, spaceFilter, receive, correct, undo,
    /** From the most recent to the oldest. Without a requested status: everything that has been read. `from` and `to` apply to the date of the document, or to the date it was added if it has none. */
    list(f: { categories: string | null; spaces: string | null; status: Row['status'] | null; from?: string | null; to?: string | null; limit: number; offset: number }) {
      const day = 'coalesce(d.date, substr(d.created_at, 1, 10))';
      const filter = `(?1 IS NULL OR d.category_id IN (SELECT value FROM json_each(?1))) AND CASE WHEN ?2 IS NULL THEN d.status <> 'reading' ELSE d.status = ?2 END AND (?3 IS NULL OR d.space_id IN (SELECT value FROM json_each(?3))) AND (?4 IS NULL OR ${day} >= ?4) AND (?5 IS NULL OR ${day} <= ?5)`;
      const p = [f.categories, f.status, f.spaces, f.from ?? null, f.to ?? null];
      return { total: b.one<{ n: number }>(`SELECT count(*) n FROM document d WHERE ${filter}`, ...p)!.n, documents: b.all<Row>(`${DOCUMENT} WHERE ${filter} ORDER BY ${day} DESC, d.id DESC LIMIT ?6 OFFSET ?7`, ...p, f.limit, f.offset).map(present) };
    },
    /** Uploads to follow: being read, or failed. The most recent first. */
    activeUploads() {
      return b.all<{ id: string }>(`SELECT id FROM upload e WHERE error IS NOT NULL OR NOT EXISTS (SELECT 1 FROM document WHERE upload_id = e.id) OR EXISTS (SELECT 1 FROM document WHERE upload_id = e.id AND status = 'reading') ORDER BY received_at DESC LIMIT 50`)
        .map(({ id }) => ({ ...uploadStatus(id), names: b.all<{ name: string }>('SELECT name FROM file WHERE upload_id = ? ORDER BY position', id).map((f) => f.name) }));
    },
    uploadPages(id: string) {
      uploadStatus(id);
      return b.all<{ id: number; document: number | null }>('SELECT id, document_id document FROM page WHERE upload_id = ? ORDER BY number', id);
    },
    async remove(id: number) { const { title } = document(id); await erase(b.transaction(() => deleteDocument(b, id))); log.info('documents', 'Document deleted', { document: id, details: { document: title } }); },
    retryUpload(id: string) {
      if (uploadStatus(id).status !== 'failed') throw new Refusal(409, 'This upload has not failed.');
      b.transaction(() => { b.run('UPDATE upload SET error = NULL WHERE id = ?', id); schedule(b, 'extraction', id); });
      log.info('documents', 'Reading started again', { upload: id });
      queue.wake();
    },
    async deleteUpload(id: string) {
      if (uploadStatus(id).status !== 'failed') throw new Refusal(409, 'Only a failed upload is deleted this way. Otherwise, delete its documents.');
      const files = b.all<{ name: string }>('SELECT name FROM file WHERE upload_id = ? ORDER BY position', id).map((f) => f.name);
      await erase(b.transaction(() => deleteUpload(b, id)));
      log.info('documents', 'Failed upload deleted', { upload: id, details: { files } });
    },
    reclassify(id: number) {
      ready(id);
      b.transaction(() => { b.run("UPDATE document SET status = 'reading' WHERE id = ?", id); schedule(b, 'classification', id); });
      log.info('documents', 'Filing started again', { document: id });
      queue.wake();
    },
    /** `splits`: positions, starting from 1, of the pages that start a document. */
    resplit(id: string, splits: number[]) {
      const e = uploadStatus(id);
      if (e.status !== 'done') throw new Refusal(409, 'This upload is still being read, try again in a moment.');
      if (splits.some((c) => c > e.pages)) throw new Refusal(400, 'This upload only has {n} page.|This upload only has {n} pages.', { n: e.pages });
      b.transaction(() => resplitInDatabase(b, id, splits));
      log.info('documents', 'Pages split differently', { upload: id });
      queue.wake();
    },
    /** Puts the whole photo back in place of its crop. */
    async undoCrop(page: number) {
      const p = b.one<{ image: string; photo: string | null; document_id: number }>('SELECT image, photo, document_id FROM page WHERE id = ?', page);
      if (!p?.photo) throw new Refusal(404, 'This page is not cropped.');
      b.run('UPDATE page SET image = photo, photo = NULL WHERE id = ?', page);
      await erase([p.image]);
      log.info('documents', 'Whole photo put back in place of its crop', { document: p.document_id });
      return p.document_id;
    },
    /** The original PDF if it matches the document exactly, otherwise a PDF made from its pages. */
    async pdf(id: number): Promise<{ name: string; content: Buffer }> {
      const d = document(id);
      const name = `${d.title.replace(/[\\/:;*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Document'}.pdf`;
      const pages = b.all<{ image: string; path: string; total: number | null }>('SELECT p.image, f.path, f.pages total FROM page p JOIN file f ON f.id = p.file_id WHERE p.document_id = ? ORDER BY p.position', id);
      const single = new Set(pages.map((p) => p.path)).size === 1 ? pages[0]! : null;
      if (single?.path.endsWith('.pdf') && single.total === pages.length) return { name, content: await store.read(single.path) };
      return { name, content: await pdfFromImages(await Promise.all(pages.map((p) => store.read(p.image)))) };
    },
  };
};
export type Operations = ReturnType<typeof createOperations>;
