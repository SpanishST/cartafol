import { once } from 'node:events';
import http from 'node:http';
import { jusqua } from './helpers.ts';

export const JETON = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi';
type Msg = { chat: number; id: number; texte: string; boutons: { text: string; callback_data: string }[]; fichier?: { nom: string; contenu: Buffer }; repondreA?: number; efface?: boolean; force?: boolean };

/** Imite l'API des bots : garde les messages comme une vraie conversation. */
export const fauxTelegram = async () => {
  const messages: Msg[] = [], appels: { methode: string; corps: any }[] = [], fichiers = new Map<string, Buffer>();
  let attente: any[] = [], n = 100, maj = 1, refus: ((methode: string, corps: any) => { error_code: number; description: string; parameters?: object } | null) = () => null;
  const boutons = (k: any) => (k?.inline_keyboard ?? []).flat();
  const serveur = http.createServer(async (req, res) => {
    const morceaux: Buffer[] = [];
    for await (const m of req) morceaux.push(m as Buffer);
    const [, prefixe, jeton, reste] = /^\/(file\/)?bot([^/]+)\/(.+)$/.exec(req.url!) ?? [];
    const dire = (code: number, v: object) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (jeton !== JETON) return dire(401, { ok: false, error_code: 401, description: 'Unauthorized' });
    if (prefixe) { const f = fichiers.get(reste!); if (!f) return dire(404, {}); res.end(f); return; }
    const methode = reste!, type = req.headers['content-type'] ?? '';
    let corps: any = {}, fichier: Msg['fichier'];
    if (type.includes('multipart')) {
      // grammY n'écrit pas de guillemets autour des noms : le FormData de Node le refuse, Telegram l'accepte.
      for (const part of Buffer.concat(morceaux).toString('latin1').split(`--${/boundary=(.+)$/.exec(type)![1]}`).slice(1, -1)) {
        const i = part.indexOf('\r\n\r\n'), entete = Buffer.from(part.slice(0, i), 'latin1').toString(), v = Buffer.from(part.slice(i + 4, -2), 'latin1');
        const cle = /name="?([^";\r]+)/.exec(entete)![1]!, nom = /filename="?([^";\r]+)/.exec(entete)?.[1];
        if (nom) fichier = { nom, contenu: v }; else { try { corps[cle] = JSON.parse(v.toString()); } catch { corps[cle] = v.toString(); } }
      }
    } else if (morceaux.length) corps = JSON.parse(Buffer.concat(morceaux).toString());
    if (methode !== 'getUpdates') appels.push({ methode, corps });
    const err = refus(methode, corps);
    if (err) return dire(err.error_code, { ok: false, ...err });
    const ok = (result: unknown) => dire(200, { ok: true, result });
    const trouver = () => messages.find((m) => m.chat === corps.chat_id && m.id === corps.message_id && !m.efface);
    // Telegram refuse ces erreurs : les reproduire évite de croire à tort qu'un message part.
    const texte = corps.text ?? corps.caption ?? '';
    if (/<(?!\/?(b|i)>)/.test(texte) || (texte.match(/<b>/g)?.length ?? 0) !== (texte.match(/<\/b>/g)?.length ?? 0)) return dire(400, { ok: false, error_code: 400, description: `Bad Request: can't parse entities: ${texte}` });
    if (texte.length > (corps.caption ? 1024 : 4096)) return dire(400, { ok: false, error_code: 400, description: 'Bad Request: message is too long' });
    if (boutons(corps.reply_markup).some((x: any) => !x.text || Buffer.byteLength(x.callback_data) > 64)) return dire(400, { ok: false, error_code: 400, description: 'Bad Request: BUTTON_DATA_INVALID' });
    switch (methode) {
      case 'getMe': return ok({ id: 123456, is_bot: true, first_name: 'Cartafol', username: 'cartafol_test_bot' });
      case 'getUpdates': {
        attente = attente.filter((u) => u.update_id >= (corps.offset ?? 0));
        const fin = Date.now() + Math.min((corps.timeout ?? 0) * 1000, 300);
        while (!attente.length && Date.now() < fin && !req.destroyed) await new Promise((r) => setTimeout(r, 5));
        return ok(attente.slice(0, 100));
      }
      case 'getFile': return fichiers.has(corps.file_id) ? ok({ file_id: corps.file_id, file_path: corps.file_id }) : dire(400, { ok: false, error_code: 400, description: 'Bad Request: invalid file_id' });
      case 'sendMessage': case 'sendDocument': {
        const m: Msg = { chat: corps.chat_id, id: ++n, texte, boutons: boutons(corps.reply_markup), ...(fichier ? { fichier } : {}), repondreA: corps.reply_parameters?.message_id, force: !!corps.reply_markup?.force_reply };
        messages.push(m);
        return ok({ message_id: m.id, date: 1, chat: { id: m.chat, type: 'private' }, text: m.texte });
      }
      case 'editMessageText': case 'editMessageCaption': case 'editMessageReplyMarkup': {
        const m = trouver();
        if (!m || (methode === 'editMessageText' && m.fichier) || (methode === 'editMessageCaption' && !m.fichier)) return dire(400, { ok: false, error_code: 400, description: 'Bad Request: message can\'t be edited' });
        if (methode !== 'editMessageReplyMarkup') m.texte = texte;
        m.boutons = boutons(corps.reply_markup);
        return ok(true);
      }
      case 'deleteMessages': for (const m of messages) if (m.chat === corps.chat_id && corps.message_ids.includes(m.id)) m.efface = true; return ok(true);
      default: return ok(true);
    }
  }).listen(0, '127.0.0.1');
  await once(serveur, 'listening');
  const pousser = (u: object) => { attente.push({ update_id: maj++, ...u }); };

  const compte = (id: number, langue?: string) => {
    const deQui = (x: number) => ({ from: { id: x, is_bot: false, first_name: `Personne ${x}`, ...(langue ? { language_code: langue } : {}) }, chat: { id: x, type: 'private', first_name: `Personne ${x}` }, date: 1 });
    const visibles = () => messages.filter((m) => m.chat === id && !m.efface);
    const deposer = (contenu: Buffer) => { const f = `f${fichiers.size}`; fichiers.set(f, contenu); return f; };
    const moi = {
      visibles, dernier: () => visibles().at(-1),
      ecrire(text: string, o: { repondreA?: number; chat?: object } = {}) {
        const c = deQui(id);
        pousser({ message: { message_id: ++n, ...c, ...(o.chat ? { chat: o.chat } : {}), text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0]!.length }] } : {}), ...(o.repondreA ? { reply_to_message: { message_id: o.repondreA, ...c } } : {}) } });
      },
      photo(contenu: Buffer) { pousser({ message: { message_id: ++n, ...deQui(id), photo: [{ file_id: 'vignette', width: 9, height: 9 }, { file_id: deposer(contenu), width: 90, height: 90, file_size: contenu.length }] } }); return n; },
      fichier(contenu: Buffer, nom: string, taille = contenu.length) { pousser({ message: { message_id: ++n, ...deQui(id), document: { file_id: deposer(contenu), file_name: nom, file_size: taille } } }); return n; },
      toucher(text: string, m = visibles().findLast((x) => x.boutons.some((k) => k.text === text))) {
        const k = m?.boutons.find((x) => x.text === text);
        if (!m || !k) throw new Error(`Bouton « ${text} » absent. Messages :\n${visibles().map((x) => `${x.texte} [${x.boutons.map((y) => y.text).join(' | ')}]`).join('\n---\n')}`);
        pousser({ callback_query: { id: String(maj), from: deQui(id).from, chat_instance: 'x', data: k.callback_data, message: { message_id: m.id, ...deQui(id), ...(m.fichier ? { document: { file_id: 'x' } } : { text: m.texte }) } } });
      },
      /** Attend un message visible qui contient ce texte. */
      async lire(motif: RegExp, apres = 0) {
        let m: Msg | undefined;
        await jusqua(() => (m = visibles().findLast((x) => x.id > apres && motif.test(x.texte)))).catch(() => { throw new Error(`Rien ne correspond à ${motif}. Messages :\n${visibles().map((x) => `${x.id} ${x.texte} [${x.boutons.map((y) => y.text).join(' | ')}]`).join('\n---\n')}`); });
        return m!;
      },
    };
    return moi;
  };
  return {
    env: { TELEGRAM_TOKEN: JETON, TELEGRAM_URL: `http://127.0.0.1:${(serveur.address() as { port: number }).port}`, TELEGRAM_WAIT_SECONDS: '0.15' },
    messages, appels, compte, refuser: (f: typeof refus) => { refus = f; }, enAttente: () => attente.length,
    fermer() { serveur.closeAllConnections(); serveur.close(); },
  };
};
