import { classify, extract, PAGES_PER_CALL, type Category } from '@cartafol/core/harness.ts';
import { cropSheet, type Point } from '@cartafol/core/crop.ts';
import { UnsupportedFormat, prepare } from '@cartafol/core/images.ts';
import { EngineUnavailable, type Engine } from '@cartafol/core/engine.ts';
import { toBytes } from '@cartafol/core/search.ts';
import { serializeMessage, language, errorMessage, type Message } from '@cartafol/core/shared/i18n.ts';
import type { Database } from './database.ts';
import { assemble, classificationFailed, likelySenders, saveClassification, pagesOf } from './documents.ts';
import { inLanguage, type Key, type Language } from './i18n.ts';
import type { FileStore } from './storage.ts';

type Task = { id: number; type: 'extraction' | 'classification' | 'indexing'; target: string; attempts: number; waits: number };
export type Logger = { info(o: object, m: Key): void; warn(o: object, m: Key): void };
const MAX_ATTEMPTS = 3;

/** `recordsLanguage`: the language in which the AI writes titles and descriptions. */
export const createQueue = (b: Database, store: FileStore, engine: Engine, logger: Logger, { workers = 2, delayMs = 15_000, recordsLanguage = (): Language => 'en' } = {}) => {
  /** Stores the cut-out sheet next to the photo. At the slightest problem, the photo is left as it is. */
  const crop = async (p: { image: string; path: string }, corners: Point[] = []) => {
    if (p.path.endsWith('.pdf') || !corners.length) return null;
    try {
      const sheet = await cropSheet(await store.read(p.path), corners), image = p.image.replace(/\.jpg$/, '-cropped.jpg');
      if (sheet) await store.write(image, sheet);
      return sheet && image;
    } catch (e) { logger.warn({ reason: String(e) }, 'photo not cropped'); return null; }
  };
  const extraction = async (upload: string) => {
    for (const f of b.all<{ id: number; path: string; sha256: string }>('SELECT id, path, sha256 FROM file WHERE upload_id = ? AND prepared = 0 ORDER BY position', upload)) {
      const images = await prepare(await store.read(f.path));
      const paths = images.map((_, i) => `pages/${f.sha256.slice(0, 2)}/${f.sha256}-${i + 1}.jpg`);
      for (const [i, c] of paths.entries()) await store.write(c, images[i]!);
      b.transaction(() => {
        const last = b.one<{ n: number }>('SELECT coalesce(max(number), 0) n FROM page WHERE upload_id = ?', upload)!.n;
        paths.forEach((c, i) => b.run('INSERT INTO page (upload_id, file_id, number, image) VALUES (?, ?, ?, ?)', upload, f.id, last + i + 1, c));
        b.run('UPDATE file SET prepared = 1, pages = ? WHERE id = ?', paths.length, f.id);
      });
    }
    // Each batch is saved as soon as it is read: a restart does not pay for it again.
    for (;;) {
      const batch = b.all<{ id: number; number: number; image: string; path: string }>('SELECT p.id, p.number, p.image, f.path FROM page p JOIN file f ON f.id = p.file_id WHERE p.upload_id = ? AND p.content IS NULL ORDER BY p.number LIMIT ?', upload, PAGES_PER_CALL);
      if (!batch.length) break;
      const previous = b.one<{ content: string }>('SELECT content FROM page WHERE upload_id = ? AND number = ?', upload, batch[0]!.number - 1)?.content ?? null;
      const { pages } = await extract(engine, await Promise.all(batch.map((p) => store.read(p.image))), previous, language());
      const sheets: (string | null)[] = [];
      for (const [i, p] of batch.entries()) sheets.push(await crop(p, pages[i]!.corners));
      b.transaction(() => batch.forEach((p, i) => b.run('UPDATE page SET content = ?1, starts_document = ?2, photo = CASE WHEN ?3 IS NULL THEN photo ELSE image END, image = coalesce(?3, image) WHERE id = ?4', pages[i]!.content, Number(pages[i]!.starts_document), sheets[i]!, p.id)));
    }
    return () => assemble(b, upload);
  };

  const classification = async (id: number) => {
    const pages = pagesOf(b, id);
    if (!pages.length) return () => {}; // document deleted in the meantime
    const categories = b.all<Category>('SELECT name, description FROM category ORDER BY position, id');
    const { value } = await classify(engine, pages, categories, likelySenders(b, pages), language());
    return () => { if (b.one('SELECT 1 FROM document WHERE id = ?', id)) saveClassification(b, id, value); };
  };

  const indexing = async (id: number) => {
    const passages = b.all<{ id: number; text: string }>('SELECT id, text FROM passage WHERE document_id = ? AND indexed = 0 ORDER BY id', id);
    if (!passages.length) return () => {};
    const signature = b.signature();
    const { vectors } = await engine.embed(passages.map((p) => p.text));
    return () => passages.forEach((p, i) => {
      if (b.signature() !== signature) return; // the search model has changed in the meantime
      // The passage may have been rebuilt during the computation.
      if (b.run('UPDATE passage SET indexed = 1 WHERE id = ? AND indexed = 0', p.id).changes) b.run('INSERT INTO meaning (id, v) VALUES (?, ?)', BigInt(p.id), toBytes(vectors[i]!));
    });
  };

  const giveUp = (t: Task, reason: string, message: Message) => {
    if (t.type === 'extraction') b.run('UPDATE upload SET error = ? WHERE id = ?', serializeMessage(message), t.target);
    if (t.type === 'classification' && b.one('SELECT 1 FROM document WHERE id = ?', Number(t.target))) classificationFailed(b, Number(t.target), reason);
    b.run("DELETE FROM task WHERE id = ? AND status = 'running'", t.id);
  };

  const runTask = async (t: Task) => {
    try {
      const finish = await (t.type === 'extraction' ? extraction(t.target) : t.type === 'classification' ? classification(Number(t.target)) : indexing(Number(t.target)));
      if (stopped) return;
      // The result and the end of the task are saved together. If the task was scheduled again in the meantime, it stays.
      b.transaction(() => { finish(); b.run("DELETE FROM task WHERE id = ? AND status = 'running'", t.id); });
      logger.info({ task: t.type, target: t.target }, 'task done');
    } catch (e) {
      if (stopped) return;
      const reason = e instanceof Error ? e.message : String(e), message = errorMessage(e);
      logger.warn({ task: t.type, target: t.target, reason: serializeMessage(message) }, 'task failed');
      const unavailable = e instanceof EngineUnavailable;
      if (!unavailable && (e instanceof UnsupportedFormat || t.attempts + 1 >= MAX_ATTEMPTS)) { b.transaction(() => giveUp(t, reason, message)); return; }
      const delay = Math.min(delayMs * 2 ** (unavailable ? t.waits : t.attempts), 15 * 60_000);
      b.run(`UPDATE task SET status = 'todo', attempts = attempts + ?, waits = waits + ?, next_at = ?, error = ? WHERE id = ? AND status = 'running'`, Number(!unavailable), Number(unavailable), Date.now() + delay, serializeMessage(message), t.id);
    }
  };

  let stopped = false, timer: NodeJS.Timeout | undefined, report = () => {};
  const running = new Set<Promise<void>>();
  const advance = () => {
    clearTimeout(timer);
    while (!stopped && running.size < workers) {
      const t = b.one<Task>(`UPDATE task SET status = 'running' WHERE id = (SELECT id FROM task WHERE status = 'todo' AND next_at <= ? ORDER BY next_at, id LIMIT 1) RETURNING id, type, target, attempts, waits`, Date.now());
      if (!t) break;
      const p: Promise<void> = inLanguage(recordsLanguage(), () => runTask(t)).catch((e) => logger.warn({ reason: String(e) }, 'internal error')).finally(() => { running.delete(p); if (!stopped) { advance(); report(); } });
      running.add(p);
    }
    if (stopped) return;
    const nextAt = b.one<{ p: number | null }>("SELECT min(next_at) p FROM task WHERE status = 'todo'")!.p;
    if (nextAt !== null && running.size < workers) timer = setTimeout(advance, Math.max(50, nextAt - Date.now()));
  };

  /** Also resumes indexing abandoned after too many errors. */
  const rescheduleIndex = () => b.run("INSERT OR IGNORE INTO task (type, target) SELECT DISTINCT 'indexing', document_id FROM passage WHERE indexed = 0");

  return {
    start() {
      b.run("UPDATE task SET status = 'todo' WHERE status = 'running'");
      rescheduleIndex();
      advance();
    },
    /** `f` is called at the end of each task, successful or not. */
    listen(f: () => void) { report = f; },
    /** Tasks that were waiting for an engine start again right away, after a key was typed for example. */
    resume() { b.run("UPDATE task SET next_at = 0, waits = 0, error = NULL WHERE status = 'todo' AND waits > 0"); rescheduleIndex(); advance(); },
    /** Call it after scheduling a task. */
    wake: advance,
    /** Tasks in progress will resume on the next start. */
    stop() { stopped = true; clearTimeout(timer); },
  };
};
export type Queue = ReturnType<typeof createQueue>;
