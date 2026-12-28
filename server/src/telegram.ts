import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { understandCorrection } from '@cartafol/core/correction.ts';
import { ILLEGIBLE, type Category } from '@cartafol/core/harness.ts';
import { recognize } from '@cartafol/core/images.ts';
import { EngineUnavailable, type Engine } from '@cartafol/core/engine.ts';
import { CODES, pickLanguage, isLanguage, LANGUAGE_MENU, rules } from '@cartafol/core/shared/i18n.ts';
import { toggleSpace, validSpaces } from '@cartafol/core/shared/spaces.ts';
import { formatDay } from '@cartafol/core/shared/text.ts';
import { LOCALES } from '@cartafol/core/shared/translations.ts';
import { Bot, GrammyError, HttpError, InputFile, type Context } from 'grammy';
import type { Database } from './database.ts';
import type { Config } from './config.ts';
import { spaceOrDefault, spaces, now } from './documents.ts';
import { toText, inLanguage, t, type Key, type Language } from './i18n.ts';
import { concerning, reasonOf, stackOf, type Log } from './log.ts';
import { Refusal, type Operations } from './operations.ts';
import { search, excerpt } from './search.ts';
import type { FileStore } from './storage.ts';
import type { Queue } from './tasks.ts';
import { button, spaceButtons, card, correctKeyboard, documentKeyboard, cut, documentCount, pageCount, bold, h, inRows, question, filedIn, type Keyboard } from './telegram-messages.ts';

const MAX_RECEIVED = 20 * 1024 * 1024, MAX_UPLOAD = 50 * 1024 * 1024;
const LINK_MS = 60 * 60_000;
/** The bot's commands. A language can also give them local names: both always work, whatever the language of the chat. */
const COMMANDS = { search: 'Find a document', add: 'Send a long document', recent: 'See the latest documents', review: 'Answer the questions', language: 'Change language', help: 'How the bot works' } as const satisfies Record<string, Key>;
type Command = keyof typeof COMMANDS;
const commands = () => (Object.keys(COMMANDS) as Command[]).map((c) => ({ command: rules().commands?.[c] ?? c, description: t(COMMANDS[c]) }));
const everyName = (c: Command) => [c, ...CODES.map((l) => LOCALES[l].commands?.[c]).filter((x) => x !== undefined)];
const help = () => t('Send me a photo, an album or a PDF and I will file it.\nTo find a document, write what you are looking for.\nTo correct something, reply to my message, for example “move it to Housing”.\n\n/add: send a long document in several goes\n/recent: see the latest documents\n/review: answer the pending questions\n/language: change language\n\nIf the text is small, send the photo as a file: it stays perfectly sharp.');

type Batch = { chat_id: number; upload_id: string; mode: 'auto' | 'folder'; status_message: number | null };
type Tracking = { upload_id: string; chat_id: number; messages: string; compressed: number; status_message: number | null; waiting_reason: string | null };

export const createTelegram = (c: { b: Database; store: FileStore; engine: Engine; queue: Queue; ops: Operations; config: Config & { TELEGRAM_TOKEN: string }; erase: () => boolean; language: () => Language; log: Log }) => {
  const { b, store, engine, queue, ops, config, log } = c;
  const bot = new Bot(config.TELEGRAM_TOKEN, { client: { apiRoot: config.TELEGRAM_URL } });
  let stopped = false;
  const languageOf = (chat: number): Language => { const l = b.one<{ language: string | null }>('SELECT language FROM telegram_account WHERE chat_id = ?', chat)?.language; return isLanguage(l) ? l : c.language(); };
  /** In the language of this chat. */
  const inChat = <T>(chat: number, f: () => T): T => inLanguage(languageOf(chat), f);
  const end = new AbortController();
  let status: 'connecting' | 'connected' | 'unreachable' | 'refused' = 'connecting';

  // Too many messages at once: Telegram says how many seconds to wait.
  // grammY silently tries again when the network is missing: the log must report it, once per outage.
  let outage = false;
  bot.api.config.use(async (next, method, body, signal) => {
    for (let attempt = 1; ; attempt++) {
      const r = await next(method, body, signal).catch((e: unknown) => {
        // The original message contains the address, so the token: only keep the code.
        if (!outage && !stopped && !signal?.aborted) log.warning('telegram', 'Telegram cannot be reached, retrying ({code})', { params: { code: (e instanceof HttpError && (e.error as { code?: string } | null)?.code) || '?' } });
        outage = true;
        status = 'unreachable';
        throw e;
      });
      if (outage) { outage = false; status = 'connected'; log.info('telegram', 'Telegram is answering again'); }
      const pause = r.ok ? 0 : r.parameters?.retry_after ?? 0;
      if (r.ok || r.error_code !== 429 || pause > 60 || attempt === 4 || stopped) return r;
      await wait(pause * 1000);
    }
  });

  // Long jobs: they must not block the photos that follow.
  const running = new Set<Promise<void>>();
  const inBackground = (f: () => Promise<unknown>, chat?: number) => {
    const p: Promise<void> = (async () => {
      try { await (chat === undefined ? f() : inChat(chat, f)); } catch (e) {
        if (stopped) return;
        if (chat !== undefined) await bot.api.sendMessage(chat, h(inChat(chat, () => apology(e))), { parse_mode: 'HTML' }).catch(() => {});
        if (!(e instanceof Refusal)) log.warning('telegram', 'Telegram error: {reason}', { params: reasonOf(e), details: { stack: stackOf(e) } });
      }
    })().finally(() => running.delete(p));
    running.add(p);
  };
  const apology = (e: unknown) => e instanceof Refusal ? toText(e) : e instanceof EngineUnavailable ? t('The model is not answering right now. Try again later, or use the buttons.') : t('I could not do it. Try again, the details are on the Log page of Cartafol.');

  // --- Messages
  const remember = (chat: number, message: number, role: 'document' | 'split' | 'search', target: string | number) => b.run('INSERT INTO telegram_message (chat_id, message_id, role, target) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET role = excluded.role, target = excluded.target', chat, message, role, String(target));
  const say = async (chat: number, text: string, o: { keyboard?: Keyboard; document?: number; replyTo?: number | undefined; muted?: boolean } = {}) => {
    const m = await bot.api.sendMessage(chat, text, { parse_mode: 'HTML', disable_notification: o.muted ?? false,
      ...(o.keyboard ? { reply_markup: { inline_keyboard: o.keyboard } } : {}), ...(o.replyTo ? { reply_parameters: { message_id: o.replyTo, allow_sending_without_reply: true } } : {}) });
    if (o.document !== undefined) remember(chat, m.message_id, 'document', o.document);
    return m.message_id;
  };
  const erase = async (chat: number, ids: number[]) => { for (let i = 0; i < ids.length; i += 100) await bot.api.deleteMessages(chat, ids.slice(i, i + 100)).catch(() => {}); };

  const details = (id: number) => { const d = ops.document(id); return question(d) ?? { text: card(d), keyboard: documentKeyboard(d) }; };
  const nextToReview = (except = 0) => b.one<{ id: number }>("SELECT id FROM document WHERE status = 'to_review' AND id <> ? ORDER BY id LIMIT 1", except)?.id;
  const show = (chat: number, id: number, o: { note?: string; replyTo?: number | undefined } = {}) => { const f = details(id); return say(chat, f.text + (o.note ? `\n\n${o.note}` : ''), { keyboard: f.keyboard, document: id, replyTo: o.replyTo }); };

  const sendPdf = async (chat: number, id: number) => {
    await bot.api.sendChatAction(chat, 'upload_document').catch(() => {});
    const { name, content } = await ops.pdf(id), d = ops.document(id);
    if (content.length > MAX_UPLOAD) throw new Refusal(413, 'This PDF is over 50 MB, Telegram’s limit. Open it from Cartafol.');
    const m = await bot.api.sendDocument(chat, new InputFile(content, name), { caption: card(d), parse_mode: 'HTML', reply_markup: { inline_keyboard: documentKeyboard(d, { pdf: false }) } });
    remember(chat, m.message_id, 'document', id);
  };

  const list = (lines: { id: number; title: string; detail: string; quote?: string }[]) => ({
    text: lines.map((l, i) => `${bold(`${i + 1}. ${cut(l.title, 90)}`)}\n${h(l.detail)}${l.quote ? `\n<i>${h(t('“{quote}”', { quote: l.quote }))}</i>` : ''}`).join('\n\n'),
    keyboard: inRows(lines.map((l, i) => button(t('Open {i}', { i: i + 1 }), `open:${l.id}`)), 3),
  });

  /** Searches the chosen spaces, all of them if none is. When there are several, buttons under the result let the user change. */
  const result = async (q: string, requested: number[]) => {
    const all = spaces(b), chosen = validSpaces(requested, all.map((e) => e.id));
    const { results } = await search(b, engine, log, q, { limit: 3, spaces: ops.spaceFilter(chosen) });
    const filters = all.length > 1 ? inRows([button(`${chosen.length ? '' : '✓ '}${t('All spaces')}`, 'search:0'), ...spaceButtons(all, chosen, 'search')], 3) : [];
    if (!results.length) return { chosen, text: chosen.length ? h(t('I found nothing in {spaces}.', { spaces: all.filter((e) => chosen.includes(e.id)).map((e) => e.name).join(', ') })) : t('I found nothing. Try other words.'), keyboard: filters };
    const l = list(results.map((r) => { const d = ops.document(r.document); return { id: d.id, title: d.title, detail: t('{category}, page {page}', { category: [d.category, d.space].filter(Boolean).join(', '), page: r.page }), quote: excerpt(r.excerpt, q) }; }));
    return { chosen, text: l.text, keyboard: [...l.keyboard, ...filters] };
  };
  const saveSearch = (chat: number, message: number, q: string, chosen: number[]) => remember(chat, message, 'search', JSON.stringify({ q, chosen }));
  const searchOf = (chat: number, message: number) => { const n = b.one<{ target: string }>("SELECT target FROM telegram_message WHERE chat_id = ? AND message_id = ? AND role = 'search'", chat, message)?.target; return n ? JSON.parse(n) as { q: string; chosen: number[] } : null; };
  const runSearch = async (chat: number, text: string) => {
    await bot.api.sendChatAction(chat, 'typing').catch(() => {});
    const q = text.slice(0, 500), r = await result(q, []);
    saveSearch(chat, await say(chat, r.text, { keyboard: r.keyboard }), q, r.chosen);
  };
  const latest = async (chat: number) => {
    const ids = b.all<{ id: number }>("SELECT id FROM document WHERE status <> 'reading' ORDER BY id DESC LIMIT 5");
    if (!ids.length) { await say(chat, t('No documents yet. Send me a photo.')); return; }
    const l = list(ids.map(({ id }) => { const d = ops.document(id); return { id, title: d.title, detail: [d.category, d.space, d.sender, d.date && formatDay(d.date), d.status === 'to_review' && t('to review')].filter(Boolean).join(', ') }; }));
    await say(chat, l.text, { keyboard: l.keyboard });
  };
  const review = async (chat: number, except = 0) => { const id = nextToReview(except); if (id) await show(chat, id); else await say(chat, t('Nothing to review.')); };

  const categories = () => b.all<Category & { id: number }>('SELECT id, name, description FROM category ORDER BY position, id');
  const correctInWriting = async (chat: number, id: number, sentence: string) => {
    const all = categories(), direct = all.find((d) => d.name.toLowerCase() === sentence.trim().toLowerCase());
    /** "Work" or "space Work", in English or in the language of the chat. */
    const said = sentence.trim().toLowerCase(), word = [t('Space').toLowerCase(), 'space'].find((x) => said.startsWith(`${x} `)), named = word ? said.slice(word.length + 1) : said;
    const space = direct ? undefined : spaces(b).find((e) => [said, named].includes(e.name.toLowerCase()));
    if (!direct && !space) await bot.api.sendChatAction(chat, 'typing').catch(() => {});
    const p = direct ? { category: direct.name } : space ? { space: space.id } : await understandCorrection(engine, ops.document(id), sentence.slice(0, 500), all);
    if (!p) { await say(chat, t('I did not understand the correction. Write for example “the date is 12 March 2026” or “move it to Housing”.')); return; }
    const [correction] = ops.correct(id, p);
    const f = details(id);
    await say(chat, `${correction ? t('Corrected.') : t('It was already so.')}\n\n${f.text}`, { document: id, keyboard: [...(correction ? [[button(t('Undo this correction'), `undo:${correction}`)]] : []), ...f.keyboard] });
  };

  // --- Receiving pages
  const timers = new Map<number, NodeJS.Timeout>();
  const stopTimer = (chat: number) => { clearTimeout(timers.get(chat)); timers.delete(chat); };
  const batchOf = (chat: number) => b.one<Batch>('SELECT * FROM telegram_batch WHERE chat_id = ?', chat);
  const batchPages = (chat: number) => b.all<{ message_id: number; name: string; path: string; compressed: number }>('SELECT * FROM telegram_page WHERE chat_id = ? ORDER BY message_id', chat);
  const openBatch = (chat: number, mode: Batch['mode']) => b.run("INSERT INTO telegram_batch (chat_id, upload_id, mode) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET mode = CASE WHEN mode = 'folder' THEN mode ELSE excluded.mode END", chat, crypto.randomUUID(), mode);
  const closeBatch = async (chat: number) => { const paths = batchPages(chat).map((p) => p.path); b.run('DELETE FROM telegram_batch WHERE chat_id = ?', chat); for (const x of paths) await store.remove(x); };

  /** Removes the pages that were handled. A photo that arrived in the meantime stays, in a new batch. */
  const finishBatch = async (chat: number, pages: { message_id: number; path: string }[]) => {
    b.transaction(() => {
      for (const p of pages) b.run('DELETE FROM telegram_page WHERE chat_id = ? AND message_id = ?', chat, p.message_id);
      if (b.one('SELECT 1 FROM telegram_page WHERE chat_id = ?', chat)) b.run("UPDATE telegram_batch SET upload_id = ?, mode = 'auto', status_message = NULL WHERE chat_id = ?", crypto.randomUUID(), chat);
      else b.run('DELETE FROM telegram_batch WHERE chat_id = ?', chat);
    });
    for (const p of pages) await store.remove(p.path);
  };

  /** The space where the pages will go: the last one chosen in this chat. */
  const spaceOf = (chat: number) => spaceOrDefault(b, b.one<{ space_id: number | null }>('SELECT space_id FROM telegram_account WHERE chat_id = ?', chat)?.space_id);
  /** What the counter says, and its buttons. When there are several spaces, the one of the upload is shown and changed here. */
  const counter = (chat: number, batch: Batch) => {
    const n = batchPages(chat).length, auto = batch.mode === 'auto', all = spaces(b), chosen = spaceOf(chat);
    const hint = auto ? t('Another page? Send it. Otherwise, tap “Done”.') : t('Send the next ones, then tap “Done”.');
    const to = all.length > 1 ? `\n${t('Space: {space}', { space: bold(all.find((e) => e.id === chosen)!.name) })}` : '';
    const text = (n ? `${bold(t('{n} file received|{n} files received', { n }))}\n${hint}` : t('Send your pages, in several goes if needed. I will read them when you tap “Done”.')) + to;
    const keyboard: Keyboard = auto ? [[button(t('Add a page'), 'batch:more'), button(t('Done'), 'batch:end')], [button(t('Cancel everything'), 'batch:cancel')]] : [...(n ? [[button(t('Done'), 'batch:end')], [button(t('Remove the last one'), 'batch:remove'), button(t('Cancel everything'), 'batch:cancel')]] : [[button(t('Cancel'), 'batch:cancel')]])];
    return { text, keyboard: [...(all.length > 1 ? inRows(spaceButtons(all, [chosen], 'batch:space'), 2) : []), ...keyboard] };
  };
  /** The counter stays at the bottom of the chat. Nothing is read before "Done". */
  const showCounter = async (chat: number) => {
    const batch = batchOf(chat);
    if (!batch || (batch.mode === 'auto' && !batchPages(chat).length)) return;
    const { text, keyboard } = counter(chat, batch), m = await say(chat, text, { muted: true, keyboard });
    // The batch may have left while this message was being sent: it has nothing left to offer.
    const kept = b.run('UPDATE telegram_batch SET status_message = ? WHERE chat_id = ? AND upload_id = ?', m, chat, batch.upload_id).changes;
    await erase(chat, [...(batch.status_message ? [batch.status_message] : []), ...(kept ? [] : [m])]);
  };
  const arm = (chat: number, seconds: number, f: (chat: number) => Promise<void>) => {
    stopTimer(chat);
    timers.set(chat, setTimeout(() => { timers.delete(chat); inBackground(() => f(chat), chat); }, seconds * 1000));
  };
  /** Without this message, the photos would keep waiting without anyone knowing: insist if the network is missing. */
  const ask = async (chat: number) => {
    try { await showCounter(chat); } catch (e) { if (e instanceof GrammyError) throw e; if (!stopped && !timers.has(chat)) arm(chat, 30, ask); }
  };
  /** After a short silence, asks whether there is another page. PDFs on their own are complete: they are read right away, unless a space must be chosen. */
  const schedule = (chat: number) => {
    stopTimer(chat);
    const batch = batchOf(chat);
    if (!batch || stopped) return;
    const complete = batch.mode === 'auto' && spaces(b).length === 1 && batchPages(chat).every((p) => p.path.endsWith('.pdf'));
    arm(chat, complete ? config.TELEGRAM_WAIT_SECONDS : Math.min(1, config.TELEGRAM_WAIT_SECONDS), complete ? sendBatch : ask);
  };

  const sending = new Set<number>();
  const sendBatch = async (chat: number) => {
    if (sending.has(chat)) return; // "Done" tapped twice
    sending.add(chat);
    try { await readBatch(chat); } finally { sending.delete(chat); }
    if (batchOf(chat)) schedule(chat);
  };
  const readBatch = async (chat: number) => {
    stopTimer(chat);
    const batch = batchOf(chat), pages = batchPages(chat);
    if (!batch || !pages.length) return;
    const intake = ops.receive(), refused: string[] = [];
    try {
      for (const p of pages) try { await intake.add(p.name, await store.read(p.path)); } catch (e) { if (!(e instanceof Refusal)) throw e; refused.push(toText(e)); }
      for (const r of refused) await say(chat, h(r));
      if (refused.length === pages.length) { await finishBatch(chat, pages); return; }
      const r = intake.finish(batch.upload_id, null, spaceOf(chat));
      if (r.upload) {
        const already = r.duplicates.length ? ` ${t('{n} file already known, skipped.|{n} files already known, skipped.', { n: r.duplicates.length })}` : '';
        const n = pages.length - refused.length - r.duplicates.length;
        const m = await say(chat, t('Reading your document…|Reading your {n} files…', { n: Math.max(n, 1) }) + already, { muted: true }).catch(() => null);
        // The upload is recorded for follow-up before the batch is closed: after an outage, the batch starts again and finds the same upload.
        b.run('INSERT OR IGNORE INTO telegram_upload (upload_id, chat_id, messages, compressed, status_message) VALUES (?, ?, ?, ?, ?)', r.upload, chat, JSON.stringify(pages.map((p) => p.message_id)), Number(pages.some((p) => p.compressed)), m);
      }
      await finishBatch(chat, pages);
      if (batch.status_message) await erase(chat, [batch.status_message]);
      if (r.upload) announce();
      else await alreadyReceived(chat, [...new Set(r.duplicates.map((d) => d.upload).filter((x) => x !== null))]);
    } finally { await intake.cleanUp(); }
  };
  const alreadyReceived = async (chat: number, uploads: string[]) => {
    for (const id of uploads) {
      const e = ops.uploadStatus(id);
      if (e.status !== 'done') { await say(chat, e.status === 'failed' ? h(t('I already received it, but could not read it: {error}', { error: e.error! })) : t('I already received it, it is being read.'), e.status === 'failed' ? { keyboard: failureKeyboard(id) } : {}); continue; }
      await say(chat, t('I already have it.'));
      for (const d of e.documents.slice(0, 3)) await show(chat, d.id);
    }
  };
  const failureKeyboard = (id: string): Keyboard => [[button(t('Try again'), `upload:${id}:retry`), button(t('Delete'), `upload:${id}:delete`)]];

  const download = async (file: string): Promise<Buffer> => {
    for (let attempt = 1; ; attempt++) {
      try {
        const { file_path } = await bot.api.getFile(file);
        const r = await fetch(`${config.TELEGRAM_URL}/file/bot${config.TELEGRAM_TOKEN}/${file_path}`, { signal: AbortSignal.timeout(60_000) });
        if (!r.ok) throw new Error(`download refused, code ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
      } catch (e) { if (attempt === 3 || stopped) throw e; await wait(1000 * attempt); }
    }
  };

  // --- Results to announce
  const announceOne = async (s: Tracking) => {
    const e = ops.uploadStatus(s.upload_id), chat = s.chat_id;
    if (e.status === 'reading') {
      if (e.waiting_reason && e.waiting_reason !== s.waiting_reason && s.status_message) {
        b.run('UPDATE telegram_upload SET waiting_reason = ? WHERE upload_id = ?', e.waiting_reason, s.upload_id);
        await bot.api.editMessageText(chat, s.status_message, h(t('Received and kept safe. Reading is on hold and will resume by itself: {reason}', { reason: cut(e.waiting_reason, 300) })), { parse_mode: 'HTML' }).catch(() => {});
      }
      return;
    }
    const messages = JSON.parse(s.messages) as number[];
    const erased = c.erase() && e.status === 'done', replyTo = erased ? undefined : messages[0];
    if (e.status === 'failed') await say(chat, `${bold(t('I could not read this upload.'))}\n${h(cut(e.error!, 300))}`, { keyboard: failureKeyboard(e.id), replyTo });
    else {
      const blurry = s.compressed && e.documents.some((d) => ops.document(d.id).content.some((p) => ILLEGIBLE.test(p.content)));
      const note = blurry ? t('Some passages cannot be read. For a sharper result, send the photo again as a file.') : '';
      if (e.documents.length === 1) await show(chat, e.documents[0]!.id, { note, replyTo });
      else {
        const shown = e.documents.slice(0, 20), l = inRows(shown.map((d, i) => button(t('View {i}', { i: i + 1 }), `open:${d.id}`)), 3);
        const lines = shown.map((d, i) => `${i + 1}. ${t('{title}, {pages}, in {category}', { title: h(cut(d.title, 90)), pages: pageCount(d.pages), category: bold(d.category ?? '') })}${d.status === 'to_review' ? `, ${t('to review')}` : ''}`);
        if (e.documents.length > 20) lines.push(t('and {n} more|and {n} more', { n: e.documents.length - 20 }));
        await say(chat, `${bold(t('{documents} found in your {pages}', { documents: documentCount(e.documents.length), pages: pageCount(e.pages) }))}\n${lines.join('\n')}${note ? `\n\n${note}` : ''}`,
          { replyTo, keyboard: [...l, ...(e.documents.some((d) => d.status === 'to_review') ? [[button(t('Answer the questions'), 'next:0')]] : []), [button(t('Split wrongly?'), `split:${shown[0]!.id}`)]] });
      }
    }
    b.run("UPDATE telegram_upload SET announced = 1, waiting_reason = NULL, status_message = NULL, messages = CASE WHEN ? THEN '[]' ELSE messages END WHERE upload_id = ?", Number(erased), s.upload_id);
    await erase(chat, [...(s.status_message ? [s.status_message] : []), ...(erased ? messages : [])]);
  };
  let announcing = false, again = false, reminder: NodeJS.Timeout | undefined;
  /** One run at a time. What could not be sent is tried again later. */
  const announce = () => {
    if (stopped) return;
    if (announcing) { again = true; return; }
    announcing = true;
    inBackground(async () => {
      let failed = false;
      do {
        again = false;
        for (const s of b.all<Tracking>('SELECT * FROM telegram_upload WHERE announced = 0')) {
          if (stopped) break;
          try { await inChat(s.chat_id, () => announceOne(s)); } catch (e) {
            // Blocked account or deleted chat: no point in insisting.
            if (e instanceof GrammyError && [400, 403].includes(e.error_code)) b.run('UPDATE telegram_upload SET announced = 1 WHERE upload_id = ?', s.upload_id); else failed = true;
            log.warning('telegram', 'The result could not be sent to Telegram: {reason}', { params: reasonOf(e), upload: s.upload_id, details: { stack: stackOf(e) } });
          }
        }
      } while (again && !stopped);
      announcing = false;
      clearTimeout(reminder);
      if (failed && !stopped) reminder = setTimeout(announce, 30_000);
    });
  };
  /** The result of a new reading will be announced in this chat. */
  const follow = async (chat: number, upload: string, text: string) => {
    const m = await say(chat, text, { muted: true }).catch(() => null);
    b.run('INSERT INTO telegram_upload (upload_id, chat_id, status_message) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET chat_id = excluded.chat_id, status_message = excluded.status_message, announced = 0, waiting_reason = NULL', upload, chat, m);
    announce();
  };
  const resplit = async (chat: number, upload: string, splits: number[]) => { ops.resplit(upload, splits); await follow(chat, upload, t('Filing these pages again…')); };

  // --- Linking
  const links = new Map<string, number>();
  const createLink = () => {
    for (const [code, end] of links) if (end < Date.now()) links.delete(code);
    const code = randomBytes(16).toString('base64url');
    links.set(code, Date.now() + LINK_MS);
    return { link: `https://t.me/${bot.botInfo.username}?start=${code}`, expires_at: new Date(Date.now() + LINK_MS).toISOString() };
  };
  const menu = (chat: number) => bot.api.setMyCommands(inChat(chat, commands), { scope: { type: 'chat', chat_id: chat } }).catch(() => {});

  const nameOf = (chat: number) => b.one<{ name: string }>('SELECT name FROM telegram_account WHERE chat_id = ?', chat)?.name;

  // --- Filter: nothing gets through for a group or an unknown account, not even an answer.
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type !== 'private' || ctx.from?.id !== ctx.chat.id) return;
    const chat = ctx.chat.id;
    const code = /^\/start (\S+)$/.exec(ctx.message?.text ?? '')?.[1];
    if (code && (links.get(code) ?? 0) > Date.now()) {
      links.delete(code);
      b.run('INSERT INTO telegram_account (chat_id, name, linked_at, language) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name', chat, [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' '), now(), pickLanguage(ctx.from.language_code));
      log.info('telegram', 'Telegram account linked: {name}', { params: { name: nameOf(chat) ?? '' } });
      await menu(chat);
      await inChat(chat, () => say(chat, `${bold(t('Your account is linked.'))}\n${h(help())}`));
      return;
    }
    if (b.one('SELECT 1 FROM telegram_account WHERE chat_id = ?', chat)) await concerning({ by: () => { const name = nameOf(chat); return name ? `Telegram, ${name}` : 'Telegram'; } }, () => inChat(chat, next));
  });

  // --- Photos and files
  bot.on(['message:photo', 'message:document'], async (ctx) => {
    const chat = ctx.chat.id, photo = ctx.message.photo?.at(-1), doc = ctx.message.document, f = photo ?? doc!;
    if ((f.file_size ?? 0) > MAX_RECEIVED) { await say(chat, t('This file is over 20 MB, Telegram’s limit for bots. Send it in several parts.'), { replyTo: ctx.msgId }); return; }
    stopTimer(chat);
    try {
      const content = await download(f.file_id);
      const name = doc?.file_name ?? `photo-${ctx.msgId}.jpg`, format = recognize(content);
      if (!format) { await say(chat, h(t('{name}: unsupported format. Use JPEG, PNG, WebP or PDF.', { name })), { replyTo: ctx.msgId }); return; }
      const path = `inbox/${chat}-${ctx.msgId}.${format}`;
      await store.write(path, content);
      b.transaction(() => {
        openBatch(chat, 'auto');
        b.run('INSERT OR REPLACE INTO telegram_page (chat_id, message_id, name, path, compressed) VALUES (?, ?, ?, ?, ?)', chat, ctx.msgId, name, path, Number(!!photo));
      });
    } catch (e) {
      log.warning('telegram', 'A file could not be fetched from Telegram: {reason}', { params: reasonOf(e), details: { stack: stackOf(e) } });
      await say(chat, t('I could not fetch this file. Send it again.'), { replyTo: ctx.msgId });
    } finally { schedule(chat); }
  });

  // --- Commands and text
  bot.command(['start', ...everyName('help')], (ctx) => say(ctx.chat.id, h(help())));
  bot.command(everyName('language'), (ctx) => say(ctx.chat.id, h(t('Which language should I answer in?')), { keyboard: Array.from({ length: Math.ceil(LANGUAGE_MENU.length / 3) }, (_, i) => LANGUAGE_MENU.slice(i * 3, i * 3 + 3).map((l) => button(l.name, `language:${l.code}`))) }));
  bot.command(everyName('add'), async (ctx) => { stopTimer(ctx.chat.id); openBatch(ctx.chat.id, 'folder'); await showCounter(ctx.chat.id); });
  bot.command(everyName('search'), async (ctx) => { const q = ctx.match.trim(); if (q) inBackground(() => runSearch(ctx.chat.id, q), ctx.chat.id); else await say(ctx.chat.id, t('Just write what you are looking for, for example “washing machine warranty”.')); });
  bot.command(everyName('recent'), (ctx) => latest(ctx.chat.id));
  bot.command(everyName('review'), (ctx) => review(ctx.chat.id));
  bot.on('message:text', async (ctx) => {
    const chat = ctx.chat.id, text = ctx.message.text, quoted = ctx.message.reply_to_message;
    if (text.startsWith('/')) { await say(chat, `${h(t('I do not know this command.'))}\n\n${h(help())}`); return; }
    const about = quoted && b.one<{ role: string; target: string }>('SELECT role, target FROM telegram_message WHERE chat_id = ? AND message_id = ?', chat, quoted.message_id);
    if (about?.role === 'document') inBackground(() => correctInWriting(chat, Number(about.target), text), chat);
    else if (about?.role === 'split') inBackground(async () => {
      if (!/^\D*\d+(\D+\d+)*\D*$/.test(text)) throw new Refusal(400, 'Write the first page of each document, for example “1, 4”.');
      await resplit(chat, about.target, text.match(/\d+/g)!.map(Number).filter((n) => n > 0));
    }, chat);
    else inBackground(() => runSearch(chat, text), chat);
  });
  bot.on('message', (ctx) => say(ctx.chat.id, t('I can read photos, PDFs and text. Send me a document, or write what you are looking for.')));

  // --- Buttons
  /** Replaces the content of the tapped message, whether it is a text or a PDF with a caption. */
  const replace = async (ctx: Context, text: string, keyboard: Keyboard) => {
    const o = { parse_mode: 'HTML' as const, reply_markup: { inline_keyboard: keyboard } };
    try { if (ctx.callbackQuery?.message && 'document' in ctx.callbackQuery.message) await ctx.editMessageCaption({ caption: text, ...o }); else await ctx.editMessageText(text, o); }
    catch (e) { if (!(e instanceof GrammyError && e.description.includes('not modified'))) throw e; }
  };
  const keyboardOnly = (ctx: Context, keyboard: Keyboard) => ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: keyboard } });

  bot.on('callback_query:data', async (ctx) => {
    const chat = ctx.chat!.id, message = ctx.callbackQuery.message?.message_id, [action = '', x = '', y = '', ...z] = ctx.callbackQuery.data.split(':'), id = Number(x);
    const isPdf = !!ctx.callbackQuery.message && 'document' in ctx.callbackQuery.message;
    let toast: string | undefined;
    /** After an answer: the next question about the same document, otherwise its card. */
    const refresh = async (n = id, note = '') => {
      const f = details(n), next = ops.document(n).status === 'filed' && nextToReview(n);
      if (message) remember(chat, message, 'document', n);
      await replace(ctx, f.text + note, [...(ops.document(n).status === 'filed' && isPdf ? documentKeyboard(ops.document(n), { pdf: false }) : f.keyboard), ...(next ? [[button(t('Next question'), `next:${n}`)]] : [])]);
    };
    const actions: Record<string, () => unknown> = {
      open: () => { ops.document(id); inBackground(() => sendPdf(chat, id), chat); },
      correct: () => keyboardOnly(ctx, correctKeyboard(id, ops.uploadStatus(ops.document(id).upload).pages > 1)),
      back: () => keyboardOnly(ctx, isPdf ? documentKeyboard(ops.document(id), { pdf: false }) : details(id).keyboard),
      category: async () => {
        if (!y) return keyboardOnly(ctx, [...inRows(categories().filter((d) => d.name !== ops.document(id).category).map((d) => button(d.name, `category:${id}:${d.id}`)), 2), [button(t('Cancel'), `back:${id}`)]]);
        const d = categories().find((k) => k.id === Number(y));
        if (!d) throw new Refusal(404, 'This category no longer exists.');
        ops.correct(id, { category: d.name });
        toast = t('Filed in {category}', { category: d.name });
        await refresh();
      },
      space: async () => {
        const d = ops.document(id);
        if (!y) return keyboardOnly(ctx, [...inRows(spaceButtons(spaces(b).filter((e) => e.id !== d.space_id), [], `space:${id}`), 2), [button(t('Cancel'), `back:${id}`)]]);
        ops.correct(id, { space: Number(y) });
        const n = ops.document(id);
        toast = filedIn(n.category ?? '', n.space);
        await refresh();
      },
      search: async () => {
        const saved = searchOf(chat, message ?? 0);
        if (!saved) { toast = t('Please search again, I no longer remember this one.'); return; }
        const { q, chosen } = saved, all = spaces(b).map((e) => e.id);
        const wanted = id && all.includes(id) ? toggleSpace(validSpaces(chosen, all), id, all) : [];
        // Recorded before searching: two buttons tapped quickly add up.
        saveSearch(chat, message!, q, wanted);
        inBackground(async () => {
          const r = await result(q, wanted);
          if (searchOf(chat, message!)?.chosen.join() === wanted.join()) await replace(ctx, r.text, r.keyboard);
        }, chat);
      },
      write: async () => {
        const d = ops.document(id);
        const m = await bot.api.sendMessage(chat, `${bold(cut(d.title, 120))}\n${h(t('What should I correct? For example “the date is 12 March 2026”, “the sender is Perrin Garage” or “move it to Housing”.'))}`, { parse_mode: 'HTML', reply_markup: { force_reply: true, input_field_placeholder: t('Your correction') } });
        remember(chat, m.message_id, 'document', id);
      },
      split: async () => {
        const upload = ops.document(id).upload, { pages, documents } = ops.uploadStatus(upload);
        const m = await say(chat, `${bold(t('This upload has {pages}, in {documents}.', { pages: pageCount(pages), documents: documentCount(documents.length) }))}\n${h(t('Reply to this message with the first page of each document, for example “1, 4”. You will have to redo your corrections on these documents.'))}`,
          { keyboard: [...(documents.length > 1 ? [[button(t('A single document'), `cut:${upload}:one`)]] : []), ...(documents.length < pages ? [[button(t('One document per page'), `cut:${upload}:page`)]] : [])] });
        remember(chat, m, 'split', upload);
      },
      cut: async () => { const n = ops.uploadStatus(x).pages; await resplit(chat, x, y === 'one' ? [] : Array.from({ length: n }, (_, i) => i + 1)); if (message) await erase(chat, [message]); },
      delete: async () => {
        if (y !== 'yes') return keyboardOnly(ctx, [[button(t('Delete for good'), `delete:${id}:yes`)], [button(t('Cancel'), `back:${id}`)]]);
        const { title } = ops.document(id);
        await ops.remove(id);
        await replace(ctx, h(t('Deleted: {title}', { title: cut(title, 120) })), []);
      },
      undo: async () => { const n = ops.undo(id); toast = t('Correction undone'); await refresh(n); },
      date: () => { ops.correct(id, { date: y || null }); return refresh(); },
      sender: () => { ops.correct(id, { sender: '' }); return refresh(); },
      field: () => { const c = ops.document(id).fields.find((k) => k.id === Number(y)); if (!c) throw new Refusal(404, 'This field no longer exists.'); ops.correct(id, { fields: [{ id: c.id, value: z[0] ?? c.value }] }); return refresh(); },
      confirm: () => { ops.correct(id, { verified: true }); return refresh(); },
      reclassify: async () => { const { upload } = ops.document(id); ops.reclassify(id); await follow(chat, upload, t('Trying again…')); if (message) await erase(chat, [message]); },
      next: () => review(chat, id),
      upload: async () => {
        if (y === 'retry') { ops.retryUpload(x); await follow(chat, x, t('Trying again…')); if (message) await erase(chat, [message]); }
        else { await ops.deleteUpload(x); await replace(ctx, t('Upload deleted.'), []); }
      },
      language: async () => {
        if (!isLanguage(x)) return;
        b.run('UPDATE telegram_account SET language = ? WHERE chat_id = ?', x, chat);
        await menu(chat);
        await inChat(chat, () => replace(ctx, h(help()), []));
      },
      batch: async () => {
        const batch = batchOf(chat);
        if (!batch) { toast = t('This batch has already been sent.'); return; }
        if (x === 'end') inBackground(() => sendBatch(chat), chat);
        else if (x === 'more') { stopTimer(chat); openBatch(chat, 'folder'); await showCounter(chat); }
        else if (x === 'space') {
          if (!spaces(b).some((e) => e.id === Number(y))) throw new Refusal(404, 'This space no longer exists.');
          b.run('UPDATE telegram_account SET space_id = ? WHERE chat_id = ?', Number(y), chat);
          const { text, keyboard } = counter(chat, batch);
          await replace(ctx, text, keyboard);
        }
        else if (x === 'remove') { const p = batchPages(chat).at(-1); if (p) { b.run('DELETE FROM telegram_page WHERE chat_id = ? AND message_id = ?', chat, p.message_id); await store.remove(p.path); } await showCounter(chat); }
        else { stopTimer(chat); await closeBatch(chat); await replace(ctx, t('Batch cancelled, nothing was kept.'), []); }
      },
    };
    // Messages sent before an update can have buttons that no longer exist.
    const run = actions[action] ?? (() => { toast = t('This button comes from an older version. Search for the document again.'); });
    try { await run(); } catch (e) {
      toast = cut(apology(e), 190);
      if (!(e instanceof Refusal)) log.warning('telegram', 'Telegram error: {reason}', { params: reasonOf(e), details: { stack: stackOf(e) } });
    }
    await ctx.answerCallbackQuery(toast ? { text: toast } : {}).catch(() => {});
  });

  bot.catch(({ error }) => { if (!stopped) log.warning('telegram', 'Telegram error: {reason}', { params: reasonOf(error), details: { stack: stackOf(error) } }); });

  /** Connects and keeps listening. A network outage or an old server still running does not stop it. */
  const listen = async (ready: () => void) => {
    while (!stopped) {
      try {
        await bot.init(end.signal as Parameters<typeof bot.init>[0]);
        if (stopped) return;
        status = 'connected';
        log.info('telegram', 'Connected to Telegram: @{bot}', { params: { bot: bot.botInfo.username ?? '' } });
        ready();
        for (const { chat_id } of b.all<{ chat_id: number }>('SELECT chat_id FROM telegram_account')) await menu(chat_id);
        for (const l of b.all<Batch>('SELECT * FROM telegram_batch WHERE status_message IS NULL')) schedule(l.chat_id);
        announce();
        await bot.start({ allowed_updates: ['message', 'callback_query'] });
      } catch (e) {
        if (stopped) return;
        if (e instanceof GrammyError && [401, 404].includes(e.error_code)) { status = 'refused'; log.error('telegram', 'Telegram refuses the token: check it. The bot is stopped, everything else works.'); return; }
        log.warning('telegram', 'Telegram is not answering, trying again in 10 s: {reason}', { params: reasonOf(e) });
        await wait(10_000, undefined, { ref: false });
      }
    }
  };

  let loop: Promise<void> | undefined;
  return {
    /** `onLink` receives a link on first start, when no account is linked. */
    start(onLink: (link: string) => void) {
      queue.listen(announce);
      let said = false;
      loop = listen(() => { if (!said && !b.one('SELECT 1 FROM telegram_account')) onLink(createLink().link); said = true; });
    },
    status: () => ({ status, bot: bot.isInited() ? bot.botInfo.username : null }),
    link() { if (!bot.isInited()) throw new Refusal(503, 'The bot is not connected to Telegram, see the Log page.'); return createLink(); },
    async unlink(chat: number) { stopTimer(chat); await closeBatch(chat); b.run('DELETE FROM telegram_account WHERE chat_id = ?', chat); await bot.api.deleteMyCommands({ scope: { type: 'chat', chat_id: chat } }).catch(() => {}); },
    async stop() {
      stopped = true;
      end.abort();
      for (const chat of timers.keys()) stopTimer(chat);
      clearTimeout(reminder);
      const delay = wait(5000, undefined, { ref: false });
      if (bot.isRunning()) await Promise.race([bot.stop().catch(() => {}), delay]);
      await Promise.race([Promise.allSettled([...running]), delay]);
      await Promise.race([loop, delay]);
    },
  };
};
export type Telegram = ReturnType<typeof createTelegram>;
