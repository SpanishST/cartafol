import fs from 'node:fs';
import path from 'node:path';
import { classify, extract } from '@cartafol/core/harness.ts';
import { EngineUnavailable, InvalidReply, type Engine } from '@cartafol/core/engine.ts';
import { chooseFor, type Summary } from '@cartafol/core/sorting.ts';
import { CODES, errorMessage, TranslatableError } from '@cartafol/core/shared/i18n.ts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Spaces, IdParams, validate } from './api.ts';
import type { Database } from './database.ts';
import { renameCategory, translateStart } from './default-categories.ts';
import { categoryByName, spaces, listCategories, listSpaces } from './documents.ts';
import { toText, t } from './i18n.ts';
import { draw } from './link.ts';
import { LOCAL_IDS } from './local-models.ts';
import { Refusal, type Operations } from './operations.ts';
import { searchByMeaning } from './search.ts';
import { msg } from '@cartafol/core/messages.ts';
import type { Log } from './log.ts';
import type { LocalChoice } from './server.ts';
import type { SettingsStore } from './settings.ts';
import type { Queue } from './tasks.ts';
import type { Telegram } from './telegram.ts';

export type Services = { b: Database; engine: Engine; queue: Queue; ops: Operations; settings: SettingsStore; telegram: () => Telegram | null; changeTelegram: () => Promise<void>; syncIndex: (force?: boolean) => void; log: Log; localSearch: LocalChoice };
export const monthlySpending = (b: Database) => b.one<{ s: number }>('SELECT coalesce(sum(cost), 0) s FROM api_call WHERE called_at >= ?', new Date().toISOString().slice(0, 7))!.s;

const BOT_TOKEN = /^\d+:[\w-]{30,}$/;

/** Name of each setting on the page, for the log. The values stay out of it. */
const SETTINGS = { language: msg('Language of your records'), url: msg('Service address'), key: msg('Key'), model: msg('Model for reading images'), text_model: msg('Model for filing'), reasoning: msg('Reasoning'), search_model: msg('Search by meaning'), search_url: msg('Search by meaning'), search_key: msg('Search by meaning'), limit: msg('Spending limit') };

export const adminRoutes = (app: FastifyInstance, { b, engine, queue, ops, settings, telegram, changeTelegram, syncIndex, localSearch, log }: Services) => {
  // --- Categories
  const Category = z.strictObject({ name: z.string().trim().min(1).max(60), description: z.string().trim().min(1).max(500) });
  const categories = (within: string | null = null) => listCategories(b, within);
  const unique = (name: string, except = 0) => { const d = categoryByName(b, name); if (d && d.id !== except) throw new Refusal(409, 'The category “{name}” already exists.', { name }); };
  const exists = (id: number) => { const d = b.one<{ built_in: number; name: string; description: string }>('SELECT built_in, name, description FROM category WHERE id = ?', id); if (!d) throw new Refusal(404, 'Unknown category.'); return d; };
  app.get('/api/categories', async (req) => categories(ops.spaceFilter(validate(z.object({ spaces: Spaces }), req.query).spaces)));
  app.post('/api/categories', async (req, rep) => {
    const { documents, ...d } = validate(Category.extend({ documents: z.array(z.int()).default([]) }), req.body);
    unique(d.name);
    b.run('INSERT INTO category (name, description, position) SELECT ?, ?, coalesce(max(position), 0) + 1 FROM category WHERE built_in = 0', d.name, d.description);
    log.info('settings', 'Category created: {name}', { params: { name: d.name } });
    // A document deleted or read again in the meantime does not block the others.
    for (const id of documents) try { ops.correct(id, { category: d.name }); } catch (e) { if (!(e instanceof Refusal)) throw e; }
    rep.code(201);
    return categories();
  });
  /** Documents already filed elsewhere that would fit better in the described category. Nothing is moved. */
  app.post('/api/categories/candidates', async (req) => {
    const d = validate(Category, req.body);
    const ids = await searchByMeaning(b, engine, `${d.name}: ${d.description}`, 20);
    const summaries = ids.map((id) => { const { title, description, sender, category } = ops.document(id); return { id, title, description, sender, category } satisfies Summary; });
    const chosen = await chooseFor(engine, d, summaries);
    return chosen.map((id) => { const { title, sender, category, first_page } = ops.document(id); return { id, title, sender, category, first_page }; });
  });
  app.patch('/api/categories/:id', async (req) => {
    const { id } = validate(IdParams, req.params), d = validate(Category.partial(), req.body);
    const before = exists(id), { built_in } = before;
    if (d.name !== undefined) { if (built_in && categoryByName(b, d.name)?.id !== id) throw new Refusal(409, 'This category cannot be renamed.'); unique(d.name, id); }
    b.transaction(() => renameCategory(b, id, d.name ?? before.name, d.description ?? before.description));
    log.info('settings', 'Category changed: {name}', { params: { name: d.name ?? before.name } });
    return categories();
  });
  app.delete('/api/categories/:id', async (req) => {
    const { id } = validate(IdParams, req.params), { replacement } = validate(z.object({ replacement: z.string() }), req.query);
    const { built_in, name } = exists(id);
    if (built_in) throw new Refusal(409, 'This category cannot be deleted.');
    const target = ops.categoryId(replacement);
    if (target === id) throw new Refusal(400, 'Choose a different replacement category.');
    b.transaction(() => { b.run('UPDATE document SET category_id = ? WHERE category_id = ?', target, id); b.run('DELETE FROM category WHERE id = ?', id); });
    log.info('settings', 'Category deleted: {name}', { params: { name } });
    return categories();
  });

  // --- Spaces: documents kept apart, for example personal and professional ones. Categories are shared.
  const Space = z.strictObject({ name: z.string().trim().min(1).max(40) });
  const spaceList = () => listSpaces(b);
  const spaceFree = (name: string, except = 0) => { const e = b.one<{ id: number }>('SELECT id FROM space WHERE name = ?', name); if (e && e.id !== except) throw new Refusal(409, 'The space “{name}” already exists.', { name }); };
  const space = (id: number) => { const e = spaces(b).find((x) => x.id === id); if (!e) throw new Refusal(404, 'This space no longer exists.'); return e; };
  app.get('/api/spaces', async () => spaceList());
  app.post('/api/spaces', async (req, rep) => { const { name } = validate(Space, req.body); spaceFree(name); b.run('INSERT INTO space (name) VALUES (?)', name); log.info('settings', 'Space created: {name}', { params: { name } }); rep.code(201); return spaceList(); });
  app.patch('/api/spaces/:id', async (req) => { const { id } = space(validate(IdParams, req.params).id), { name } = validate(Space, req.body); spaceFree(name, id); b.run('UPDATE space SET name = ? WHERE id = ?', name, id); log.info('settings', 'Space renamed: {name}', { params: { name } }); return spaceList(); });
  /** Its documents move to `replacement`, along with the uploads in progress and the Telegram chats that pointed to it. */
  app.delete('/api/spaces/:id', async (req) => {
    const { id, built_in, name } = space(validate(IdParams, req.params).id), target = space(validate(z.object({ replacement: z.coerce.number().int() }), req.query).replacement).id;
    if (built_in) throw new Refusal(409, 'The default space cannot be deleted.');
    if (target === id) throw new Refusal(400, 'Choose a different replacement space.');
    b.transaction(() => { for (const table of ['document', 'upload', 'telegram_account']) b.run(`UPDATE ${table} SET space_id = ? WHERE space_id = ?`, target, id); b.run('DELETE FROM space WHERE id = ?', id); });
    log.info('settings', 'Space deleted: {name}', { params: { name } });
    return spaceList();
  });

  // --- AI engine
  const view = () => {
    const c = settings.read(), i = b.one<{ total: number; done: number }>('SELECT count(*) total, coalesce(sum(indexed), 0) done FROM passage')!;
    return { language: c.CARTAFOL_LANGUAGE ?? 'en' as const, url: c.OPENROUTER_URL, key: c.OPENROUTER_API_KEY ? c.OPENROUTER_API_KEY.slice(-4) : null, model: c.MODEL, text_model: c.TEXT_MODEL, reasoning: c.REASONING, search_model: c.SEARCH_MODEL, search_url: c.SEARCH_URL ?? '', search_key: c.SEARCH_URL && c.SEARCH_API_KEY ? c.SEARCH_API_KEY.slice(-4) : null, limit: c.MONTHLY_BUDGET, spent: monthlySpending(b), index: i, local_model: c.SEARCH_LOCAL_MODEL, local_models: localSearch.models().map((m) => ({ id: m.id, memory_mb: m.memoryMb, state: m.state, done: m.done, total: m.total, error: m.error && toText(new TranslatableError(m.error)) })), to_reenter: settings.unreadable() };
  };
  app.get('/api/settings', async () => view());
  app.patch('/api/settings', async (req) => {
    const model = z.string().trim().min(1, 'enter a model').max(200);
    const address = z.url({ protocol: /^https?$/, error: 'invalid address' }).transform((u) => u.replace(/\/+$/, '')), key = z.string().trim().min(1).max(500);
    const p = validate(z.strictObject({
      language: z.enum(CODES).optional(),
      url: address.optional(), key: key.optional(), model: model.optional(), text_model: z.string().trim().max(200).optional(),
      reasoning: z.enum(['none', 'low', 'medium', 'high']).optional(), search_model: model.optional(), search_url: z.literal('').or(address).optional(), search_key: key.optional(), limit: z.number().nonnegative().max(10_000).optional(),
    }), req.body);
    // Never send a saved key to a new address without it being typed again.
    if (p.url !== undefined && p.url !== settings.read().OPENROUTER_URL && !p.key && settings.read().OPENROUTER_API_KEY) throw new Refusal(400, 'Also enter the key for this new service.');
    if (p.search_url && p.search_url !== settings.read().SEARCH_URL && !p.search_key) throw new Refusal(400, 'Also enter the key for this new service.');
    settings.update({ CARTAFOL_LANGUAGE: p.language, OPENROUTER_URL: p.url, OPENROUTER_API_KEY: p.key, MODEL: p.model, TEXT_MODEL: p.text_model, REASONING: p.reasoning, SEARCH_MODEL: p.search_model, SEARCH_URL: p.search_url, SEARCH_API_KEY: p.search_url === '' ? null : p.search_key, MONTHLY_BUDGET: p.limit });
    const changes = Object.entries(p).flatMap(([k, v]) => (v === undefined ? [] : [SETTINGS[k as keyof typeof SETTINGS]]));
    if (changes.length) log.info('settings', 'Settings changed', { details: { changes: [...new Map(changes.map((m) => [m.m, m])).values()] } });
    // Before any wait: the index and the service that fills it change together.
    syncIndex();
    if (p.search_url !== undefined) await localSearch.leave();
    if (p.language) translateStart(b, p.language);
    queue.resume();
    return view();
  });
  app.post('/api/settings/index', async () => { syncIndex(true); queue.resume(); return view(); });
  /** Answers at once: the download is followed in `local_models`, and the change applies when it ends. */
  app.post('/api/settings/local-search', async (req) => {
    const { model } = validate(z.strictObject({ model: z.enum(LOCAL_IDS).optional() }), req.body ?? {});
    localSearch.choose(model ?? settings.read().SEARCH_LOCAL_MODEL);
    await Promise.resolve();
    return view();
  });
  app.delete('/api/settings/local-search', async () => { await localSearch.cancel(); return view(); });
  const testSearch = () => engine.embed(['test'], 'query').then(() => null, (e: Error) => toText(e));
  app.post('/api/settings/test-search', async () => ({ error: await testSearch() }));
  /** Reads the sample invoice with the saved settings, without keeping anything. */
  app.post('/api/settings/test', async () => {
    const start = performance.now(), before = monthlySpending(b), recordsLanguage = settings.read().CARTAFOL_LANGUAGE ?? 'en';
    try {
      const { pages } = await extract(engine, [fs.readFileSync(path.join(import.meta.dirname, 'sample.jpg'))], null, recordsLanguage);
      const { value } = await classify(engine, pages.map((p) => p.content), b.all<{ name: string; description: string }>('SELECT name, description FROM category ORDER BY position, id'), [], recordsLanguage);
      const reading = { ok: true as const, title: value.title, category: value.category, amount_read: value.fields.some((c) => c.value === '84.20' && !c.problem), date_read: value.date === '2026-03-18', seconds: (performance.now() - start) / 1000, cost: monthlySpending(b) - before };
      return { ...reading, search_error: await testSearch() };
    } catch (e) {
      if (e instanceof Error) return { ok: false as const, error: e instanceof InvalidReply ? t('The model does not follow the requested format. {detail}', { detail: errorMessage(e) }) : e instanceof EngineUnavailable ? toText(e) : t('The service refused the request. {detail}', { detail: errorMessage(e) }) };
      throw e;
    }
  });
  /** Models able to read images, to help fill in the form. */
  app.get('/api/settings/models', async () => {
    try {
      const r = await fetch(`${settings.read().OPENROUTER_URL}/models`, { signal: AbortSignal.timeout(8000) });
      const { data } = await r.json() as { data: { id: string; architecture?: { input_modalities?: string[] } }[] };
      return data.filter((m) => m.architecture?.input_modalities?.includes('image') ?? true).map((m) => m.id).sort();
    } catch { return []; }
  });

  // --- Telegram
  const accounts = () => b.all<{ id: number; name: string; linked_at: string }>('SELECT chat_id id, name, linked_at FROM telegram_account ORDER BY linked_at');
  const telegramStatus = () => { const t = telegram(); return { active: !!t, ...(t?.status() ?? { status: 'stopped' as const, bot: null }), accounts: accounts(), erase: settings.read().TELEGRAM_DELETE_PHOTOS === 'yes' }; };
  app.get('/api/telegram', async () => telegramStatus());
  app.patch('/api/telegram', async (req) => { const { erase } = validate(z.strictObject({ erase: z.boolean() }), req.body); settings.update({ TELEGRAM_DELETE_PHOTOS: erase ? 'yes' : 'no' }); log.info('telegram', erase ? 'Photos will be erased from the chat once filed' : 'Photos will stay in the chat'); return telegramStatus(); });
  app.put('/api/telegram/token', async (req) => {
    const { token } = validate(z.strictObject({ token: z.string().trim() }), req.body), c = settings.read();
    if (token && !BOT_TOKEN.test(token)) throw new Refusal(400, 'This is not a bot token. It looks like 123456:ABC-DEF…');
    if (token.split(':')[0] !== (c.TELEGRAM_TOKEN ?? '').split(':')[0] && b.one('SELECT 1 FROM telegram_page')) throw new Refusal(409, 'Photos received through Telegram are still waiting for “Done”. Finish or cancel that batch before changing bots.');
    if (token) {
      const r = await fetch(`${c.TELEGRAM_URL}/bot${token}/getMe`, { signal: AbortSignal.timeout(10_000) }).catch(() => { throw new Refusal(502, 'Telegram cannot be reached from this server.'); });
      if (r.status === 401 || r.status === 404) throw new Refusal(400, 'Telegram does not recognise this token.');
      if (!r.ok) throw new Refusal(400, 'Telegram answered with error {code}.', { code: r.status });
    }
    settings.update({ TELEGRAM_TOKEN: token });
    log.info('telegram', token ? 'Telegram bot changed' : 'Telegram bot removed');
    await changeTelegram();
    return telegramStatus();
  });
  app.post('/api/telegram/link', async () => {
    const t = telegram();
    if (!t) throw new Refusal(409, 'No bot is set up: first paste its token on the Telegram page.');
    const l = t.link();
    return { ...l, qr: await draw(l.link) };
  });
  app.delete('/api/telegram/accounts/:id', async (req) => {
    const { id } = validate(IdParams, req.params), t = telegram();
    const account = b.one<{ name: string }>('SELECT name FROM telegram_account WHERE chat_id = ?', id);
    if (!account) throw new Refusal(404, 'Unknown account.');
    if (t) await t.unlink(id); else b.run('DELETE FROM telegram_account WHERE chat_id = ?', id);
    log.info('telegram', 'Telegram account removed: {name}', { params: { name: account.name } });
    return accounts();
  });
};
