/**
 * Journey through the app installed in an Android emulator, against the real server and a fake model.
 * node mobile/test/emulator.ts <apk>: the emulator must be running; SCREENSHOTS=folder keeps a picture of each screen.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { pdfFromImages } from '../../core/src/pdf.ts';
import fr from '../../core/src/shared/locales/fr.ts';
import { start, tempDir, until } from '../../server/test/helpers.ts';
import { draw, fakeModel } from '../../web/test/papers.ts';

const APP = 'fr.cartafol.app', screenshots = process.env.SCREENSHOTS, apk = process.argv[2], serial = process.env.TEST_DEVICE ?? 'emulator-5554';
if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
const adb = (...a: string[]) => execFileSync('adb', ['-s', serial, ...a], { maxBuffer: 50e6 });
const sh = (c: string) => adb('shell', c).toString();
type UiNode = { text: string; label: string; className: string; x: number; y: number; top: number; bottom: number; active: boolean };
const decode = (t: string) => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[\u00a0\u202f]/g, ' ');
const screen = (): UiNode[] => {
  let xml = '';
  try { sh('uiautomator dump /sdcard/ui.xml'); xml = sh('cat /sdcard/ui.xml'); } catch { return []; }
  return [...xml.matchAll(/<node ([^>]*)>/g)].map(([, a]) => {
    const v = (k: string) => decode(new RegExp(`(?:^| )${k}="([^"]*)"`).exec(a!)?.[1] ?? ''), b = v('bounds').match(/\d+/g)!.map(Number) as [number, number, number, number];
    return { text: v('text'), label: v('content-desc'), className: v('class'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, top: b[1], bottom: b[3], active: v('enabled') === 'true' };
  });
};
const matches = (n: UiNode, q: string | RegExp) => [n.text, n.label].some((t) => t && (typeof q === 'string' ? t === q : q.test(t)));
const view = async (q: string | RegExp, ms = 15_000): Promise<UiNode> => {
  let l: UiNode[] = [];
  for (const end = Date.now() + ms; Date.now() < end; await wait(150)) { l = screen(); const n = l.find((x) => matches(x, q) && x.bottom > x.top); if (n) return n; }
  throw new Error(`Not found: ${q}\nOn screen: ${l.map((n) => n.text || n.label).filter(Boolean).join(' | ')}`);
};
const gone = async (q: string | RegExp) => { await until(() => { const l = screen(); return l.length > 0 && !l.some((n) => matches(n, q)); }); };
const tap = async (q: string | RegExp, ms?: number) => { const n = await view(q, ms); sh(`input tap ${n.x} ${n.y}`); await wait(400); };
const toggle = async (label: string) => { let n: UiNode | undefined; await until(() => (n = screen().find((x) => /Switch/.test(x.className) && matches(x, label))), 15_000); sh(`input tap ${n!.x} ${n!.y}`); await wait(400); };
const scrollDown = async (q: string | RegExp, rounds = 6) => { for (let i = 0; i < rounds; i++) { const n = screen().find((x) => matches(x, q)); if (n && n.y < 2000) return n; sh('input swipe 540 1500 540 800 300'); await wait(500); } return view(q, 1000); };
const write = async (label: string, t: string) => { let n: UiNode | undefined; await until(() => { n = screen().find((x) => /EditText/.test(x.className) && matches(x, label)); return n; }, 15_000); sh(`input tap ${n!.x} ${n!.y}`); await wait(400); sh('input keyevent KEYCODE_MOVE_END'); sh(`input keyevent ${Array(40).fill('67').join(' ')}`); sh(`input text '${t.replace(/ /g, '%s')}'`); await wait(300); };
const back = async () => { sh('input keyevent 4'); await wait(600); };
const closeKeyboard = async () => { if (/mInputShown=true/.test(sh('dumpsys input_method'))) await back(); };
const photo = async (name: string) => { if (!screenshots) return; await wait(500); fs.writeFileSync(path.join(screenshots, `${name}.png`), adb('exec-out', 'screencap', '-p')); };
const network = (on: boolean) => { sh(`cmd connectivity airplane-mode ${on ? 'disable' : 'enable'}`); };
const openLink = (l: string) => sh(`am start -W -a android.intent.action.VIEW -d '${l}' ${APP}`);
/** No text of the app left in English while it runs in another language. The words of the sample documents are ignored. */
const noEnglish = async (name: string) => {
  const own = (await s.api('GET', '/api/documents?limit=50')).body.documents.flatMap((d: any) => [d.title, d.sender, d.category]).filter(Boolean) as string[];
  const keys = Object.entries(fr.texts).filter(([key, text]) => key !== text).flatMap(([key]) => key.split('##')[0]!.split('|')).filter((x) => /\p{L}{3}/u.test(x.replace(/\{\w+\}/g, '')))
    .map((x) => new RegExp(`^${x.replace(/<\/?\w>/g, '').replace(/[.*+?^$()[\]\\|]/g, '\\  const keys = new Set(Object.entries(en.texts).filter(([fr, en]) => fr !== en).map(([fr]) => fr.split('##')[0]!));
').replace(/\{\w+\}/g, '.+')}/**
 * Journey through the app installed in an Android emulator, against the real server and a fake model.
 * node mobile/test/emulator.ts <apk>: the emulator must be running; SCREENSHOTS=folder keeps a picture of each screen.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { pdfFromImages } from '../../core/src/pdf.ts';
import fr from '../../core/src/shared/locales/fr.ts';
import { start, tempDir, until } from '../../server/test/helpers.ts';
import { draw, fakeModel } from '../../web/test/papers.ts';

const APP = 'fr.cartafol.app', screenshots = process.env.SCREENSHOTS, apk = process.argv[2], serial = process.env.TEST_DEVICE ?? 'emulator-5554';
if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
const adb = (...a: string[]) => execFileSync('adb', ['-s', serial, ...a], { maxBuffer: 50e6 });
const sh = (c: string) => adb('shell', c).toString();
type UiNode = { text: string; label: string; className: string; x: number; y: number; top: number; bottom: number; active: boolean };
const decode = (t: string) => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[\u00a0\u202f]/g, ' ');
const screen = (): UiNode[] => {
  let xml = '';
  try { sh('uiautomator dump /sdcard/ui.xml'); xml = sh('cat /sdcard/ui.xml'); } catch { return []; }
  return [...xml.matchAll(/<node ([^>]*)>/g)].map(([, a]) => {
    const v = (k: string) => decode(new RegExp(`(?:^| )${k}="([^"]*)"`).exec(a!)?.[1] ?? ''), b = v('bounds').match(/\d+/g)!.map(Number) as [number, number, number, number];
    return { text: v('text'), label: v('content-desc'), className: v('class'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, top: b[1], bottom: b[3], active: v('enabled') === 'true' };
  });
};
const matches = (n: UiNode, q: string | RegExp) => [n.text, n.label].some((t) => t && (typeof q === 'string' ? t === q : q.test(t)));
const view = async (q: string | RegExp, ms = 15_000): Promise<UiNode> => {
  let l: UiNode[] = [];
  for (const end = Date.now() + ms; Date.now() < end; await wait(150)) { l = screen(); const n = l.find((x) => matches(x, q) && x.bottom > x.top); if (n) return n; }
  throw new Error(`Not found: ${q}\nOn screen: ${l.map((n) => n.text || n.label).filter(Boolean).join(' | ')}`);
};
const gone = async (q: string | RegExp) => { await until(() => { const l = screen(); return l.length > 0 && !l.some((n) => matches(n, q)); }); };
const tap = async (q: string | RegExp, ms?: number) => { const n = await view(q, ms); sh(`input tap ${n.x} ${n.y}`); await wait(400); };
const toggle = async (label: string) => { let n: UiNode | undefined; await until(() => (n = screen().find((x) => /Switch/.test(x.className) && matches(x, label))), 15_000); sh(`input tap ${n!.x} ${n!.y}`); await wait(400); };
const scrollDown = async (q: string | RegExp, rounds = 6) => { for (let i = 0; i < rounds; i++) { const n = screen().find((x) => matches(x, q)); if (n && n.y < 2000) return n; sh('input swipe 540 1500 540 800 300'); await wait(500); } return view(q, 1000); };
const write = async (label: string, t: string) => { let n: UiNode | undefined; await until(() => { n = screen().find((x) => /EditText/.test(x.className) && matches(x, label)); return n; }, 15_000); sh(`input tap ${n!.x} ${n!.y}`); await wait(400); sh('input keyevent KEYCODE_MOVE_END'); sh(`input keyevent ${Array(40).fill('67').join(' ')}`); sh(`input text '${t.replace(/ /g, '%s')}'`); await wait(300); };
const back = async () => { sh('input keyevent 4'); await wait(600); };
const closeKeyboard = async () => { if (/mInputShown=true/.test(sh('dumpsys input_method'))) await back(); };
const photo = async (name: string) => { if (!screenshots) return; await wait(500); fs.writeFileSync(path.join(screenshots, `${name}.png`), adb('exec-out', 'screencap', '-p')); };
const network = (on: boolean) => { sh(`cmd connectivity airplane-mode ${on ? 'disable' : 'enable'}`); };
const openLink = (l: string) => sh(`am start -W -a android.intent.action.VIEW -d '${l}' ${APP}`);
/** No text of the app left in English while it runs in another language. The words of the sample documents are ignored. */
const noEnglish = async (name: string) => {
  const own = (await s.api('GET', '/api/documents?limit=50')).body.documents.flatMap((d: any) => [d.title, d.sender, d.category]).filter(Boolean) as string[];
));
  assert.deepEqual(screen().flatMap((n) => [n.text, n.label]).filter((x) => keys.some((k) => k.test(x)) && !own.includes(x)), [], name);
};
const step = async (name: string, f: () => Promise<unknown>) => { const t = Date.now(); try { await f(); console.log(`✔ ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { console.log(`✖ ${name}`); await photo('failed'); throw e; } };

const dir = tempDir(), model = fakeModel(), s = await start(dir, model, 8, { OPENROUTER_URL: 'http://127.0.0.1:1/v1' });
const port = Number(new URL(await s.app.listen({ host: '127.0.0.1', port: 0 })).port), server = `http://10.0.2.2:${port}`;
const code = async () => { const { body } = await s.api('POST', '/api/devices/link', { address: server }); return body.link as string; };
const documents = async () => (await s.api('GET', '/api/documents?limit=50')).body as { total: number; documents: any[] };

try {
  const browser = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' }), papers = await draw(browser), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'papers-'));
  await browser.close();
  sh('rm -rf /sdcard/Pictures/cartafol; mkdir -p /sdcard/Pictures/cartafol');
  for (const n of [1, 2, 3, 4, 5, 6]) { const f = path.join(tmp, `paper-${n}.jpg`); fs.writeFileSync(f, papers[n]!); adb('push', f, '/sdcard/Pictures/cartafol/'); sh(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/cartafol/paper-${n}.jpg`); await wait(1100); }
  const pdf = path.join(tmp, 'warranty.pdf'); fs.writeFileSync(pdf, await pdfFromImages([papers[6]!])); adb('push', pdf, '/sdcard/Download/warranty.pdf');
  const contract = path.join(tmp, 'contract.pdf'); fs.writeFileSync(contract, await pdfFromImages([papers[7]!])); adb('push', contract, '/sdcard/Download/contract.pdf');
  if (apk) adb('install', '-r', apk);
  sh(`pm clear ${APP}`); sh(`cmd locale set-app-locales ${APP} --user 0 --locales en-GB`); sh(`pm grant ${APP} android.permission.CAMERA`); network(true); adb('logcat', '-c');
  await s.api('POST', '/api/session', { password: 'drawer of papers' });

  await step('link by address and password', async () => {
    sh(`am start -W -n ${APP}/.MainActivity`);
    await view('Link this phone to your server', 40_000);
    await photo('link');
    await scrollDown('Link');
    await write('Server address', `10.0.2.2:${port}`); await closeKeyboard();
    await scrollDown('Link'); await write('Cartafol password', 'wrong'); await closeKeyboard();
    await tap('Link'); await view(/incorrect/i);
    await photo('link-error');
  });
  await step('link by code', async () => {
    sh(`am force-stop ${APP}`); openLink(await code());
    await view(/Link to this server/); await photo('link-url');
    await tap('Link this phone');
    await view(/No documents yet/); await photo('home-empty');
    assert.equal((await s.api('GET', '/api/devices')).body.devices.length, 1);
  });
  /** The `n` oldest photos, or the most recent one. */
  const choosePhotos = async (n: number | 'latest') => {
    await tap('Photos');
    const l = await (async () => { for (let i = 0; i < 40; i++) { const v = screen().filter((x) => /^Photo taken/.test(x.label)); if (v.length >= 6) return v; await wait(300); } throw new Error('gallery not found'); })();
    // The most recent comes first in the gallery: touch them in page order.
    for (const x of (n === 'latest' ? l.slice(0, 1) : l.slice(-n).reverse())) { sh(`input tap ${x.x} ${x.y}`); await wait(300); }
    await tap(/^(Add|Done|OK)/);
  };
  await step('offline: prepare and send', async () => {
    await choosePhotos(5);
    await view('5 pages ready'); await photo('batch-auto');
    network(false);
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`);
    await tap(/to send/, 30_000); await view('5 pages ready');
    await toggle('Split automatically'); await view('Split here'); await photo('batch-splits');
    await toggle('Split automatically'); await tap(/^Send the \d/);
    await view(/unreachable/); await photo('upload-offline');
    assert.equal((await documents()).total, 0);
    sh(`am force-stop ${APP}`);
  });
  await step('the network comes back: the pages arrive by themselves', async () => {
    sh(`am start -W -n ${APP}/.MainActivity`); await view(/^Sending|waiting to be sent/, 30_000); await photo('home-waiting');
    network(true);
    await until(async () => (await documents()).total >= 2, 60_000);
    await s.idle();
    assert.deepEqual((await documents()).documents.map((d) => d.title).sort().length, (await documents()).total);
    sh('input swipe 540 900 540 1500 200');
    await gone(/^Sending|waiting to be sent/); await photo('home');
  });
  const { documents: ds } = await documents();
  console.log(ds.map((d) => `  ${d.title} — ${d.category}, ${d.status}`).join('\n'));
  await step('send a PDF', async () => {
    const before = (await documents()).total;
    sh('input swipe 540 900 540 1600 200'); await tap('PDF');
    // Android's picker opens more or less quickly: start again if the touch missed.
    for (let i = 0; ; i++) {
      await tap(/^Show roots/, 20_000); await wait(1200); await tap(/^Downloads$/);
      try { await tap('warranty.pdf', 6000); break; } catch (e) { if (i === 2) throw e; }
    }
    await view(/found in/, 30_000); await photo('upload-done');
    assert.equal((await documents()).total, before + 1);
    await tap('See my documents');
  });
  await step('search', async () => {
    await tap('What are you looking for?'); await write('Search', 'electricity'); sh('input keyevent 66');
    await view(/^\d+ documents?$/); await closeKeyboard(); await photo('search');
  });
  const power = ds.find((d) => /lectricit/i.test(d.title))!;
  await step('open, see the passage, zoom', async () => {
    await tap(power.title); await view('Read'); await photo('document');
    await tap('Read'); await view('Text'); await wait(1200); await photo('reading');
    sh('input tap 540 1000; input tap 540 1000'); await wait(900); await photo('reading-zoom');
    await tap('Text'); await wait(500); await photo('content'); await back();
    const c = (await s.api('GET', `/api/documents/${power.id}`)).body.fields[0];
    const key = c.key[0].toUpperCase() + c.key.slice(1);
    await scrollDown(key); await tap(key); await view('Text'); await wait(700); await photo('quote'); await back();
  });
  await step('correct, then undo', async () => {
    await tap('Correct'); await view('Filed in'); await photo('correct');
    await write('Title', 'Corrected title'); await closeKeyboard(); await tap('Save');
    await view('Corrected.'); await until(async () => (await s.api('GET', `/api/documents/${power.id}`)).body.title === 'Corrected title');
    await photo('corrected'); await tap('Undo');
    await until(async () => (await s.api('GET', `/api/documents/${power.id}`)).body.title === power.title);
  });
  await step('share the PDF', async () => { await tap('Share'); await view(/\.pdf|Quick Share|Sharing/i, 20_000); await wait(800); await photo('shared'); await back(); await view('Correct'); });
  await step('offline: read an opened document again', async () => {
    sh(`am force-stop ${APP}`); network(false); sh(`am start -W -n ${APP}/.MainActivity`);
    await view(/^Offline/, 30_000); await photo('home-offline');
    await scrollDown(power.title); await tap(power.title); await view(/copy kept/); await photo('document-offline');
    await tap('Read'); await view('Text'); await wait(1000); await photo('reading-offline');
    assert.ok(!screen().some((n) => /is not on this phone/.test(n.text)));
    network(true); await back(); await back();
  });
  await step('several spaces: choose, search, move', async () => {
    assert.ok(!screen().some((n) => /space/i.test(n.text)));
    const pro = (await s.api('POST', '/api/spaces', { name: 'Pro' })).body.find((e: any) => e.name === 'Pro').id;
    const within = async (e: number) => (await s.api('GET', `/api/documents?spaces=${e}`)).body;
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`); await view('Latest documents', 30_000);
    await choosePhotos('latest'); await view('1 page ready'); await view('Default'); await tap('Pro'); await photo('space-batch');
    // The choice holds offline and after closing the app.
    network(false); await tap(/^Send the page/); await view(/unreachable/); sh(`am force-stop ${APP}`); network(true);
    sh(`am start -W -n ${APP}/.MainActivity`);
    await until(async () => (await within(pro)).total === 1, 60_000);
    await s.idle();
    // A PDF is sent without a preparation screen: the app asks for the space first, and giving up sends nothing.
    const choosePdf = async () => {
      sh('input swipe 540 900 540 1600 200'); await tap('PDF');
      for (let i = 0; ; i++) {
        await tap(/^Show roots/, 20_000); await wait(1200); await tap(/^Downloads$/);
        try { await tap('contract.pdf', 6000); break; } catch (e) { if (i === 2) throw e; }
      }
      await view('Which space?', 20_000);
    };
    await choosePdf(); await photo('space-pdf'); await tap('Cancel'); await gone('Which space?');
    assert.equal((await within(pro)).total, 1);
    await choosePdf(); await tap('Pro'); await view(/found in/, 30_000); await photo('space-sent');
    assert.equal((await within(pro)).total, 2);
    await tap('See my documents');
    await tap('What are you looking for?'); await closeKeyboard(); await view('All spaces');
    await tap('Pro'); await view('2 documents'); await photo('space-search');
    await tap('Default'); await view(`${(await within(1)).total} documents`); await tap('Pro'); await view('2 documents');
    const d = (await within(pro)).documents[0]; await tap(d.title); await tap('Correct'); await scrollDown('Space'); await scrollDown('Default'); await photo('space-correct'); await tap('Default'); await tap('Save');
    await until(async () => (await within(pro)).total === 1);
    await back(); await back(); await view('Latest documents');
  });
  const doubt = (await documents()).documents.find((d) => d.status === 'to_review');
  if (doubt) await step('answer a doubt', async () => { sh('input swipe 540 800 540 1700 200'); await tap(/to review$/, 30_000); await view('Correct'); await photo('doubt'); });
  await step('phone removed from the server', async () => {
    const [a] = (await s.api('GET', '/api/devices')).body.devices;
    await s.api('DELETE', `/api/devices/${a.id}`);
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`);
    await view('Link this phone to your server', 30_000);
    openLink(await code()); await view('Link this phone'); await photo('link-again'); await tap('Cancel');
  });
  await step('switch to French, screen by screen', async () => {
    openLink(await code()); await tap('Link this phone'); await tap('Settings'); await photo('settings');
    await tap('English'); await view('Cancel'); await photo('languages'); await tap('Français'); await view('Réglages'); await photo('fr-settings'); await back();
    // The home screen was already open behind: it must change too, without losing its place.
    await view('Derniers documents'); await noEnglish('home'); await photo('fr-home');
    await tap('Photos'); await back(); await tap('Que cherchez-vous ?'); await closeKeyboard(); await view('Tous les espaces'); await view(/^\d+ documents?$/); await noEnglish('search'); await photo('fr-search'); await back();
    await scrollDown(power.title); await tap(power.title); await view('Lire'); await view('18 mars 2026'); await noEnglish('document'); await photo('fr-document');
    await tap('Corriger'); await view('Rangé dans'); await view('18/03/2026'); await noEnglish('correct'); await photo('fr-edit'); await back(); await back();
    if (doubt) { sh('input swipe 540 800 540 1700 200'); await tap(/à vérifier$/, 30_000); await view('Corriger'); await noEnglish('doubt'); await photo('fr-doubt'); await back(); }
    // The choice holds after a restart.
    sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.MainActivity`); await view('Derniers documents', 30_000);
    await tap('Réglages'); await tap('Français'); await view('Annuler'); await tap('English'); await view('Settings');
  });
  await step('unlink from the settings', async () => {
    await tap('Unlink this phone'); await tap(/^UNLINK$/i); await view('Link this phone to your server');
    assert.equal((await s.api('GET', '/api/devices')).body.devices.length, 0);
  });
  const crashes = adb('logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E', 'ReactNativeJS:W').toString().split('\n').filter((l) => l && !l.startsWith('---'));
  assert.deepEqual(crashes, [], 'errors of the app');
  console.log('All passed.');
} finally { network(true); await s.app.close(); }
