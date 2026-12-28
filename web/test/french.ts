/** All the screens of the web in French, and in dark mode: no English text left over, nothing overflows, no accessibility defect. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate, type Key } from '@cartafol/core/shared/i18n.ts';
import fr from '@cartafol/core/shared/locales/fr.ts';
import { chromium } from 'playwright-core';
import { fakeTelegram, TOKEN } from '../../server/test/fake-telegram.ts';
import { start, tempDir, until } from '../../server/test/helpers.ts';
import { createInspector } from './inspect.ts';
import { draw, fakeModel } from './papers.ts';

const screenshots = process.env.SCREENSHOTS;
if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
const dir = tempDir(), model = fakeModel(), tg = await fakeTelegram();
const s = await start(dir, model, 8, { TELEGRAM_URL: tg.env.TELEGRAM_URL, TELEGRAM_WAIT_SECONDS: '0.15', OPENROUTER_URL: 'http://127.0.0.1:1/v1' });
const address = await s.app.listen({ host: '127.0.0.1', port: 0 });
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
const p = await (await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'fr-FR', colorScheme: 'dark' })).newPage(), defects: string[] = [];
p.setDefaultTimeout(8000);
p.on('pageerror', (e) => defects.push(String(e)));

/** Every known English text, with its placeholders. The sample documents are in English: only Cartafol's own texts count. */
const english = Object.entries(fr.texts).filter(([key, text]) => key !== text).flatMap(([key]) => key.split('##')[0]!.split('|')).filter((x) => /\p{L}{3}/u.test(x.replace(/\{\w+\}/g, '')))
  .map((x) => new RegExp(`^${x.replace(/<\/?\w>/g, '').replace(/[.*+?^$()[\]\\|]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`));
/** The French text of a key. The screens use non-breaking spaces, which Playwright does not tell from the others. */
const t = (key: Key, params = {}) => translate('fr', key, params);
const measure = createInspector(p, defects, screenshots);
const untranslated = async () => {
  const texts = await p.evaluate(() => { const l: string[] = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!w.currentNode.parentElement?.closest('script,style,.content,.excerpt,.source,.values label')) l.push(w.currentNode.nodeValue!); for (const e of document.querySelectorAll('*')) for (const a of ['aria-label', 'placeholder', 'alt', 'title']) if (e.hasAttribute(a)) l.push(e.getAttribute(a)!); return l; });
  return [...new Set(texts.map((y) => y.replace(/[\u00a0\u202f]/g, ' ').trim()))].filter((x) => english.some((r) => r.test(x)));
};
const inspect = async (name: string) => {
  for (const x of await untranslated()) defects.push(`${name}: still in English, “${x}”`);
  await measure(`fr-${name}`);
};
const button = (name: string | RegExp) => p.getByRole('button', { name: name, exact: true }), link = (name: string | RegExp) => p.getByRole('navigation', { name: t('Main navigation') }).getByRole('link', { name: name });
const step = async (name: string, f: () => Promise<unknown>) => { await f(); console.log(`✔ ${name}`); };

try {
  const papers = await draw(browser), file = (n: number) => ({ name: `photo ${n}.jpg`, mimeType: 'image/jpeg', buffer: papers[n]! });
  await step('first password, then language of the records', async () => {
    await p.goto(address);
    await p.getByRole('heading', { name: t('Choose a password') }).waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'fr');
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(15, 21, 19)', 'the theme of the device is followed');
    await inspect('welcome');
    await p.getByLabel(t('Password'), { exact: true }).fill('drawer of papers'); await p.getByLabel(t('The same again, to check')).fill('drawer of papers');
    await button(t('Continue')).click();
    await p.getByRole('heading', { name: t('Which language should your documents be filed in?') }).waitFor();
    assert.equal(await p.getByLabel(t('Language')).inputValue(), 'fr', "the browser's language is suggested");
    await p.getByText('Logement, Santé,').waitFor();
    await inspect('records-language');
    await p.getByLabel(t('Language')).selectOption('en'); await p.getByText('Housing, Health,').waitFor(); await p.getByLabel(t('Language')).selectOption('fr'); await p.getByText('Logement, Santé,').waitFor();
    await button(t('Get started')).click();
    await p.getByText('La clé du modèle').waitFor();
    await inspect('empty');
    assert.deepEqual((await s.api('GET', '/api/categories')).body.slice(0, 2).map((d: any) => d.name), ['Logement', 'Santé']);
  });
  model.names = { Housing: 'Logement', Purchases: 'Achats', Health: 'Santé', Bank: 'Banque', Other: 'Autre' };
  await step('documents, question, document page', async () => {
    model.delay = 800;
    await p.locator('input[type=file]').first().setInputFiles([1, 2, 3, 4, 5, 6, 7].map(file));
    await p.locator('.toast').getByText('7 fichiers reçus').waitFor();
    await inspect('reading');
    model.delay = 0; await s.idle();
    await p.getByRole('heading', { name: /à vérifier$/ }).waitFor();
    await p.locator('.docs').getByText('18 mars 2026').waitFor();
    await inspect('documents');
    for (const v of ['Preview##view', 'Grid##view', 'List##view'] as const) { await button(t(v)).click(); if (v !== 'List##view') await inspect(`documents-${v.split('##')[0]}`); }
    await link(/^À vérifier/).click();
    for (let again = true; again;) {
      await p.locator('.question').waitFor();
      await inspect(`question-${await p.locator('.question h2').textContent().then((x) => x!.replace(/\W+/g, '-').slice(0, 20))}`);
      const free = p.locator('.question').getByRole('button', { name: new RegExp(`^(${t('Write the name')}|${t('Other date')})$`) });
      if (await free.count()) { await free.click(); await p.locator('.question input').fill(await p.locator('.question h2').textContent().then((x) => /date/.test(x!)) ? '2026-02-17' : 'Port Bank'); await button(t('Confirm')).click(); } else await p.locator('.question .choice').first().click();
      await p.getByText(t('Document reviewed')).waitFor();
      const next = p.getByRole('link', { name: t('Next document') });
      again = await next.count() > 0;
      if (again) { const before = p.url(); await next.click(); await p.waitForURL((u) => u.href !== before); }
    }
    await inspect('reviewed');
    await p.goto(`${address}/`);
    await p.locator('.docs').getByRole('link', { name: 'March electricity bill' }).click();
    const amount = p.getByLabel('Total amount');
    assert.equal((await amount.inputValue()).replace(/\s/g, ' '), '84,20 €');
    await amount.fill('1 084,5'); await amount.press('Enter');
    await until(async () => (await amount.inputValue()).replace(/\s/g, ' ') === '1 084,50 €');
    await button(t('Undo')).click(); await until(async () => (await amount.inputValue()).replace(/\s/g, ' ') === '84,20 €');
    await amount.fill('douze'); await amount.press('Enter'); await p.getByText('Écrivez un montant').waitFor();
    await inspect('document');
    await button(t('Pages split wrongly')).click(); await p.locator('.splits li').first().waitFor(); await inspect('split'); await p.keyboard.press('Escape');
    await button(t('Delete')).click(); await p.getByRole('dialog').waitFor(); await inspect('delete'); await p.keyboard.press('Escape');
    await button(t('Enlarge')).click(); await inspect('enlarged'); await p.keyboard.press('Escape');
  });
  await step('search, categories', async () => {
    await p.goto(`${address}/search?q=warranty`); await p.locator('.results li').first().waitFor(); await inspect('search');
    await p.goto(`${address}/search?q=zzzz&category=Santé`); await p.locator('h1').getByText(/document/).waitFor(); await inspect('search-empty');
    await p.goto(`${address}/?category=Banque&category=Achats`); await p.locator('.docs tbody a').first().waitFor(); await inspect('documents-categories');
    await p.getByRole('link', { name: t('Manage categories') }).click(); await p.getByLabel(t('Name')).fill('Car'); await p.getByLabel(t('What goes in it')).fill('Servicing, car insurance'); await button(t('Find documents that belong here')).click();
    await p.getByRole('button', { name: /^Créer/ }).waitFor(); await inspect('categories');
    await button('Modifier Logement').click(); await inspect('category-edit'); await p.getByRole('dialog').getByRole('button', { name: t('Delete') }).click(); await inspect('category-delete'); await p.keyboard.press('Escape');
  });
  await step('spaces', async () => {
    await link(t('Spaces')).click(); await p.getByLabel(t('Name')).fill('Pro'); await button(t('Create the space')).click(); await p.locator('.category-table').getByText('Pro').waitFor(); await inspect('spaces');
    await button('Modifier Pro').click(); await inspect('space-edit'); await p.getByRole('dialog').getByRole('button', { name: t('Delete') }).click(); await inspect('space-delete'); await p.keyboard.press('Escape');
    await p.goto(`${address}/?spaces=2`); await p.getByText(t('No documents here yet.')).waitFor(); await inspect('space-empty');
    await p.goto(`${address}/search?q=zzzz&spaces=2`); await p.getByText('cherchez partout').waitFor(); await inspect('space-search');
    await link(t('Documents')).click(); await p.locator('.docs tbody a').first().waitFor(); await inspect('space-list'); await p.locator('.docs tbody a').first().click(); await p.getByLabel(t('Space'), { exact: true }).waitFor(); await inspect('space-document');
  });
  await step('thirty categories', async () => {
    for (let i = 1; i <= 30; i++) {
      s.db.run('INSERT INTO category (id, name, description, position) VALUES (?, ?, ?, ?)', 100 + i, i % 7 ? `Dossier ${i}` : `Copropriété et travaux de la résidence secondaire ${i}`, 'x', 100 + i);
      s.db.run("INSERT INTO document (id, upload_id, created_at, title, category_id, status, space_id) SELECT ?, upload_id, created_at, ?, ?, 'filed', 1 FROM document ORDER BY id LIMIT 1", 1000 + i, `Papier ${i}`, 100 + i);
    }
    await p.goto(address); const filter = p.getByRole('group', { name: t('Filter by category') }), box = (name: string | RegExp) => filter.getByRole('checkbox', { name });
    await filter.getByRole('button').click(); await box(/^Dossier 30/).waitFor(); await inspect('many-categories');
    assert.deepEqual(await p.locator('a.category').evaluateAll((l) => l.filter((x) => x.scrollHeight > x.clientHeight).map((x) => x.textContent)), [], 'a long name overlaps its neighbours in the menu');
    await filter.getByRole('searchbox').fill('COPROPRIETE'); await until(async () => (await box(/./).count()) === 4);
    for (const i of [7, 14]) await box(new RegExp(`secondaire ${i} `)).check();
    await inspect('many-categories-found');
    await filter.getByRole('searchbox').fill('zzz'); await filter.getByText(t('No category has this name.')).waitFor();
    await filter.getByRole('searchbox').fill('dossier 1'); for (const i of [1, 10]) await box(new RegExp(`^Dossier ${i} `)).check();
    await p.locator('h1').getByText('4 domaines').waitFor(); assert.equal(await p.locator('.docs tbody tr').count(), 4);
    await p.keyboard.press('Escape'); await inspect('many-categories-chosen');
    await p.goto(`${address}/search?q=warranty`); await filter.getByRole('button').click(); await inspect('many-categories-search');
    s.db.run('DELETE FROM document WHERE id > 1000'); s.db.run('DELETE FROM category WHERE id > 100');
    await s.api('DELETE', '/api/spaces/2?replacement=1'); await p.goto(address);
  });
  await step('engine, language of the records', async () => {
    await button(t('Settings')).click(); await link(t('AI engine')).click(); await p.getByLabel(t('Key'), { exact: true }).fill('sk-test-1234'); await button(t('Save and test')).first().click();
    await p.getByText(t('The sample invoice was read correctly')).waitFor(); await inspect('engine');
    model.outage = 'x'; await button(t('Save and test')).first().click(); await p.getByText(/le test échoue/).waitFor(); await inspect('engine-error'); model.outage = '';
    assert.equal(await p.getByLabel(t('Titles and descriptions in')).inputValue(), 'fr');
    await p.getByLabel(t('Titles and descriptions in')).selectOption('en'); await link(/^Housing/).waitFor();
    await p.getByLabel(t('Titles and descriptions in')).selectOption('fr'); await link(/^Housing/).waitFor({ state: 'detached' });
  });
  await step('phones, Telegram, account', async () => {
    await link(t('Phones')).click(); await p.getByLabel(t('Address the phone will use')).fill('http://192.168.1.20:8080'); await button(t('Show the code')).click(); await p.getByRole('img', { name: /^Code à scanner/ }).waitFor(); await inspect('phones');
    await link('Telegram').click(); await p.getByLabel(t('Bot token')).fill('wrong'); await button(t('Check')).click(); await p.getByText(/pas un jeton de bot/).waitFor(); await inspect('telegram-error');
    await p.getByLabel(t('Bot token')).fill(TOKEN); await button(t('Check')).click(); await p.getByText('@cartafol_test_bot').waitFor(); await button(t('Show the code')).click(); await p.getByRole('img', { name: /^Code à scanner/ }).waitFor(); await inspect('telegram');
    await link(t('AI agents')).click(); await p.getByLabel(t('Agent name')).fill('Claude'); await button(t('Create access')).click(); await p.locator('.code').waitFor(); await inspect('agents');
    for (const app of ['Claude Desktop', 'Another application'] as const) { await p.getByLabel(t('Your application')).selectOption({ label: app === 'Claude Desktop' ? app : t(app) }); await inspect(`agents-${app.toLowerCase().replaceAll(' ', '-')}`); }
    await link(t('Account')).click(); await p.getByLabel(t('Current password')).fill('wrong'); await p.getByLabel(t('New password')).fill('another drawer'); await button(t('Change')).click(); await p.getByText(t('Incorrect password.')).waitFor(); await inspect('account');
    await link(t('Log')).click(); await p.getByRole('heading', { name: t('What happened') }).waitFor(); await p.locator('.events li').first().waitFor(); for (const d of await p.locator('.events summary').all()) await d.click(); await inspect('log');
    await p.goto(`${address}/documents/9999`); await p.getByRole('heading', { name: t('This document no longer exists') }).waitFor(); await inspect('missing');
    await p.goto(`${address}/nowhere`); await p.getByRole('heading', { name: t('This page does not exist') }).waitFor(); await inspect('not-found');
  });
  await step('change language, and keep it', async () => {
    await p.goto(`${address}/account`);
    await p.getByLabel(t('Interface language')).selectOption('en'); await p.getByLabel('Interface language').waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
    await p.reload(); await p.getByRole('button', { name: 'Settings', exact: true }).click(); await p.getByRole('link', { name: 'Phones' }).waitFor();
    assert.ok((await untranslated()).length > 8, 'the check does notice English');
    await button('Sign out').click(); await p.getByRole('heading', { name: 'Please sign in' }).waitFor();
    await p.getByLabel('Language').selectOption('fr'); await p.getByRole('heading', { name: t('Please sign in') }).waitFor(); await inspect('sign-in');
  });
} catch (e) { console.error(e); process.exitCode = 1; if (screenshots) await p.screenshot({ path: `${screenshots}/fr-failed.png` }); } finally {
  await browser.close(); await s.close(); tg.close(); fs.rmSync(dir, { recursive: true, force: true });
}
if (defects.length) { process.exitCode = 1; console.log(`\nDefects:\n${[...new Set(defects)].join('\n')}`); }
