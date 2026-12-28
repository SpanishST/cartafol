import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BudgetReached, type Engine } from '@cartafol/core/engine.ts';
import { createOpenRouter } from '@cartafol/core/openrouter.ts';
import { monthlySpending } from './api-admin.ts';
import { tidyInbox } from './api-devices.ts';
import { createApi } from './api.ts';
import { createAgents } from './agents.ts';
import { createDevices } from './devices.ts';
import { openDatabase, type Database } from './database.ts';
import type { Config } from './config.ts';
import { translateStart } from './default-categories.ts';
import { now } from './documents.ts';
import { toText, inLanguage, systemLanguage, t, type Key } from './i18n.ts';
import { LOCAL_MODELS, type LocalModel } from './local-models.ts';
import { createLocalSearch, type LocalState } from './local-search.ts';
import { createOperations } from './operations.ts';
import { createSettings, type SettingsStore } from './settings.ts';
import { createSessions } from './sessions.ts';
import { createFileStore } from './storage.ts';
import { createQueue, type Logger } from './tasks.ts';
import { createTelegram, type Telegram } from './telegram.ts';

const readToken = (config: Config): { token: string; file: string | null } => {
  if (config.CARTAFOL_TOKEN) return { token: config.CARTAFOL_TOKEN, file: null };
  const file = path.join(config.CARTAFOL_DATA, 'token.txt');
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(24).toString('base64url') + '\n', { mode: 0o600 });
  return { token: fs.readFileSync(file, 'utf8').trim(), file };
};

/** Follows the settings: a change applies from the next request. */
const configuredEngine = (settings: SettingsStore, b: Database, pauseMs?: number): Engine => {
  const current = () => {
    const c = settings.read();
    return createOpenRouter({
      url: c.OPENROUTER_URL, key: c.OPENROUTER_API_KEY, model: c.MODEL, textModel: c.TEXT_MODEL, reasoning: c.REASONING,
      embeddings: { id: c.SEARCH_MODEL, dimensions: c.SEARCH_DIMENSIONS, service: c.SEARCH_URL && c.SEARCH_URL !== 'local' ? { url: c.SEARCH_URL, key: c.SEARCH_API_KEY } : undefined }, ...(pauseMs === undefined ? {} : { pauseMs }),
      before: () => { const { MONTHLY_BUDGET: max } = settings.read(); if (monthlySpending(b) >= max) throw new BudgetReached({ m: 'Monthly limit of ${max} reached. You can change it in Cartafol, on the AI engine page.' satisfies Key, p: { max } }); },
      after: (a) => { b.run('INSERT INTO api_call (called_at, route, model, cost, input_tokens, output_tokens, ms, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', now(), a.route, a.model, a.usage.cost, a.usage.input, a.usage.output, a.usage.ms, a.error); },
    });
  };
  return { ask: (d) => current().ask(d), embed: (t, use) => current().embed(t, use) };
};

export type LocalChoice = { models: () => (LocalModel & LocalState)[]; /** Downloads the model if needed, then uses it. */ choose: (id: LocalModel['id']) => void; /** Gives up the download in progress. */ cancel: () => Promise<void>; /** Stops using these models, and deletes them. */ leave: () => Promise<void> };

export const createServer = async (config: Config, o: { engine?: Engine; logger?: boolean | Logger; onLink?: (link: string) => void; delayMs?: number; pauseMs?: number; localSearch?: { models: LocalModel[]; worker: string } } = {}) => {
  const b = openDatabase(config.CARTAFOL_DATA);
  const settings = createSettings(b, config);
  // French used to be the default language of the records: a database from that time keeps it.
  if (b.wasFrench && !settings.read().CARTAFOL_LANGUAGE) settings.update({ CARTAFOL_LANGUAGE: 'fr' });
  /** The log follows the language of the records, not that of the person who triggered the event. */
  const write = (f: (...a: string[]) => void) => (x: object, m: Key) => inLanguage(settings.read().CARTAFOL_LANGUAGE ?? systemLanguage(), () => f(t(m), JSON.stringify(x, (k, v) => (k === 'reason' && typeof v === 'string' ? toText(v) : v))));
  const logger: Logger = typeof o.logger === 'object' ? o.logger : o.logger ? { info: write(console.log), warn: write(console.warn) } : { info() {}, warn() {} };
  if (config.CARTAFOL_LANGUAGE) translateStart(b, settings.read().CARTAFOL_LANGUAGE!);
  if (settings.unreadable().length) logger.warn({ settings: settings.unreadable() }, 'secrets cannot be read, the key has changed: enter them again in the web interface');
  const locals = (o.localSearch?.models ?? LOCAL_MODELS).map((m) => createLocalSearch(config.CARTAFOL_DATA, m, { source: config.HF_ENDPOINT, ...(o.localSearch ? { worker: o.localSearch.worker } : {}) }));
  const localOf = (id: LocalModel['id']) => locals.find((l) => l.model.id === id)!, local = () => localOf(settings.read().SEARCH_LOCAL_MODEL);
  const syncIndex = (force = false) => { const c = settings.read(); b.matchIndex(c.SEARCH_URL === 'local' ? { id: local().model.id, dimensions: local().model.dimensions } : { id: c.SEARCH_MODEL, dimensions: c.SEARCH_DIMENSIONS }, force); };
  syncIndex();
  const { token, file } = readToken(config);
  const store = createFileStore(config.CARTAFOL_DATA);
  const remote = o.engine ?? configuredEngine(settings, b, o.pauseMs);
  const engine: Engine = { ask: (d) => remote.ask(d), embed: (texts, use) => (settings.read().SEARCH_URL === 'local' ? local() : remote).embed(texts, use) };
  const recordsLanguage = () => settings.read().CARTAFOL_LANGUAGE ?? 'en';
  const queue = createQueue(b, store, engine, logger, { recordsLanguage, ...(o.delayMs === undefined ? {} : { delayMs: o.delayMs }) });
  const ops = createOperations(b, store, queue);

  /** The previous service keeps answering during the download, and the index is only rebuilt once the model is there. */
  let wanted: LocalModel['id'] | null = null;
  const removeAllBut = (...kept: (LocalModel['id'] | null)[]) => Promise.all(locals.filter((l) => !kept.includes(l.model.id)).map((l) => l.remove()));
  const localSearch: LocalChoice = {
    models: () => locals.map((l) => ({ ...l.model, ...l.state() })),
    choose(id) {
      const c = settings.read(), failed = (e: Error) => { if (wanted === id && !closed) logger.warn({ reason: e.message }, 'search model not downloaded'); };
      wanted = id;
      // Another download may be in progress: only one at a time.
      void removeAllBut(id, c.SEARCH_URL === 'local' ? c.SEARCH_LOCAL_MODEL : null).catch(failed);
      localOf(id).install().then(() => {
        if (wanted !== id || closed) return;
        wanted = null;
        settings.update({ SEARCH_URL: 'local', SEARCH_LOCAL_MODEL: id, SEARCH_API_KEY: null });
        syncIndex(); queue.resume();
        void removeAllBut(id).catch(() => { /* files still there, replaced by the next choice */ });
      }, failed);
    },
    async cancel() { const c = settings.read(); wanted = null; await removeAllBut(c.SEARCH_URL === 'local' ? c.SEARCH_LOCAL_MODEL : null); },
    async leave() { wanted = null; await removeAllBut(); },
  };

  let telegram: Telegram | null = null, closed = false;
  const openTelegram = () => {
    const c = settings.read(), { TELEGRAM_TOKEN } = c;
    telegram = null;
    if (!TELEGRAM_TOKEN || closed) { queue.listen(() => {}); return; }
    // Linked accounts belong to a given bot: with another one, start again.
    const bot = TELEGRAM_TOKEN.split(':')[0]!, known = b.one<{ value: string }>("SELECT value FROM setting WHERE key = 'telegram_bot'")?.value;
    if (known && known !== bot) b.run('DELETE FROM telegram_account');
    b.run("INSERT INTO setting VALUES ('telegram_bot', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", bot);
    telegram = createTelegram({ b, store, engine, queue, ops, config: { ...c, TELEGRAM_TOKEN }, erase: () => settings.read().TELEGRAM_DELETE_PHOTOS === 'yes', language: recordsLanguage, logger });
    telegram.start(o.onLink ?? (() => {}));
  };
  let switching = Promise.resolve();
  const changeTelegram = () => (switching = switching.then(async () => { await telegram?.stop(); openTelegram(); }));

  const app = await createApi({ b, store, engine, queue, ops, settings, sessions: createSessions(b), devices: createDevices(b), agents: createAgents(b), port: config.PORT, telegram: () => telegram, changeTelegram, syncIndex, localSearch, token, logger: o.logger === true });
  queue.start();
  await tidyInbox(store);
  openTelegram();
  return { app, db: b, token, tokenFile: file, settings, async close() { closed = true; queue.stop(); await switching; await telegram?.stop(); await Promise.all(locals.map((l) => l.stop())); await app.close(); b.close(); } };
};
