import type { Language } from './i18n.ts';

/** What the API returns. Shared by the web interface and the app, without dependencies. */
export type Summary = { id: number; title: string; description: string; type: string; category: string | null; /** null when there is only one space. */ space: string | null; space_id: number; sender: string | null; date: string | null; status: 'reading' | 'filed' | 'to_review'; reasons: string[]; pages: number; added_at: string; upload: string; first_page: number; amount: string | null };
export type Field = { id: number; key: string; kind: 'date' | 'amount' | 'reference' | 'other'; value: string; page: number | null; quote: string | null; problem: string | null };
export type Question = { kind: 'classification' | 'date' | 'sender' | 'field' | 'free'; question: string; detail: string; field: number | null; choices: { label: string; value: string }[] };
export type Details = Summary & { fields: Field[]; content: { id: number; page: number; content: string; file: number; cropped: boolean }[]; question: Question | null; corrections?: number[] };
export type Change = { title?: string; description?: string; category?: string; space?: number; sender?: string; date?: string | null; fields?: { id: number; value: string }[]; verified?: true };
export type Upload = { id: string | null; status: 'reading' | 'done' | 'failed' | 'duplicate'; error: string | null; waiting_reason: string | null; pages: number; pages_read: number; documents: Summary[]; names: string[]; duplicates?: { name: string; upload: string | null }[] };
export type Category = { id: number; name: string; description: string; built_in: number; documents: number };
export type Space = { id: number; name: string; built_in: number; documents: number };
export type Candidate = Pick<Summary, 'id' | 'title' | 'sender' | 'category' | 'first_page'>;
/** Search models that run on this server. */
export type LocalModelId = 'multilingual-e5-small' | 'embeddinggemma-300m-q4' | 'embeddinggemma-300m';
export type Settings = { language: Language; url: string; key: string | null; model: string; text_model: string; reasoning: 'none' | 'low' | 'medium' | 'high'; search_model: string; /** Empty: the same service as for reading documents. `local`: this server. */ search_url: string; search_key: string | null; limit: number; spent: number; index: { total: number; done: number }; /** The one in use when `search_url` is `local`, or the one offered. */ local_model: LocalModelId; /** From the least to the most demanding. `done` and `total` in bytes. */ local_models: { id: LocalModelId; memory_mb: number; state: 'absent' | 'installing' | 'ready'; done: number; total: number; error: string | null }[]; to_reenter: string[] };
export type EngineTest = { ok: false; error: string } | { ok: true; title: string; category: string; amount_read: boolean; date_read: boolean; seconds: number; cost: number; search_error: string | null };
export type Telegram = { active: boolean; status: 'stopped' | 'connecting' | 'connected' | 'unreachable' | 'refused'; bot: string | null; accounts: { id: number; name: string; linked_at: string }[]; erase: boolean };
export type Session = { configured: boolean; signed_in: boolean; /** False until someone has chosen the language of the records. */ language_chosen: boolean };
export type Devices = { devices: { id: number; name: string; linked_at: string; last_seen_at: string }[]; addresses: string[] };
export type LogLevel = 'info' | 'warning' | 'error';
export type LogArea = 'documents' | 'ai' | 'search' | 'telegram' | 'access' | 'settings' | 'system';
/** Texts already in the language of the request. `times`, `last_at`: a problem that repeats is a single event. */
export type LogEvent = { id: number; at: string; last_at: string; times: number; level: LogLevel; area: LogArea; text: string; /** Who asked for it: null for Cartafol itself. */ by: string | null; subject: { text: string; /** null: nothing to open. */ document: number | null } | null; details: { label: string; value: string; long: boolean }[] };
/** A job in progress or waiting. */
export type Job = { step: string; running: boolean; subject: LogEvent['subject']; /** Why it waits. */ reason: string | null; next_at: string | null };
export type LogPage = { events: LogEvent[]; more: boolean; jobs: Job[]; jobs_total: number };
/** AI agent connected over MCP. */
export type Agent = { id: number; name: string; can_edit: boolean; created_at: string; /** null until it has connected. */ last_seen_at: string | null };
export type Found = { page: number; excerpt: string; document: Summary };
