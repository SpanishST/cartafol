import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { TranslatableError } from '@cartafol/core/shared/i18n.ts';
import { msg } from '@cartafol/core/messages.ts';
import { LOCALES } from '@cartafol/core/shared/translations.ts';
import { INDEX_TABLES } from '@cartafol/core/search.ts';
import * as sqliteVec from 'sqlite-vec';
import { convertFrenchDatabase } from './french-database.ts';

/** Versions 1 to 8 had French names, see french-database.ts. */
const FIRST_ENGLISH = 9;
/** The log, see log.ts. message, author: messages to translate, as JSON. times, last_at: a problem that repeats is a single event. No reference to the document: what happened to it outlives it. */
const EVENTS = `
CREATE TABLE event (id INTEGER PRIMARY KEY, at TEXT NOT NULL, last_at TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1, level TEXT NOT NULL CHECK (level IN ('info', 'warning', 'error')), area TEXT NOT NULL,
  message TEXT NOT NULL, author TEXT, upload_id TEXT, document_id INTEGER, details TEXT NOT NULL DEFAULT '{}');
CREATE INDEX event_last ON event (last_at);
CREATE INDEX event_document ON event (document_id);
CREATE INDEX event_upload ON event (upload_id);
`;
/** The schema of a new database. When it changes, also add to MIGRATIONS what changes an existing one. */
const SCHEMA = `
CREATE TABLE category (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, description TEXT NOT NULL, position INTEGER NOT NULL, built_in INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sender (id INTEGER PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE);
-- AUTOINCREMENT: the id of a space is never used again, a phone that was offline may still send an old one
CREATE TABLE space (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, built_in INTEGER NOT NULL DEFAULT 0);
-- splits: NULL = automatic, otherwise a JSON list of the pages that start a new document
CREATE TABLE upload (id TEXT PRIMARY KEY, received_at TEXT NOT NULL, splits TEXT, error TEXT, space_id INTEGER REFERENCES space);
CREATE TABLE file (id INTEGER PRIMARY KEY, upload_id TEXT NOT NULL REFERENCES upload ON DELETE CASCADE, position INTEGER NOT NULL, sha256 TEXT NOT NULL UNIQUE, name TEXT NOT NULL, path TEXT NOT NULL, prepared INTEGER NOT NULL DEFAULT 0, pages INTEGER);
CREATE TABLE document (id INTEGER PRIMARY KEY AUTOINCREMENT, upload_id TEXT NOT NULL REFERENCES upload, created_at TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '',
  category_id INTEGER REFERENCES category, category_manual INTEGER NOT NULL DEFAULT 0, sender_id INTEGER REFERENCES sender, date TEXT,
  status TEXT NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'filed', 'to_review')), reasons TEXT NOT NULL DEFAULT '[]',
  possible_dates TEXT NOT NULL DEFAULT '[]', space_id INTEGER REFERENCES space);
CREATE INDEX document_category ON document (category_id);
CREATE INDEX document_space ON document (space_id);
-- photo: the whole photo, when "image" is a crop of it. number: place in the upload. position: place in the document
CREATE TABLE page (id INTEGER PRIMARY KEY, upload_id TEXT NOT NULL REFERENCES upload ON DELETE CASCADE, file_id INTEGER NOT NULL REFERENCES file ON DELETE CASCADE,
  number INTEGER NOT NULL, image TEXT NOT NULL, content TEXT, starts_document INTEGER, document_id INTEGER REFERENCES document ON DELETE CASCADE, position INTEGER, photo TEXT, UNIQUE (upload_id, number));
CREATE INDEX page_document ON page (document_id);
CREATE TABLE field (id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES document ON DELETE CASCADE, key TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, page INTEGER, quote TEXT, problem TEXT);
CREATE INDEX field_document ON field (document_id);
-- field_id, problem, reasons: what is needed to undo the correction, that is the field it was about and the doubts before it
CREATE TABLE correction (id INTEGER PRIMARY KEY, document_id INTEGER REFERENCES document ON DELETE SET NULL, sender_id INTEGER, field TEXT NOT NULL, before TEXT, after TEXT, made_at TEXT NOT NULL, field_id INTEGER, problem TEXT, reasons TEXT);
-- AUTOINCREMENT: the id of a passage is never used again, so a vector cannot point to the wrong text
CREATE TABLE passage (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL REFERENCES document ON DELETE CASCADE, page INTEGER NOT NULL, text TEXT NOT NULL, indexed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX passage_document ON passage (document_id);
CREATE TABLE task (id INTEGER PRIMARY KEY, type TEXT NOT NULL, target TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'running')),
  attempts INTEGER NOT NULL DEFAULT 0, waits INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT, UNIQUE (type, target));
CREATE TABLE api_call (id INTEGER PRIMARY KEY, called_at TEXT NOT NULL, route TEXT NOT NULL, model TEXT NOT NULL, cost REAL NOT NULL, input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL, ms INTEGER NOT NULL, error TEXT);
CREATE INDEX api_call_date ON api_call (called_at);
CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE session (hash TEXT PRIMARY KEY, last_seen_at TEXT NOT NULL);
CREATE TABLE device (id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, linked_at TEXT NOT NULL, last_seen_at TEXT NOT NULL);
-- AI agents connected over MCP. can_edit: 0 = can only read. last_seen_at: empty until it has connected
CREATE TABLE agent (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, can_edit INTEGER NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT);
-- language: the one of the account's Telegram, until it chooses another. space_id: where the photos of this account go, the last one chosen, empty for the default one
CREATE TABLE telegram_account (chat_id INTEGER PRIMARY KEY, name TEXT NOT NULL, linked_at TEXT NOT NULL, language TEXT, space_id INTEGER REFERENCES space);
-- Pages received, not sent for reading yet. mode: auto = photos wait for "Done", PDFs on their own leave right away; folder = always waits for "Done"
CREATE TABLE telegram_batch (chat_id INTEGER PRIMARY KEY REFERENCES telegram_account ON DELETE CASCADE, upload_id TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('auto', 'folder')), status_message INTEGER);
CREATE TABLE telegram_page (chat_id INTEGER NOT NULL REFERENCES telegram_batch ON DELETE CASCADE, message_id INTEGER NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, compressed INTEGER NOT NULL, PRIMARY KEY (chat_id, message_id));
-- Uploads whose result must be announced in a chat
CREATE TABLE telegram_upload (upload_id TEXT PRIMARY KEY REFERENCES upload ON DELETE CASCADE, chat_id INTEGER NOT NULL REFERENCES telegram_account ON DELETE CASCADE, messages TEXT NOT NULL DEFAULT '[]', compressed INTEGER NOT NULL DEFAULT 0, status_message INTEGER, waiting_reason TEXT, announced INTEGER NOT NULL DEFAULT 0);
-- What a message of the bot is about, to understand a reply to it
CREATE TABLE telegram_message (chat_id INTEGER NOT NULL REFERENCES telegram_account ON DELETE CASCADE, message_id INTEGER NOT NULL, role TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY (chat_id, message_id));
${EVENTS}`;
/** Each one leads to the next version: the first one from 9 to 10. Never change one that was published. */
const MIGRATIONS: string[] = [EVENTS];
const VERSION = FIRST_ENGLISH + MIGRATIONS.length;

export type Database = ReturnType<typeof openDatabase>;

/** Call `matchIndex` right after opening: that is what creates the search index. */
export const openDatabase = (dir: string) => {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'cartafol.db'), { allowExtension: true });
  sqliteVec.load(db);
  db.enableLoadExtension(false);
  try { db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'); }
  catch (e) {
    db.close();
    // 5: SQLITE_BUSY. Network shares often refuse the locks SQLite needs, even with every permission granted.
    if (((e as { errcode?: number }).errcode ?? 0) % 256 === 5) throw new TranslatableError(msg('The database in {folder} is locked. Either another Cartafol is using it, or this folder is on a network share: keep it on a disk of this machine, and only put the documents on the share, with CARTAFOL_FILES.', { folder: dir }));
    throw e;
  }

  const one = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as T | undefined;
  const all = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as T[];
  const run = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p);
  /** All or nothing. Never await a promise inside. */
  const transaction = <T>(f: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const version = one<{ user_version: number }>('PRAGMA user_version')!.user_version, setVersion = (n: number) => db.exec(`PRAGMA user_version = ${n}`);
  if (version > VERSION) { db.close(); throw new TranslatableError('This database comes from a newer version of Cartafol.'); }
  const wasFrench = version > 0 && version < FIRST_ENGLISH;
  if (version === 0) transaction(() => {
    db.exec(SCHEMA);
    const { categories, space } = LOCALES.en.start, last = categories.length - 1;
    categories.forEach(([name, description], i) => run('INSERT INTO category (name, description, position, built_in) VALUES (?, ?, ?, ?)', name, description, i === last ? 1000 : i + 1, Number(i === last)));
    run('INSERT INTO space (name, built_in) VALUES (?, 1)', space);
    setVersion(VERSION);
  });
  else if (wasFrench) {
    // The conversion checks the references itself. SQLite ignores this setting inside a transaction.
    db.exec('PRAGMA foreign_keys = OFF');
    try { transaction(() => { convertFrenchDatabase(db, SCHEMA); setVersion(VERSION); }); } catch (e) { db.close(); throw e; }
    db.exec('PRAGMA foreign_keys = ON');
  }
  else MIGRATIONS.slice(version - FIRST_ENGLISH).forEach((m, i) => transaction(() => { db.exec(m); setVersion(version + i + 1); }));

  // Vectors from two different models cannot be compared: rebuild the index.
  const signature = () => one<{ value: string }>("SELECT value FROM setting WHERE key = 'embeddings'")?.value;
  /** True if there was something to rebuild. */
  const matchIndex = (e: { id: string; dimensions: number }, force = false) => transaction(() => {
    const rebuild = force || signature() !== JSON.stringify(e);
    if (rebuild) {
      db.exec('DROP TABLE IF EXISTS meaning; UPDATE passage SET indexed = 0;');
      run("INSERT INTO setting VALUES ('embeddings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", JSON.stringify(e));
      // Indexing in progress starts over: its result comes from the old model.
      run("INSERT INTO task (type, target) SELECT DISTINCT 'indexing', document_id FROM passage WHERE true ON CONFLICT (type, target) DO UPDATE SET status = 'todo', attempts = 0, next_at = 0, error = NULL");
    }
    db.exec(INDEX_TABLES(e.dimensions));
    return rebuild && !!one('SELECT 1 FROM passage');
  });
  return { one, all, run, transaction, signature, matchIndex, wasFrench, close: () => db.close() };
};
