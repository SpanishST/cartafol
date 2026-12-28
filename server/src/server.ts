import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BudgetReached, type Engine } from '@cartafol/core/engine.ts';
import { msg } from '@cartafol/core/messages.ts';
import type { Message } from '@cartafol/core/shared/i18n.ts';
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
import { systemLanguage, type Key } from './i18n.ts';
import { concerning, createLog, reasonOf, type Log } from './log.ts';
import { LOCAL_MODELS, type LocalModel } from './local-models.ts';
import { createLocalSearch, type LocalState } from './local-search.ts';
import { createOperations } from './operations.ts';
import { createSettings, type SettingsStore } from './settings.ts';
import { createSessions } from './sessions.ts';
import { createFileStore } from './storage.ts';
import { createQueue, STEPS } from './tasks.ts';
import { createTelegram, type Telegram } from './telegram.ts';

const readToken = (config: Config): { token: string; file: string | null } => {
  if (config.CARTAFOL_TOKEN) return { token: config.CARTAFOL_TOKEN, file: null };
  const file = path.join(config.CARTAFOL_DATA, 'token.txt');
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(24).toString('base64url') + '\n', { mode: 0o600 });
  return { token: fs.readFileSync(file, 'utf8').trim(), file };
};

/** What a request to the model is for. */
const PURPOSES: { [name: string]: Message } = { extraction: STEPS.extraction, classification: STEPS.classification, sorting: msg('Documents for a category'), correction: msg('Understanding a correction'), query: msg('Search'), document: STEPS.indexing };
const purposeOf = (name: string): Message => PURPOSES[name] ?? { m: name };

/** Follows the settings: a change applies from the next request. */
const configuredEngine = (settings: SettingsStore, b: Database, log: Log, pauseMs?: number): Engine => {
  const current = () => {
    const c = settings.read();
    return createOpenRouter({
      url: c.OPENROUTER_URL, key: c.OPENROUTER_API_KEY, model: c.MODEL, textModel: c.TEXT_MODEL, reasoning: c.REASONING,
      embeddings: { id: c.SEARCH_MODEL, dimensions: c.SEARCH_DIMENSIONS, service: c.SEARCH_URL && c.SEARCH_URL !== 'local' ? { url: c.SEARCH_URL, key: c.SEARCH_API_KEY } : undefined }, ...(pauseMs === undefined ? {} : { pauseMs }),
      before: () => { const { MONTHLY_BUDGET: max } = settings.read(); if (monthlySpending(b) >= max) throw new BudgetReached({ m: 'Monthly limit of ${max} reached. You can change it in Cartafol, on the AI engine page.' satisfies Key, p: { max } }); },
      after: (a) => { b.run('INSERT INTO api_call (called_at, route, model, cost, input_tokens, output_tokens, ms, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', now(), a.route, a.model, a.usage.cost, a.usage.input, a.usage.output, a.usage.ms, a.error);
        const area = a.route === '/embeddings' ? 'search' : 'ai', details = { purpose: purposeOf(a.purpose), model: a.model, provider: a.provider, seconds: a.usage.ms / 1000, attempt: a.attempt, request: a.request };
        if (a.shown) log.warning(area, a.shown.m as Key, { params: a.shown.p ?? {}, details: { ...details, retry: a.retryMs === null ? undefined : a.retryMs / 1000 } });
        else log.info(area, area === 'ai' ? 'The model has answered' : 'The search model has answered', { details: { ...details, input: a.usage.input, output: a.usage.output, cost: a.usage.cost } });
      },
      refused: (a) => log.warning('ai', 'The answer of the model does not have the expected format: {reason}', { params: { reason: a.reason }, details: { purpose: purposeOf(a.purpose), model: a.model, attempt: a.last ? 2 : 1 } }),
    });
  };
  return { ask: (d) => current().ask(d), embed: (t, use) => current().embed(t, use) };
};

export type LocalChoice = { models: () => (LocalModel & LocalState)[]; /** Downloads the model if needed, then uses it. */ choose: (id: LocalModel['id']) => void; /** Gives up the download in progress. */ cancel: () => Promise<void>; /** Stops using these models, and deletes them. */ leave: () => Promise<void> };

export const createServer = async (config: Config, o: { engine?: Engine; print?: (line: string) => void; onLink?: (link: string) => void; delayMs?: number; pauseMs?: number; localSearch?: { models: LocalModel[]; worker: string } } = {}) => {
  const b = openDatabase(config.CARTAFOL_DATA);
  const store = createFileStore(config.CARTAFOL_FILES ?? config.CARTAFOL_DATA);
  // Before anything is written: without its documents, Cartafol would start again in an empty folder.
  if (config.CARTAFOL_FILES) try { await store.check(b.all<{ path: string }>('SELECT path FROM file ORDER BY id DESC LIMIT 20').map((f) => f.path)); } catch (e) { b.close(); throw e; }
  const settings = createSettings(b, config);
  // French used to be the default language of the records: a database from that time keeps it.
  if (b.wasFrench && !settings.read().CARTAFOL_LANGUAGE) settings.update({ CARTAFOL_LANGUAGE: 'fr' });
  const { token, file } = readToken(config);
  /** Printed in the language of the records, not in that of the person who triggered the event. */
  const log = createLog(b, { days: config.LOG_DAYS, language: () => settings.read().CARTAFOL_LANGUAGE ?? systemLanguage(), secrets: () => { const c = settings.read(); return [token, c.OPENROUTER_API_KEY, c.SEARCH_API_KEY, c.TELEGRAM_TOKEN]; }, print: o.print });
  log.purge();
  // Still there: the last run did not end by itself.
  if (b.one("SELECT 1 FROM setting WHERE key = 'running'")) log.warning('system', 'Cartafol had stopped without warning: power cut, crash or forced stop. What was in progress starts again.');
  b.run("INSERT OR REPLACE INTO setting VALUES ('running', ?)", now());
  log.info('system', 'Cartafol started');
  if (config.CARTAFOL_LANGUAGE) translateStart(b, settings.read().CARTAFOL_LANGUAGE!);
  if (settings.unreadable().length) log.error('settings', 'Some keys can no longer be read, enter them again: {settings}', { params: { settings: settings.unreadable().join(', ') } });
  const locals = (o.localSearch?.models ?? LOCAL_MODELS).map((m) => createLocalSearch(config.CARTAFOL_DATA, m, { source: config.HF_ENDPOINT, ...(o.localSearch ? { worker: o.localSearch.worker } : {}) }));
  const localOf = (id: LocalModel['id']) => locals.find((l) => l.model.id === id)!, local = () => localOf(settings.read().SEARCH_LOCAL_MODEL);
  const syncIndex = (force = false) => { const c = settings.read(); if (b.matchIndex(c.SEARCH_URL === 'local' ? { id: local().model.id, dimensions: local().model.dimensions } : { id: c.SEARCH_MODEL, dimensions: c.SEARCH_DIMENSIONS }, force)) log.info('search', 'The search index is being rebuilt'); };
  syncIndex();
  const remote = o.engine ?? configuredEngine(settings, b, log, o.pauseMs);
  const embedHere: Engine['embed'] = async (texts, use = 'document') => {
    const l = local(), start = performance.now(), r = await l.embed(texts, use);
    log.info('search', 'The search model has answered', { details: { purpose: purposeOf(use), model: l.model.id, seconds: (performance.now() - start) / 1000 } });
    return r;
  };
  const engine: Engine = { ask: (d) => remote.ask(d), embed: (texts, use) => (settings.read().SEARCH_URL === 'local' ? embedHere(texts, use) : remote.embed(texts, use)) };
  const recordsLanguage = () => settings.read().CARTAFOL_LANGUAGE ?? 'en';
  const queue = createQueue(b, store, engine, log, { recordsLanguage, ...(o.delayMs === undefined ? {} : { delayMs: o.delayMs }) });
  const ops = createOperations(b, store, queue, log);

  /** The previous service keeps answering during the download, and the index is only rebuilt once the model is there. */
  let wanted: LocalModel['id'] | null = null;
  const removeAllBut = (...kept: (LocalModel['id'] | null)[]) => Promise.all(locals.filter((l) => !kept.includes(l.model.id)).map((l) => l.remove()));
  const localSearch: LocalChoice = {
    models: () => locals.map((l) => ({ ...l.model, ...l.state() })),
    choose(id) {
      const c = settings.read(), failed = (e: Error) => { if (wanted === id && !closed) log.error('search', 'Search model {model}: {reason}', { params: { model: id, ...reasonOf(e) } }); };
      wanted = id;
      if (localOf(id).state().state !== 'ready') log.info('search', 'Search model {model}: download started', { params: { model: id } });
      // Another download may be in progress: only one at a time.
      void removeAllBut(id, c.SEARCH_URL === 'local' ? c.SEARCH_LOCAL_MODEL : null).catch(failed);
      localOf(id).install().then(() => {
        if (wanted !== id || closed) return;
        wanted = null;
        settings.update({ SEARCH_URL: 'local', SEARCH_LOCAL_MODEL: id, SEARCH_API_KEY: null });
        log.info('search', 'Search model {model}: ready, it is now in use', { params: { model: id } });
        syncIndex(); queue.resume();
        void removeAllBut(id).catch(() => { /* files still there, replaced by the next choice */ });
      }, failed);
    },
    async cancel() { const c = settings.read(); if (wanted) log.info('search', 'Search model {model}: download cancelled', { params: { model: wanted } }); wanted = null; await removeAllBut(c.SEARCH_URL === 'local' ? c.SEARCH_LOCAL_MODEL : null); },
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
    telegram = createTelegram({ b, store, engine, queue, ops, config: { ...c, TELEGRAM_TOKEN }, erase: () => settings.read().TELEGRAM_DELETE_PHOTOS === 'yes', language: recordsLanguage, log });
    // The bot outlives the request that started it.
    const started = telegram;
    concerning({}, () => started.start(o.onLink ?? (() => {})));
  };
  let switching = Promise.resolve();
  const changeTelegram = () => (switching = switching.then(async () => { await telegram?.stop(); openTelegram(); }));

  const app = await createApi({ b, store, engine, queue, ops, settings, sessions: createSessions(b), devices: createDevices(b), agents: createAgents(b), port: config.PORT, telegram: () => telegram, changeTelegram, syncIndex, localSearch, token, log });
  queue.start();
  await tidyInbox(store);
  openTelegram();
  const daily = setInterval(() => log.purge(), 86_400_000).unref();
  return { app, db: b, log, token, tokenFile: file, settings, async close() { closed = true; queue.stop(); await switching; await telegram?.stop(); await Promise.all(locals.map((l) => l.stop())); await app.close(); clearInterval(daily); log.info('system', 'Cartafol stopped'); b.run("DELETE FROM setting WHERE key = 'running'"); b.close(); } };
};
