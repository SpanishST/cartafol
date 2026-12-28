/**
 * Pictures of the README: the real web interface and the real Android app, filled with made-up papers.
 * node web/test/showcase.ts: writes docs/images/cartafol-<language>-<theme>.webp. The Android emulator must be running, with the app installed: its data is erased.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, type Browser } from 'playwright-core';
import sharp from 'sharp';
import { start, tempDir, until } from '../../server/test/helpers.ts';
import { DIMENSIONS, drawing, EN, FR, reader, tiny, type Language } from './showcase-papers.ts';

// --- The phone
const APP = 'fr.cartafol.app', serial = process.env.TEST_DEVICE ?? 'emulator-5554';
const adb = (...a: string[]) => execFileSync('adb', ['-s', serial, ...a], { maxBuffer: 50e6 }), sh = (c: string) => adb('shell', c).toString();
const node = (q: RegExp) => { try { sh('uiautomator dump /sdcard/ui.xml'); } catch { return null; } const m = [...sh('cat /sdcard/ui.xml').matchAll(/<node ([^>]*)>/g)].find(([, a]) => q.test(/ text="([^"]*)"/.exec(a!)![1]!) || q.test(/content-desc="([^"]*)"/.exec(a!)![1]!)); return m ? /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[1]!)!.slice(1).map(Number) as [number, number, number, number] : null; };
const see = async (q: RegExp) => { let n: ReturnType<typeof node> = null; await until(() => (n = node(q))); return n!; };
const tap = async (q: RegExp) => { const [a, b, c, d] = await see(q); sh(`input tap ${(a + c) / 2} ${(b + d) / 2}`); await wait(500); };
const statusBar = (on: boolean) => { const demo = (c: string) => sh(`am broadcast -a com.android.systemui.demo ${c}`); sh('settings put global sysui_demo_allowed 1'); if (!on) { demo('-e command exit'); sh('settings delete global sysui_demo_allowed'); return; } demo('-e command enter'); demo('-e command clock -e hhmm 0930'); demo('-e command battery -e level 100 -e plugged false'); demo('-e command network -e wifi show -e level 4 -e fully true'); demo('-e command network -e mobile hide'); demo('-e command notifications -e visible false'); };

const OUT = path.resolve(import.meta.dirname, '../../docs/images');
const compose = async (browser: Browser, web: Buffer, phone: Buffer, dark: boolean) => {
  const p = await browser.newPage({ viewport: { width: 1600, height: 1040 }, deviceScaleFactor: 1.5 }), url = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  await p.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:transparent}.scene{position:relative;width:1600px;height:1040px;border-radius:32px;overflow:hidden;background:radial-gradient(circle at 85% 10%,#5b6ef0 0,transparent 45%),radial-gradient(circle at 5% 100%,#14206f 0,transparent 55%),#2538b8}
.web{position:absolute;left:64px;top:60px;width:1310px;border-radius:16px;overflow:hidden;box-shadow:0 30px 80px #0a103c99;background:${dark ? '#1b2422' : '#fff'}}.bar{height:40px;display:flex;gap:9px;align-items:center;padding:0 18px}.bar i{width:12px;height:12px;border-radius:50%;background:${dark ? '#46524f' : '#cfd6d4'}}.web img{display:block;width:100%}
.phone{position:absolute;right:56px;bottom:-40px;width:372px;padding:11px;border-radius:54px;background:#0b0e0d;box-shadow:0 30px 80px #060a2ccc,0 0 0 2px #3a4341}.phone img{display:block;width:100%;border-radius:44px}</style><div class="scene"><div class="web"><div class="bar"><i></i><i></i><i></i></div><img src="${url(web)}"></div><div class="phone"><img src="${url(phone)}"></div></div>`);
  const image = await p.screenshot({ omitBackground: true }); await p.close();
  return sharp(image).webp({ quality: 88 }).toBuffer();
};

const run = async (browser: Browser, l: Language) => {
  const papers = l === 'en' ? EN : FR, dir = tempDir(), sheet = await browser.newPage({ viewport: { width: 900, height: 1200 } }), images: Buffer[] = [];
  for (const p of papers) { await sheet.setContent(drawing(p)); images.push(await sheet.screenshot({ type: 'jpeg', quality: 92 })); }
  await sheet.close();
  const s = await start(dir, reader(papers, await Promise.all(images.map(tiny))), DIMENSIONS, { CARTAFOL_LANGUAGE: l, OPENROUTER_API_KEY: 'none', OPENROUTER_URL: 'http://127.0.0.1:1/v1' });
  try {
    const port = Number(new URL(await s.app.listen({ host: '127.0.0.1', port: 0 })).port), locale = l === 'en' ? 'en-GB' : 'fr-FR';
    await s.send(images); await s.idle();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5, locale }), web = await context.newPage();
    await web.goto(`http://127.0.0.1:${port}`); await web.evaluate(() => localStorage.setItem('cartafol.view', 'grid'));
    for (const i of [0, 1]) await web.locator('input[type=password]').nth(i).fill('drawer of papers');
    await web.locator('form button').last().click(); await web.locator('.tiles img').nth(9).waitFor();

    sh(`pm clear ${APP}`); sh(`cmd locale set-app-locales ${APP} --user 0 --locales ${locale}`); sh('cmd uimode night no');
    const { body } = await s.api('POST', '/api/devices/link', { address: `http://10.0.2.2:${port}` });
    sh(`am start -W -a android.intent.action.VIEW -d '${body.link}' ${APP}`);
    const first = new RegExp(papers[0]!.title.slice(0, 12)), confirm = l === 'en' ? /^Link this phone$/ : /^Relier ce téléphone$/;
    await until(async () => { if (node(first)) return true; if (node(confirm)) await tap(confirm); return false; });
    for (const dark of [false, true]) {
      await web.emulateMedia({ colorScheme: dark ? 'dark' : 'light' }); await web.reload(); await web.locator('.tiles img').nth(9).waitFor(); await web.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth)); await wait(500);
      sh(`cmd uimode night ${dark ? 'yes' : 'no'}`); await wait(2500); statusBar(true); await see(first); await wait(1000);
      fs.writeFileSync(path.join(OUT, `cartafol-${l}-${dark ? 'dark' : 'light'}.webp`), await compose(browser, await web.screenshot(), adb('exec-out', 'screencap', '-p'), dark));
      console.log(`✔ ${l}, ${dark ? 'dark' : 'light'}`);
    }
    await context.close();
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
};

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
try { for (const l of ['en', 'fr'] as const) await run(browser, l); } finally { statusBar(false); sh('cmd uimode night no'); await browser.close(); }
