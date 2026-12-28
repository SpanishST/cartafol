/**
 * Picture of the Telegram bot: the messages are those of the real bot, played against an imitation of Telegram; only the chat around them is drawn here.
 * node web/test/showcase-telegram.ts: writes docs/images/telegram-<language>-<theme>.webp
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import sharp from 'sharp';
import { fakeTelegram } from '../../server/test/fake-telegram.ts';
import { start, tempDir } from '../../server/test/helpers.ts';
import { DIMENSIONS, drawing, EN, FR, reader, tiny, type Language } from './showcase-papers.ts';

type Bubble = { mine?: true; html?: string; photo?: Buffer; file?: string; keyboard?: { text: string }[][]; time: string };
const OUT = path.resolve(import.meta.dirname, '../../docs/images'), ICON = fs.readFileSync(path.resolve(import.meta.dirname, '../public/icon.svg')).toString('base64');
const T = { en: { bot: 'bot', message: 'Message', query: 'broken washing machine', locale: 'en' }, fr: { bot: 'bot', message: 'Message', query: 'machine à laver en panne', locale: 'fr' } };

const draw = async (browser: Browser, chats: Bubble[][], l: Language, dark: boolean) => {
  const p = await browser.newPage({ viewport: { width: 1600, height: 850 }, deviceScaleFactor: 1.5 }), jpeg = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`;
  const c = dark ? { page: '#0e1621', head: '#17212b', text: '#f2f5f7', soft: '#8296a7', yours: '#182533', mine: '#2b5278', key: '#2b3a4a', link: '#7fbdf0' } : { page: '#c9dcc0', head: '#ffffff', text: '#14181b', soft: '#7c8790', yours: '#ffffff', mine: '#e6fcd4', key: '#5f8562cc', link: '#2a80c4' };
  const bubble = (b: Bubble) => `<div class="b ${b.mine ? 'mine' : ''}"><div class="t">${b.photo ? `<img src="${jpeg(b.photo)}">` : ''}${b.file ? `<div class="file"><i><svg viewBox="0 0 24 24" fill="#fff"><path d="M6 2h8l5 5v15H6z"/></svg></i><span><b>${b.file}</b><small>PDF</small></span></div>` : ''}${b.html ? `<p>${b.html.replaceAll('\n', '<br>')}</p>` : ''}<time>${b.time}</time></div>${(b.keyboard ?? []).map((r) => `<div class="k">${r.map((k) => `<span>${k.text}</span>`).join('')}</div>`).join('')}</div>`;
  await p.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:transparent;font:16.5px/1.38 "Segoe UI",Roboto,sans-serif;color:${c.text}}
.scene{position:relative;width:1600px;height:850px;border-radius:32px;overflow:hidden;display:flex;justify-content:center;gap:62px;background:radial-gradient(circle at 85% 10%,#5b6ef0 0,transparent 45%),radial-gradient(circle at 5% 100%,#14206f 0,transparent 55%),#2538b8}
.phone{width:432px;height:940px;margin-top:62px;padding:11px;border-radius:56px;background:#0b0e0d;box-shadow:0 30px 80px #060a2ccc,0 0 0 2px #3a4341}.phone:nth-child(2){margin-top:28px}
.screen{height:100%;border-radius:46px;overflow:hidden;background:${c.page};display:flex;flex-direction:column}.status{background:${c.head};padding:13px 30px 0;font-size:14px;font-weight:600}
.head{background:${c.head};display:flex;align-items:center;gap:13px;padding:9px 20px 12px;box-shadow:0 1px 3px #0003}.head svg{width:22px;flex:none}.head img{width:42px;height:42px;border-radius:50%}.head b{display:block;font-size:18px;line-height:1.2}.head small{color:${c.soft};font-size:14px}
.chat{flex:1;padding:16px 13px;display:flex;flex-direction:column;gap:11px}.b{max-width:366px;align-self:flex-start}.mine{align-self:flex-end}.t{position:relative;background:${c.yours};border-radius:17px 17px 17px 5px;padding:9px 13px 8px;box-shadow:0 1px 2px #0002}.mine .t{background:${c.mine};border-radius:17px 17px 5px 17px}
.t p{margin:0}.t p::after{content:"";display:inline-block;width:58px}.t img{display:block;width:228px;margin:-5px -9px 0;border-radius:13px}time{position:absolute;right:11px;bottom:6px;font-size:12px;color:${c.soft}}.t:has(img) time{color:#fff;background:#0007;border-radius:9px;padding:1px 7px;right:10px;bottom:14px}
.k{display:flex;gap:5px;margin-top:5px}.k span{flex:1;text-align:center;background:${c.key};color:#fff;border-radius:9px;padding:9px 6px;font-size:15px;font-weight:600;white-space:nowrap}
.file{display:flex;gap:12px;align-items:center;margin:2px 0 8px}.file i{width:44px;height:44px;border-radius:50%;background:${c.link};display:grid;place-items:center;flex:none}.file svg{width:21px}.file b{display:block;color:${c.link};line-height:1.25}.file small{color:${c.soft}}</style>
<div class="scene">${chats.map((l0) => `<div class="phone"><div class="screen"><div class="status">9:30</div><div class="head"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg><img src="data:image/svg+xml;base64,${ICON}"><span><b>Cartafol</b><small>${T[l].bot}</small></span></div><div class="chat">${l0.map(bubble).join('')}</div></div></div>`).join('')}</div>`);
  const image = await p.screenshot({ omitBackground: true }); await p.close();
  return sharp(image).webp({ quality: 88 }).toBuffer();
};

const run = async (browser: Browser, l: Language) => {
  const papers = l === 'en' ? EN : FR, dir = tempDir(), tg = await fakeTelegram(), images: Buffer[] = [];
  const sheet = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  // The two papers of the chat are photographed on a table.
  for (const [i, p] of papers.entries()) {
    await sheet.setContent(drawing(p));
    let image = await sheet.screenshot({ type: 'jpeg', quality: 92 });
    if (i === 0 || i === 2) { await sheet.setContent(`<body style="margin:0;height:1200px;overflow:hidden;background:repeating-linear-gradient(93deg,#0000 0 60px,#0001 60px 64px),linear-gradient(120deg,#a8784f,#7d5535)"><img style="width:790px;margin:70px 52px;transform:rotate(${i ? 1.6 : -2}deg);box-shadow:0 12px 40px #000a" src="data:image/jpeg;base64,${image.toString('base64')}">`); image = await sheet.screenshot({ type: 'jpeg', quality: 92 }); }
    images.push(image);
  }
  await sheet.close();
  const s = await start(dir, reader(papers, await Promise.all(images.map(tiny))), DIMENSIONS, { CARTAFOL_LANGUAGE: l, OPENROUTER_API_KEY: 'none', OPENROUTER_URL: 'http://127.0.0.1:1/v1', ...tg.env });
  try {
    await s.send(images.filter((_, i) => i !== 0 && i !== 2)); await s.idle();
    const { body } = await s.api('POST', '/api/telegram/link'), me = tg.account(7, T[l].locale);
    me.write(`/start ${(body.link as string).split('start=')[1]}`); await me.read(/./);
    const answer = (m: Awaited<ReturnType<typeof me.read>>, time: string): Bubble => ({ html: m.text, ...(m.file ? { file: m.file.name } : {}), keyboard: tg.calls.findLast((x) => (x.body.text ?? x.body.caption) === m.text)?.body.reply_markup?.inline_keyboard, time });
    const send = async (n: number, expected: RegExp) => {
      const id = me.photo(images[n]!), counter = await me.read(/./, id);
      me.tap(l === 'en' ? 'Done' : 'Terminé', counter);
      return [{ mine: true as const, photo: images[n]!, time: '9:28' }, answer(await me.read(expected, id), '9:29')];
    };
    const filed = await send(0, new RegExp(papers[0]!.title)), doubt = await send(2, new RegExp(papers[2]!.title));
    const from = me.last()!.id; me.write(T[l].query);
    const found = await me.read(new RegExp(papers[6]!.title), from), first = answer(found, '9:30');
    me.tap(found.buttons[0]!.text, found);
    const pdf = await me.read(new RegExp(papers[6]!.title), found.id);
    const chats: Bubble[][] = [filed, doubt, [{ mine: true, html: T[l].query, time: '9:30' }, first, answer(pdf, '9:30')]];
    if (process.env.VERBOSE) console.log(JSON.stringify(chats, (k, v) => (k === 'photo' ? undefined : v), 1));
    for (const dark of [false, true]) fs.writeFileSync(path.join(OUT, `telegram-${l}-${dark ? 'dark' : 'light'}.webp`), await draw(browser, chats, l, dark));
    console.log(`✔ ${l}`);
  } finally { await s.close(); tg.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
};

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
try { for (const l of ['en', 'fr'] as const) await run(browser, l); } finally { await browser.close(); }
