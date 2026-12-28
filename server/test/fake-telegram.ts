import { once } from 'node:events';
import http from 'node:http';
import { until } from './helpers.ts';

export const TOKEN = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi';
type Msg = { chat: number; id: number; text: string; buttons: { text: string; callback_data: string }[]; file?: { name: string; content: Buffer }; replyTo?: number; erased?: boolean; force?: boolean };

/** Imitates the bot API: keeps the messages like a real chat. */
export const fakeTelegram = async () => {
  const messages: Msg[] = [], calls: { method: string; body: any }[] = [], files = new Map<string, Buffer>();
  let queue: any[] = [], n = 100, updateId = 1, refusal: ((method: string, body: any) => { error_code: number; description: string; parameters?: object } | null) = () => null;
  const buttons = (k: any) => (k?.inline_keyboard ?? []).flat();
  const server = http.createServer(async (req, res) => {
    const pieces: Buffer[] = [];
    for await (const m of req) pieces.push(m as Buffer);
    const [, prefix, token, rest] = /^\/(file\/)?bot([^/]+)\/(.+)$/.exec(req.url!) ?? [];
    const say = (code: number, v: object) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (token !== TOKEN) return say(401, { ok: false, error_code: 401, description: 'Unauthorized' });
    if (prefix) { const f = files.get(rest!); if (!f) return say(404, {}); res.end(f); return; }
    const method = rest!, type = req.headers['content-type'] ?? '';
    let body: any = {}, file: Msg['file'];
    if (type.includes('multipart')) {
      // grammY does not put quotes around names: Node's FormData refuses that, Telegram accepts it.
      for (const part of Buffer.concat(pieces).toString('latin1').split(`--${/boundary=(.+)$/.exec(type)![1]}`).slice(1, -1)) {
        const i = part.indexOf('\r\n\r\n'), header = Buffer.from(part.slice(0, i), 'latin1').toString(), v = Buffer.from(part.slice(i + 4, -2), 'latin1');
        const key = /name="?([^";\r]+)/.exec(header)![1]!, name = /filename="?([^";\r]+)/.exec(header)?.[1];
        if (name) file = { name, content: v }; else { try { body[key] = JSON.parse(v.toString()); } catch { body[key] = v.toString(); } }
      }
    } else if (pieces.length) body = JSON.parse(Buffer.concat(pieces).toString());
    if (method !== 'getUpdates') calls.push({ method, body });
    const err = refusal(method, body);
    if (err) return say(err.error_code, { ok: false, ...err });
    const ok = (result: unknown) => say(200, { ok: true, result });
    const find = () => messages.find((m) => m.chat === body.chat_id && m.id === body.message_id && !m.erased);
    // Telegram refuses these mistakes: reproducing them avoids wrongly believing that a message is sent.
    const text = body.text ?? body.caption ?? '';
    if (/<(?!\/?(b|i)>)/.test(text) || (text.match(/<b>/g)?.length ?? 0) !== (text.match(/<\/b>/g)?.length ?? 0)) return say(400, { ok: false, error_code: 400, description: `Bad Request: can't parse entities: ${text}` });
    if (text.length > (body.caption ? 1024 : 4096)) return say(400, { ok: false, error_code: 400, description: 'Bad Request: message is too long' });
    if (buttons(body.reply_markup).some((x: any) => !x.text || Buffer.byteLength(x.callback_data) > 64)) return say(400, { ok: false, error_code: 400, description: 'Bad Request: BUTTON_DATA_INVALID' });
    switch (method) {
      case 'getMe': return ok({ id: 123456, is_bot: true, first_name: 'Cartafol', username: 'cartafol_test_bot' });
      case 'getUpdates': {
        queue = queue.filter((u) => u.update_id >= (body.offset ?? 0));
        const end = Date.now() + Math.min((body.timeout ?? 0) * 1000, 300);
        while (!queue.length && Date.now() < end && !req.destroyed) await new Promise((r) => setTimeout(r, 5));
        return ok(queue.slice(0, 100));
      }
      case 'getFile': return files.has(body.file_id) ? ok({ file_id: body.file_id, file_path: body.file_id }) : say(400, { ok: false, error_code: 400, description: 'Bad Request: invalid file_id' });
      case 'sendMessage': case 'sendDocument': {
        const m: Msg = { chat: body.chat_id, id: ++n, text, buttons: buttons(body.reply_markup), ...(file ? { file } : {}), replyTo: body.reply_parameters?.message_id, force: !!body.reply_markup?.force_reply };
        messages.push(m);
        return ok({ message_id: m.id, date: 1, chat: { id: m.chat, type: 'private' }, text: m.text });
      }
      case 'editMessageText': case 'editMessageCaption': case 'editMessageReplyMarkup': {
        const m = find();
        if (!m || (method === 'editMessageText' && m.file) || (method === 'editMessageCaption' && !m.file)) return say(400, { ok: false, error_code: 400, description: 'Bad Request: message can\'t be edited' });
        if (method !== 'editMessageReplyMarkup') m.text = text;
        m.buttons = buttons(body.reply_markup);
        return ok(true);
      }
      case 'deleteMessages': for (const m of messages) if (m.chat === body.chat_id && body.message_ids.includes(m.id)) m.erased = true; return ok(true);
      default: return ok(true);
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const push = (u: object) => { queue.push({ update_id: updateId++, ...u }); };

  const account = (id: number, language?: string) => {
    const sender = (x: number) => ({ from: { id: x, is_bot: false, first_name: `Person ${x}`, ...(language ? { language_code: language } : {}) }, chat: { id: x, type: 'private', first_name: `Person ${x}` }, date: 1 });
    const visible = () => messages.filter((m) => m.chat === id && !m.erased);
    const store = (content: Buffer) => { const f = `f${files.size}`; files.set(f, content); return f; };
    const me = {
      visible, last: () => visible().at(-1),
      write(text: string, o: { replyTo?: number; chat?: object } = {}) {
        const c = sender(id);
        push({ message: { message_id: ++n, ...c, ...(o.chat ? { chat: o.chat } : {}), text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0]!.length }] } : {}), ...(o.replyTo ? { reply_to_message: { message_id: o.replyTo, ...c } } : {}) } });
      },
      photo(content: Buffer) { push({ message: { message_id: ++n, ...sender(id), photo: [{ file_id: 'thumbnail', width: 9, height: 9 }, { file_id: store(content), width: 90, height: 90, file_size: content.length }] } }); return n; },
      file(content: Buffer, name: string, size = content.length) { push({ message: { message_id: ++n, ...sender(id), document: { file_id: store(content), file_name: name, file_size: size } } }); return n; },
      tap(text: string, m = visible().findLast((x) => x.buttons.some((k) => k.text === text))) {
        const k = m?.buttons.find((x) => x.text === text);
        if (!m || !k) throw new Error(`No button "${text}". Messages:\n${visible().map((x) => `${x.text} [${x.buttons.map((y) => y.text).join(' | ')}]`).join('\n---\n')}`);
        push({ callback_query: { id: String(updateId), from: sender(id).from, chat_instance: 'x', data: k.callback_data, message: { message_id: m.id, ...sender(id), ...(m.file ? { document: { file_id: 'x' } } : { text: m.text }) } } });
      },
      /** Waits for a visible message that contains this text. */
      async read(pattern: RegExp, after = 0) {
        let m: Msg | undefined;
        await until(() => (m = visible().findLast((x) => x.id > after && pattern.test(x.text)))).catch(() => { throw new Error(`Nothing matches ${pattern}. Messages:\n${visible().map((x) => `${x.id} ${x.text} [${x.buttons.map((y) => y.text).join(' | ')}]`).join('\n---\n')}`); });
        return m!;
      },
    };
    return me;
  };
  return {
    env: { TELEGRAM_TOKEN: TOKEN, TELEGRAM_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`, TELEGRAM_WAIT_SECONDS: '0.15' },
    messages, calls, account, refuse: (f: typeof refusal) => { refusal = f; }, pending: () => queue.length,
    close() { server.closeAllConnections(); server.close(); },
  };
};
