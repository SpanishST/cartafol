/** The screens of the web in each translated language except French, which french.ts covers: no text left in English, nothing overflows. "node web/test/languages.ts de es" to pick some. */
import fs from 'node:fs';
import { CODES, LANGUAGES, translate, type Key, type Language } from '@cartafol/core/shared/i18n.ts';
import { TEXTS } from '@cartafol/core/shared/texts.ts';
import { LOCALES } from '@cartafol/core/shared/translations.ts';
import { chromium, type Browser } from 'playwright-core';
import { fakeTelegram } from '../../server/test/fake-telegram.ts';
import { start, tempDir, until } from '../../server/test/helpers.ts';
import { createInspector } from './inspect.ts';
import { draw, fakeModel } from './papers.ts';

const screenshots = process.env.SCREENSHOTS;
if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
const net = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ').trim();
const pattern = (x: string) => new RegExp(`^${x.replace(/<\/?\w>/g, '').replace(/[.*+?^$()[\]\\|]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`);
const forms = (texts: string[]) => texts.flatMap((x) => x.split('##')[0]!.split(/(?<=\S)\|(?=\S)/)).map(net);

const visit = async (browser: Browser, papers: Awaited<ReturnType<typeof draw>>, l: Language) => {
  const dir = tempDir(), model = fakeModel(), tg = await fakeTelegram(), defects: string[] = [];
  const s = await start(dir, model, 8, { TELEGRAM_URL: tg.env.TELEGRAM_URL, OPENROUTER_URL: 'http://127.0.0.1:1/v1' }), address = await s.app.listen({ host: '127.0.0.1', port: 0 });
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: LANGUAGES[l].locale })).newPage(), t = (c: Key, n?: object) => net(translate(l, c, n as never));
  p.setDefaultTimeout(15_000); p.on('pageerror', (e) => defects.push(String(e)));
  // A text was forgotten if it is known in English, and is not also a text of this language.
  const ownTexts = new Set(forms(Object.values<string>(LOCALES[l].texts))), elsewhere = forms([...TEXTS]).filter((x) => !ownTexts.has(x) && /\p{L}{3}/u.test(x.replace(/\{\w+\}/g, ''))).map(pattern), patterns = [...ownTexts].map(pattern);
  const measure = createInspector(p, defects, screenshots), button = (c: Key) => p.getByRole('button', { name: t(c), exact: true });
  const view = async (name: string) => {
    const texts = await p.evaluate(() => { const r: string[] = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!w.currentNode.parentElement?.closest('script,style,.content,.excerpt,.source,.values label,option')) r.push(w.currentNode.nodeValue!); for (const e of document.querySelectorAll('*')) for (const a of ['aria-label', 'placeholder', 'alt', 'title']) if (e.hasAttribute(a)) r.push(e.getAttribute(a)!); return r; });
    for (const x of new Set(texts.map(net))) if (x && elsewhere.some((r) => r.test(x)) && !patterns.some((r) => r.test(x))) defects.push(`${l} ${name}: not translated, “${x}”`);
    await measure(`${l}-${name}`);
  };
  try {
    await p.goto(address); await p.getByRole('heading', { name: t('Choose a password') }).waitFor(); await view('01-password');
    await p.getByLabel(t('Password'), { exact: true }).fill('a drawer of papers'); await p.getByLabel(t('The same again, to check')).fill('a drawer of papers'); await button('Continue').click();
    await p.getByRole('heading', { name: t('Which language should your documents be filed in?') }).waitFor(); await p.getByText(LOCALES[l].writing.title).waitFor(); await view('02-language');
    await button('Get started').click(); await p.getByText(t('No documents yet. Add a photo or a PDF, or drop your files anywhere on this page.')).waitFor(); await view('03-empty');
    model.names = Object.fromEntries(LOCALES.en.start.categories.map(([name], i) => [name, LOCALES[l].start.categories[i]![0]]));
    await s.api('POST', '/api/spaces', { name: 'B2' }); await p.reload(); await p.getByRole('heading', { level: 1 }).waitFor(); await p.waitForLoadState('networkidle');
    await p.locator('input[type=file]').first().setInputFiles([1, 2, 3, 4, 5, 6, 7].map((n) => ({ name: `photo ${n}.jpg`, mimeType: 'image/jpeg', buffer: papers[n]! })));
    await p.getByRole('dialog').waitFor(); await view('04-which-space'); await p.getByRole('dialog').getByRole('button', { name: LOCALES[l].start.space }).click();
    await until(() => s.db.one('SELECT 1 FROM upload')); await s.idle(); await p.goto(address); await p.locator('.docs tbody a').first().waitFor(); await view('05-documents');
    await p.goto(`${address}/review`); await p.locator('.question').waitFor(); await view('06-question');
    await p.goto(`${address}/documents/1`); await p.locator('.values').waitFor(); await view('07-document');
    await button('Pages split wrongly').click(); await p.locator('.splits li').first().waitFor(); await view('08-split'); await p.keyboard.press('Escape');
    await button('Delete').click(); await p.getByRole('dialog').waitFor(); await view('09-delete'); await p.keyboard.press('Escape');
    await p.goto(`${address}/search?q=warranty`); await p.locator('.results li').first().waitFor(); await view('10-search');
    for (const [name, path, title] of [['11-categories', 'categories', 'Categories'], ['12-spaces', 'spaces', 'Spaces'], ['13-engine', 'engine', 'Who reads your documents?'], ['14-phones', 'phones', 'Link a phone'], ['15-telegram', 'telegram', 'Use Cartafol from Telegram'], ['16-agents', 'agents', 'Link an AI agent'], ['17-account', 'account', 'Account'], ['20-log', 'log', 'Log'], ['18-not-found', 'nowhere', 'This page does not exist']] as [string, string, Key][]) {
      await p.goto(`${address}/${path}`); await p.getByRole('heading', { name: t(title), exact: true }).first().waitFor(); await p.waitForLoadState('networkidle'); await view(name);
      if (path === 'log') { for (const d of await p.locator('.events summary').all()) await d.click(); await view(`${name}-details`); }
      if (path === 'engine') { await p.getByLabel(t('Service'), { exact: true }).selectOption('local'); await button('Install and test').waitFor(); await view(`${name}-local`); }
    }
    await p.goto(`${address}/agents`); await p.getByLabel(t('Agent name')).fill('Claude'); await button('Create access').click(); await p.locator('.code').waitFor(); await p.getByLabel(t('Your application')).selectOption('Claude Desktop'); await view('19-agent-access');
    console.log(`✔ ${LANGUAGES[l].name}`);
  } catch (e) { defects.push(`${l}: ${e}`); if (screenshots) await p.screenshot({ path: `${screenshots}/${l}-failed.png` }); } finally { await p.context().close(); await s.close(); tg.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  return defects;
};

const chosen = process.argv.slice(2), browser = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
const papers = await draw(browser), todo = CODES.filter((l) => (chosen.length ? chosen.includes(l) : l !== 'en' && l !== 'fr')), defects: string[] = [];
// Four languages at a time: enough to go fast, without choking the machine when there are twenty of them.
await Promise.all(Array.from({ length: 4 }, async () => { for (let l = todo.shift(); l; l = todo.shift()) defects.push(...await visit(browser, papers, l)); }));
await browser.close();
if (defects.length) { process.exitCode = 1; console.log(`\nDefects:\n${[...new Set(defects)].join('\n')}`); }
