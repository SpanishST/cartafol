import { AsyncLocalStorage } from 'node:async_hooks';
import type { LogArea, LogEvent, LogLevel } from '@cartafol/core/shared/contract.ts';
import { errorMessage, locale, serializeMessage, TranslatableError, type Message, type Params } from '@cartafol/core/shared/i18n.ts';
import { describeReason, dollars } from '@cartafol/core/shared/text.ts';
import type { Database } from './database.ts';
import { now } from './documents.ts';
import { inLanguage, t, toText, type Key } from './i18n.ts';

/** What the page shows under an event. Never the content of a document, nor a key. */
export type Details = {
  document?: string | undefined; files?: string[] | undefined; purpose?: Message | undefined; model?: string | undefined; provider?: string | undefined;
  seconds?: number | undefined; input?: number | undefined; output?: number | undefined; cost?: number | undefined; attempt?: number | undefined; retry?: number | undefined;
  /** Doubts as kept in the database, see describeReason. */
  doubts?: string[] | undefined; changes?: Message[] | undefined; request?: string | undefined; version?: string | undefined; stack?: string | undefined;
};
export type About = { params?: Params; upload?: string | undefined; document?: number | undefined; details?: Details };
type Who = string | Message;
type Context = { by?: () => Who | null; upload?: string; document?: number };
type Row = { id: number; at: string; last_at: string; times: number; level: LogLevel; area: LogArea; message: string; author: string | null; upload_id: string | null; document_id: number | null; details: string };

/** Beyond this the oldest go away, however recent. */
const MAX_EVENTS = 50_000;
const LABELS: { [K in keyof Required<Details>]: Key } = {
  document: 'Document', files: 'Files', purpose: 'Purpose', model: 'Model', provider: 'Provider', seconds: 'Duration', input: 'Tokens sent', output: 'Tokens received', cost: 'Cost',
  attempt: 'Attempt', retry: 'Next attempt', doubts: 'Doubts', changes: 'Changes', request: 'Request', version: 'Version', stack: 'Technical details',
};

const context = new AsyncLocalStorage<Context>();
/** Everything written during `f` is about this document or upload, or was asked by this person. Replaces the surrounding context: a job started by a request does not belong to whoever sent it. */
export const concerning = <T>(c: Context, f: () => T): T => context.run(c, f);

/** Patterns of secrets, on top of those in the settings: an error message can quote an address or a header. */
const SECRETS = [/(?<!\d)\d{6,}:[\w-]{30,}/g, /\bBearer\s+[^\s"',\\]+/gi, /\b(?:sk|pk|cartafol)[-_][\w-]{12,}/g];
export const redact = (text: string, known: string[]) => [...known.filter((s) => s.length >= 8), ...SECRETS].reduce<string>((x, s) => x.replaceAll(s, '•••'), text);

export type Log = ReturnType<typeof createLog>;
/** The log of the application: kept in the database for the web interface, and printed for `docker logs`. Writing to it never makes the caller fail. */
export const createLog = (b: Database, o: { days: number; secrets: () => (string | undefined)[]; print?: ((line: string) => void) | undefined }) => {
  const purge = () => { b.run('DELETE FROM event WHERE last_at < ? OR id <= (SELECT max(id) FROM event) - ?', new Date(Date.now() - o.days * 86_400_000).toISOString(), MAX_EVENTS); };

  const write = (level: LogLevel, area: LogArea, m: Key, a: About = {}) => {
    try {
      const c = context.getStore() ?? {}, at = now(), known = o.secrets().filter((s) => s !== undefined);
      const clean = (v: object) => redact(JSON.stringify(v, (_k, x) => (typeof x === 'string' && x.length > 4000 ? `${x.slice(0, 4000)}…` : x)), known);
      const message = clean({ m, ...(a.params ? { p: a.params } : {}) }), details = clean(a.details ?? {}), by = c.by?.() ?? null;
      const author = by === null ? null : clean(typeof by === 'string' ? { m: by } : by);
      const upload = a.upload ?? c.upload ?? null, document = a.document ?? c.document ?? null;
      const row = { at, last_at: at, times: 1, level, area, message, author, upload_id: upload, document_id: document, details };
      // Always in English, whatever the language of the interface: it is read next to the output of other programs, and quoted in bug reports.
      o.print?.(inLanguage('en', () => line(row)));
      // A problem that lasts is a single event that counts its repetitions, until something works again.
      const same = level === 'info' ? undefined : b.one<{ id: number }>(`SELECT id FROM event e WHERE message = ?1 AND level = ?2 AND area = ?3 AND author IS ?4 AND upload_id IS ?5 AND document_id IS ?6 AND last_at > ?7
        AND NOT EXISTS (SELECT 1 FROM event n WHERE n.id > e.id AND n.level = 'info' AND n.area = e.area AND n.upload_id IS e.upload_id AND n.document_id IS e.document_id) ORDER BY id DESC LIMIT 1`, message, level, area, author, upload, document, new Date(Date.now() - 86_400_000).toISOString());
      if (same) { b.run('UPDATE event SET times = times + 1, last_at = ?, details = ? WHERE id = ?', at, details, same.id); return; }
      const { lastInsertRowid } = b.run('INSERT INTO event (at, last_at, level, area, message, author, upload_id, document_id, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', at, at, level, area, message, author, upload, document, details);
      if (Number(lastInsertRowid) % 500 === 0) purge();
    } catch (e) { console.error('log:', redact(String(e), [])); }
  };

  const seconds = (n: number) => `${n.toLocaleString(locale(), { maximumFractionDigits: 1 })} s`;
  const show: { [K in keyof Required<Details>]: (v: NonNullable<Details[K]>) => string } = {
    document: String, files: (v) => v.join(', '), purpose: said, model: String, provider: String, seconds, input: number, output: number, cost: dollars, attempt: number, retry: (n) => t('in {duration}', { duration: seconds(n) }),
    doubts: (v) => v.map(describeReason).join(', '), changes: (v) => v.map(said).join(', '), request: String, version: String, stack: String,
  };
  const explain = (json: string) => { const d = JSON.parse(json) as Details; return (Object.keys(LABELS) as (keyof Details)[]).filter((k) => d[k] !== undefined).map((k) => ({ label: t(LABELS[k]), value: (show[k] as (v: unknown) => string)(d[k]), long: k === 'stack' })); };
  const subject = (r: Pick<Row, 'upload_id' | 'document_id'>): LogEvent['subject'] => {
    if (r.document_id !== null) { const d = b.one<{ title: string }>('SELECT title FROM document WHERE id = ?', r.document_id); return { text: d ? d.title || t('Document being read') : t('Deleted document'), document: d ? r.document_id : null }; }
    if (r.upload_id === null) return null;
    const files = b.all<{ name: string }>('SELECT name FROM file WHERE upload_id = ? ORDER BY position', r.upload_id), documents = b.all<{ id: number }>('SELECT id FROM document WHERE upload_id = ? LIMIT 2', r.upload_id);
    return { text: files.length ? files[0]!.name + (files.length > 1 ? ` (+${files.length - 1})` : '') : t('Deleted upload'), document: documents.length === 1 ? documents[0]!.id : null };
  };
  /** In the current language. */
  const present = (r: Row): LogEvent => ({ id: r.id, at: r.at, last_at: r.last_at, times: r.times, level: r.level, area: r.area, text: toText(r.message), by: r.author && toText(r.author), subject: subject(r), details: explain(r.details) });
  const line = (r: Omit<Row, 'id'>) => {
    const s = subject(r), details = explain(r.details);
    return [`${r.last_at} ${r.level.toUpperCase().padEnd(7)} ${r.area.padEnd(9)} ${toText(r.message)}${r.times > 1 ? ` (×${r.times})` : ''}`, s?.text, r.author && toText(r.author), ...details.filter((d) => !d.long).map((d) => `${d.label}: ${d.value}`)].filter(Boolean).join(' | ')
      + details.filter((d) => d.long).map((d) => `\n    ${d.value.replaceAll('\n', '\n    ')}`).join('');
  };

  return {
    info: (area: LogArea, m: Key, a?: About) => write('info', area, m, a),
    /** Sorts itself out, or concerns a single request. */
    warning: (area: LogArea, m: Key, a?: About) => write('warning', area, m, a),
    /** Someone has something to do. */
    error: (area: LogArea, m: Key, a?: About) => write('error', area, m, a),
    /** From the most recent. `document`: with what happened to its upload before it existed. */
    list(f: { problems: boolean; area: LogArea | null; document: number | null; limit: number }) {
      const rows = b.all<Row>(`SELECT * FROM event WHERE (?1 = 0 OR level <> 'info') AND (?2 IS NULL OR area = ?2) AND (?3 IS NULL OR document_id = ?3 OR (document_id IS NULL AND upload_id = (SELECT upload_id FROM document WHERE id = ?3)))
        ORDER BY last_at DESC, id DESC LIMIT ?4`, Number(f.problems), f.area, f.document, f.limit + 1);
      return { events: rows.slice(0, f.limit).map(present), more: rows.length > f.limit };
    },
    subject,
    /** Everything, as text, from the oldest. */
    export: () => b.all<Row>('SELECT * FROM event ORDER BY last_at, id').map((r) => `${line(r)}\n`).join(''),
    /** Errors nobody has looked at yet. */
    unseen: () => b.one<{ n: number }>("SELECT count(*) n FROM event WHERE level = 'error' AND last_at > coalesce((SELECT value FROM setting WHERE key = 'log_seen'), '')")!.n,
    seen() { b.run("INSERT INTO setting VALUES ('log_seen', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", now()); },
    purge,
  };
};
const said = (m: Message) => toText(serializeMessage(m));
const number = (n: number) => n.toLocaleString(locale());
/** Where an unexpected error comes from. An error with a message meant for the user says enough by itself. */
export const stackOf = (e: unknown) => (e instanceof Error && !(e instanceof TranslatableError) ? e.stack : undefined);
export const reasonOf = (e: unknown): { reason: Message } => ({ reason: errorMessage(e) });
