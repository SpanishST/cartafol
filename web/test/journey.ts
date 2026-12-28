/**
 * Full journeys in a real browser, against the real server and a fake model.
 * "npm run test:web"; SCREENSHOTS=folder keeps a picture of each screen, TEST_BROWSER picks chrome or msedge.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pdfFromImages } from '@cartafol/core/pdf.ts';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { chromium, type Page } from 'playwright-core';
import { fakeTelegram, TOKEN } from '../../server/test/fake-telegram.ts';
import { fakeModelSite } from '../../server/test/fake-model.ts';
import { addOldPapers, start, tempDir, until } from '../../server/test/helpers.ts';
import { createInspector } from './inspect.ts';
import { draw, fakeModel } from './papers.ts';

const screenshots = process.env.SCREENSHOTS;
if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
const dir = tempDir(), model = fakeModel(), tg = await fakeTelegram();
const hub = await fakeModelSite();
const s = await start(dir, model, 8, { ...hub.env, TELEGRAM_URL: tg.env.TELEGRAM_URL, TELEGRAM_WAIT_SECONDS: '0.15', OPENROUTER_URL: 'http://127.0.0.1:1/v1' }, undefined, hub.localSearch);
const address = await s.app.listen({ host: '127.0.0.1', port: 0 });
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'en-GB' });
const p = await context.newPage(), alerts: string[] = [], defects: string[] = [];
p.setDefaultTimeout(8000);
const follow = (x: Page) => { x.on('pageerror', (e) => alerts.push(String(e))); x.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/status of 4\d\d/.test(m.text())) alerts.push(m.text()); }); };
follow(p);

const inspect = createInspector(p, defects, screenshots);
const button = (name: string | RegExp) => p.getByRole('button', { name: name, exact: true });
const toast = (t: string | RegExp) => p.locator('.toast').getByText(t).waitFor();
const step = async (name: string, f: () => Promise<unknown>) => { const t = performance.now(); try { await f(); console.log(`✔ ${name} (${Math.round(performance.now() - t)} ms)`); } catch (e) { console.log(`✖ ${name}`); if (screenshots) await p.screenshot({ path: path.join(screenshots, 'failure.png') }); throw e; } };

try {
  const papers = await draw(browser), file = (n: number) => ({ name: `photo ${n}.jpg`, mimeType: 'image/jpeg', buffer: papers[n]! });

  await step('create the password', async () => {
    await p.goto(address);
    await p.getByRole('heading', { name: 'Choose a password' }).waitFor();
    await inspect('welcome');
    await p.getByLabel('Password', { exact: true }).fill('drawer of papers');
    await p.getByLabel('The same again, to check').fill('something else');
    await button('Continue').click();
    await p.getByText('The two passwords are different.').waitFor();
    await p.getByLabel('The same again, to check').fill('drawer of papers');
    await button('Continue').click();
    const question = p.getByRole('heading', { name: 'Which language should your documents be filed in?' });
    await question.waitFor();
    // Closing or reloading the page does not skip the question.
    await p.reload(); await question.waitFor();
    assert.equal(await p.getByLabel('Language').inputValue(), 'en');
    await p.getByText('Housing, Health,').waitFor();
    await inspect('start-language');
    await button('Get started').click();
    await p.getByText('The key for the model').waitFor();
    await inspect('empty');
  });

  await step('add with the button, by dropping, as PDF', async () => {
    model.delay = 1500;
    const [choices] = await Promise.all([p.waitForEvent('filechooser'), button('Add a file').first().click()]);
    // Out of order: the natural order of the names must be recovered.
    await choices.setFiles([6, 2, 1, 4, 3, 5].map(file));
    await toast('6 files received');
    await p.getByRole('heading', { name: 'Being read' }).waitFor();
    await inspect('in-progress');
    const dropFile = async (name: string, type: string, content: Buffer) => {
      const dt = await p.evaluateHandle(([n, t, c]) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(c!), (x) => x.charCodeAt(0))], n!, { type: t! })); return d; }, [name, type, content.toString('base64')]);
      await p.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
      await p.locator('.dropzone').waitFor();
      await p.dispatchEvent('body', 'drop', { dataTransfer: dt });
      await toast('1 file received');
    };
    await dropFile('statement.jpg', 'image/jpeg', papers[7]!);
    await dropFile('garage.pdf', 'application/pdf', Buffer.from(await pdfFromImages([papers[8]!])));
    model.delay = 0;
    await s.idle();
    await p.getByRole('heading', { name: 'Being read' }).waitFor({ state: 'detached' });
    await p.getByRole('heading', { name: '3 documents to review' }).waitFor();
    assert.equal(await p.locator('.docs tbody tr').count(), 6);
    await p.locator('.docs').getByText('18 March 2026').waitFor();
    assert.equal(await p.locator('.docs').getByText('€').count(), 0, 'amounts belong to the document page, not to the list');
    await inspect('documents');
    const views = p.getByRole('group', { name: 'View' }), loaded = (images: string) => until(() => p.locator(images).evaluateAll((l) => l.length === 6 && l.every((i) => { i.scrollIntoView(); return (i as HTMLImageElement).naturalWidth > 0; })));
    await views.getByRole('button', { name: 'Grid' }).click(); await loaded('.tiles img'); await inspect('documents-grid');
    // Kept for the next visit.
    await p.reload(); await loaded('.tiles img');
    await views.getByRole('button', { name: 'Preview' }).click(); await loaded('.results img');
    await p.locator('.results').getByText('Use from 14 January to 15 March').waitFor(); await inspect('documents-preview');
    await p.locator('.results').getByText('March electricity bill').click(); await p.waitForURL(/documents\/\d+/); await p.goBack();
    await views.getByRole('button', { name: 'List' }).click(); assert.equal(await p.locator('.docs tbody tr').count(), 6);
  });

  await step('duplicate and unreadable file', async () => {
    const input = p.locator('input[type=file]').first();
    await input.setInputFiles([file(6)]);
    await toast('Already saved');
    await input.setInputFiles([{ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nothing') }]);
    await p.locator('.uploads .error, .toast .failed').first().waitFor();
    if (await p.locator('.uploads .error').count()) { await inspect('upload-failed'); await p.locator('.uploads').getByRole('button', { name: 'Delete' }).click(); await p.locator('.uploads').waitFor({ state: 'detached' }); }
  });

  await step('answer the questions one after the other', async () => {
    await p.getByRole('link', { name: /^To review/ }).click();
    await p.getByText('3 left to review').waitFor();
    for (let i = 0; i < 3; i++) {
      const q = await p.locator('.question h2').textContent();
      if (/correct price/.test(q!)) { await inspect('question'); await p.locator('.question').getByRole('button', { name: /449\.00/ }).click(); }
      else if (/date of this document/.test(q!)) { await p.getByText('February 2026').first().waitFor(); await button('17 February 2026').click(); }
      else { assert.match(q!, /Who sent/); await button('Write the name').click(); await p.getByLabel('Write the name').fill('Port Bank'); await button('Confirm').click(); }
      await p.getByText('Document reviewed').waitFor();
      if (i === 1) await inspect('reviewed');
      if (i < 2) { const before = p.url(); await p.getByRole('link', { name: 'Next document' }).click(); await p.waitForURL((u) => u.href !== before); await p.locator('.question').waitFor(); }
    }
    await p.getByRole('link', { name: 'That was the last one, back to the documents' }).click();
    await p.getByRole('heading', { name: 'All documents' }).waitFor();
    await p.locator('.doubts').waitFor({ state: 'detached' });
  });

  await step('photo cropped, then made whole again', async () => {
    await p.goto(address);
    await p.getByRole('link', { name: 'March bank statement' }).click();
    const image = p.getByRole('img', { name: 'Page 1 of the document' }), width = () => image.evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0));
    await until(async () => { const l = await width(); return l > 0 && l < 800; });
    await inspect('cropped');
    await button('Badly cropped? Restore the whole photo').click();
    await until(async () => (await width()) === 900);
    assert.equal(await button('Badly cropped? Restore the whole photo').count(), 0);
    await p.goto(address);
  });

  await step('document: correct, undo, find the passage', async () => {
    await p.getByRole('link', { name: 'March electricity bill' }).click();
    const amount = p.getByLabel('Total amount');
    assert.equal(await amount.inputValue(), '€84.20');
    await amount.fill('twelve');
    await amount.press('Enter');
    await p.getByText('Write an amount').waitFor();
    await amount.fill('1,084.5');
    await amount.press('Enter');
    await toast('Corrected.');
    await until(async () => (await amount.inputValue()).replace(/\s/g, ' ') === '€1,084.50');
    await button('Undo').click();
    await until(async () => (await amount.inputValue()) === '€84.20');
    await amount.fill('3'); await amount.press('Escape');
    assert.equal(await amount.inputValue(), '€84.20');
    const date = p.getByLabel('Document date');
    await date.fill('2026-03-19'); await date.press('Enter');
    await toast('Corrected.');
    await p.getByLabel('Filed in').selectOption('Bank');
    await toast('Filed in Bank.');
    await button('Rename').click();
    await p.getByLabel('Document title').fill('Electricity, March');
    await button('Save').click();
    await p.getByRole('heading', { name: 'Electricity, March' }).waitFor();
    await inspect('details');
    await p.getByRole('button', { name: /Total to pay/ }).click();
    await p.getByRole('region', { name: 'Text of page 1' }).waitFor();
    assert.equal(await p.evaluate(() => [...CSS.highlights.get('quoted')!].map(String).join()), 'Total to pay €84.20');
    assert.equal(await p.evaluate(() => CSS.highlights.get('read')!.size), 3);
    await inspect('content');
    await button('Next page').click();
    await p.getByText('Reading of 14 January').waitFor();
    await button('Page').click();
    await button('Enlarge').click();
    await button('Actual size').click();
    await inspect('enlarged');
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    const pdf = await context.request.get(new URL(await p.getByRole('link', { name: 'Open the PDF' }).getAttribute('href') as string, address).href);
    assert.equal(pdf.headers()['content-type'], 'application/pdf');
  });

  await step('search', async () => {
    await p.goto(`${address}/`);
    await p.getByRole('searchbox').fill('washer warranty');
    await p.getByRole('searchbox').press('Enter');
    await p.locator('.results li').first().getByText('Washing machine warranty').waitFor();
    await inspect('search');
    await p.getByRole('searchbox').fill('labour');
    await button('Search').click();
    await p.locator('.excerpt mark').first().waitFor();
    await p.locator('.results a').first().click();
    await p.getByText('Page 2 of 2').waitFor();
    await p.goBack();
    const filter = p.getByRole('group', { name: 'Filter by category' }), found = p.locator('.results li');
    await filter.getByRole('button', { name: 'All categories' }).click();
    await filter.getByRole('checkbox', { name: /^Health/ }).check();
    await p.waitForURL(/category=Health$/);
    await until(async () => (await found.getByText('Washing machine warranty').count()) === 0);
    await filter.getByRole('checkbox', { name: /^Purchases/ }).check();
    await p.waitForURL(/category=Health&category=Purchases$/);
    await found.getByText('Washing machine warranty').waitFor();
    await p.getByRole('heading', { name: 'in Health, Purchases' }).waitFor();
    await inspect('search-categories');
    await filter.getByRole('checkbox', { name: 'All categories' }).check();
    await p.keyboard.press('Escape');
    assert.equal(await filter.getByRole('checkbox').count(), 0);
    await p.waitForURL((u) => !u.searchParams.has('category'));
    // Chosen before searching: the list follows, the words already typed stay, and the search keeps the choice.
    await p.goto(`${address}/`);
    await p.getByRole('searchbox').fill('labour');
    await filter.getByRole('button', { name: 'All categories' }).click();
    await filter.getByRole('checkbox', { name: /^Bank/ }).check();
    await filter.getByRole('checkbox', { name: /^Purchases/ }).check();
    await until(async () => (await p.locator('.docs tbody tr').count()) === 3);
    await inspect('documents-categories');
    await p.getByRole('searchbox').press('Enter');
    await p.waitForURL(/search\?q=labour&category=Bank&category=Purchases$/);
    await found.getByText('Washing machine warranty').waitFor();
    await p.goto(`${address}/search?q=zzzz&category=Other`);
    await p.locator('h1').waitFor();
  });

  await step('a long list: the rest arrives on the way down, the button tries again', async () => {
    const remove = addOldPapers(s.db, 160), { total } = (await s.api('GET', '/api/documents')).body, items = p.locator('section[aria-labelledby=t-all] a[href^="/documents/"]');
    await p.goto(address); await items.first().waitFor();
    assert.equal(await items.count(), 50, 'nothing more before going down');
    const down = () => p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await until(async () => { await down(); return await items.count() >= 100; }, 8000);
    // The server refuses the next batch: what is there stays, and the button asks again.
    const next = /offset=150/;
    await p.route(next, (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"Not now."}' }));
    await until(async () => { await down(); return await p.getByText('Not now.').count() === 1; }, 8000);
    assert.equal(await items.count(), 150);
    await inspect('list-cut');
    await p.unroute(next); await button(/^See more/).click();
    await until(async () => { await down(); return await items.count() === total; }, 8000);
    assert.equal(await button(/^See more/).count(), 0);
    await p.getByText('Old paper 1', { exact: true }).waitFor();
    remove(); await p.goto(address); await items.first().waitFor();
  });

  await step('categories: create with suggestions, edit, delete', async () => {
    await p.getByRole('link', { name: 'Manage categories' }).click();
    await p.getByLabel('Name').fill('Car');
    await p.getByLabel('What goes in it').fill('Servicing, car insurance, registration');
    await button('Find documents that belong here').click();
    await p.getByLabel(/Car service/).waitFor();
    await inspect('categories');
    await button(/^Create and move 1/).click();
    await toast(/Car.*created, with 1/);
    await p.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Car \d/ }).waitFor();
    await p.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /^Cartafol \d+\.\d+\.\d+$/ }).waitFor();
    await button('Edit Car').click();
    await p.getByRole('dialog').getByLabel('Name').fill('Health');
    await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await p.getByRole('dialog').getByText(/already exists/).waitFor();
    await inspect('category-edit');
    await p.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await p.getByLabel(/Where should its document go/).selectOption('Purchases');
    await button('Delete the category').click();
    await toast(/deleted/);
    await p.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /Purchases/ }).click();
    await p.locator('.docs').getByText('Car service').waitFor();
  });

  await step('spaces: create, file an upload, filter, move, delete', async () => {
    const menu = p.getByRole('navigation', { name: 'Main navigation' }), filter = p.getByRole('group', { name: 'Filter by space' });
    await p.goto(address);
    assert.equal(await filter.count(), 0);
    await menu.getByRole('link', { name: 'Spaces' }).click();
    await p.getByLabel('Name').fill('Pro');
    await button('Create the space').click();
    await toast('Space “Pro” created.');
    await button('Edit Default').click();
    await p.getByRole('dialog').getByLabel('Name').fill('Home');
    await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await toast('Space “Home” saved.');
    await inspect('spaces');
    await menu.getByRole('link', { name: 'Documents' }).click();
    // Nothing is sent before the choice: closing the question abandons the upload.
    const input = p.locator('input[type=file]').first(), pdf = { name: 'contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdfFromImages([papers[7]!])) };
    await input.setInputFiles([pdf]);
    await p.getByRole('heading', { name: 'Which space?' }).waitFor();
    await inspect('space-choice');
    await button('Close').click();
    assert.equal((await s.api('GET', '/api/uploads')).body.length, 0);
    await input.setInputFiles([pdf]);
    await p.getByRole('dialog').getByRole('button', { name: 'Pro' }).click();
    await toast('1 file received');
    await s.idle();
    await filter.getByRole('button', { name: 'Pro' }).click();
    await p.waitForURL(/spaces=2/);
    await until(async () => (await p.locator('.docs tbody tr').count()) === 1);
    await inspect('space-filter');
    // The filter follows into the search, where it can be changed too.
    await p.getByRole('searchbox').fill('washer warranty');
    await p.getByRole('searchbox').press('Enter');
    await p.waitForURL(/search.*spaces=2/);
    await until(async () => (await p.locator('.results li').getByText('Washing machine warranty').count()) === 0);
    await filter.getByRole('button', { name: 'Home' }).click();
    await p.locator('.results li').first().getByText('Washing machine warranty').waitFor();
    assert.equal(await filter.getByRole('button', { name: 'Pro' }).getAttribute('aria-pressed'), 'false');
    await filter.getByRole('button', { name: 'All spaces' }).click();
    await inspect('space-search');
    await p.locator('.results a').first().click();
    await p.getByLabel('Space').selectOption('Pro');
    await toast('Moved to the space Pro.');
    await inspect('space-document');
    await button('Undo').click();
    await until(async () => (await p.getByLabel('Space').inputValue()) === '1');
    await menu.getByRole('link', { name: 'Spaces' }).click();
    await button('Edit Pro').click();
    await p.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await button('Delete the space').click();
    await toast('Space “Pro” deleted.');
    await s.api('DELETE', `/api/documents/${(await s.api('GET', '/api/uploads/' + s.db.one<{ id: string }>('SELECT id FROM upload ORDER BY received_at DESC LIMIT 1')!.id)).body.documents[0].id}`);
    // A bookmarked address with a space that is gone shows everything.
    await p.goto(`${address}/?spaces=2`);
    await p.locator('.docs tbody tr').nth(5).waitFor();
    await menu.getByRole('link', { name: /Purchases/ }).click();
  });

  await step('split, then delete', async () => {
    await p.locator('.docs').getByRole('link', { name: 'Washing machine warranty' }).click();
    await button('Pages split wrongly').click();
    await p.locator('.splits li').nth(5).waitFor();
    assert.equal(await p.getByRole('checkbox', { checked: true }).count(), 3);
    await inspect('split');
    await p.getByRole('listitem').filter({ hasText: 'Page 2,' }).getByRole('checkbox').check();
    await button('Split into 5 documents').click();
    await toast(/have been split/);
    await s.idle();
    await until(async () => (await p.locator('.docs tbody tr').count()) === 7);
    await p.locator('.docs').getByRole('link', { name: 'March rent receipt' }).click();
    await button('Delete').click();
    await p.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await toast('Document deleted.');
    await until(async () => (await p.locator('.docs tbody tr').count()) === 6);
  });

  await step('engine: test, error, limit', async () => {
    assert.equal(await p.getByRole('link', { name: 'AI engine' }).count(), 0, 'the technical pages are folded');
    await p.getByRole('button', { name: /^Settings/ }).click(); await p.getByRole('link', { name: 'AI engine' }).click();
    await p.getByLabel('Key', { exact: true }).fill('sk-test-1234');
    await button('Save and test').first().click();
    await p.getByText('The sample invoice was read correctly').waitFor();
    await p.getByText('ends in 1234').waitFor();
    await inspect('engine');
    model.outage = 'Key refused';
    await button('Save and test').first().click();
    await p.getByText(/the test fails/).waitFor();
    model.outage = '';
    const by_meaning = p.getByRole('region', { name: 'Search by meaning' });
    await by_meaning.getByLabel('Service', { exact: true }).selectOption('other');
    await by_meaning.getByLabel('Service address').fill('http://127.0.0.1:2/v1');
    await by_meaning.getByLabel('Key', { exact: true }).fill('sk-meaning-5678');
    await by_meaning.getByRole('button', { name: 'Save and test' }).click();
    await by_meaning.getByText('search by meaning works').waitFor();
    await by_meaning.getByText('ends in 5678').waitFor();
    await inspect('engine-search');
    let release = () => {}; hub.site.hold = new Promise<void>((f) => { release = f; });
    await by_meaning.getByLabel('Service', { exact: true }).selectOption('local');
    await by_meaning.getByText('Gemma terms of use').waitFor(); await inspect('engine-local');
    await by_meaning.getByRole('button', { name: 'Install and test' }).click();
    await by_meaning.getByText(/^Downloading/).waitFor(); await inspect('engine-local-download');
    await by_meaning.getByRole('button', { name: 'Cancel' }).click();
    await by_meaning.getByRole('radio', { name: /Multilingual E5 Small/ }).check(); assert.equal(await by_meaning.getByText('Gemma terms of use').count(), 0);
    await by_meaning.getByRole('button', { name: 'Install and test' }).click(); await by_meaning.getByText(/^Downloading/).waitFor();
    await p.reload(); await by_meaning.getByText(/^Downloading/).waitFor();
    release(); await by_meaning.getByText(/passages? indexed|No documents to index/).waitFor();
    await by_meaning.getByRole('button', { name: 'Save and test' }).click();
    await by_meaning.getByText('search by meaning works').waitFor(); await inspect('engine-local-ready');
    await by_meaning.getByText('In use').waitFor();
    { const { search_url, local_model } = (await s.api('GET', '/api/settings')).body; assert.deepEqual([search_url, local_model], ['local', 'multilingual-e5-small']); }
    await by_meaning.getByLabel('Service', { exact: true }).selectOption('same');
    await by_meaning.getByRole('button', { name: 'Save and test' }).click();
    await by_meaning.getByText('search by meaning works').waitFor();
    assert.equal(await by_meaning.getByLabel('Key', { exact: true }).count(), 0);
    assert.equal((await s.api('GET', '/api/settings')).body.search_url, '');
    await p.getByLabel(/Maximum spending/).fill('2.5');
    await p.getByRole('region', { name: 'Spending limit' }).getByRole('button', { name: 'Save' }).click();
    await p.getByText(/of \$2\.50/).waitFor();
  });

  await step('Telegram: token, linking, removal', async () => {
    await p.getByRole('link', { name: 'Telegram' }).click();
    await p.getByLabel('Bot token').fill('wrong');
    await button('Check').click();
    await p.locator('.field .error').waitFor();
    await inspect('telegram-error');
    await p.getByLabel('Bot token').fill(TOKEN);
    await button('Check').click();
    await p.getByText('@cartafol_test_bot').waitFor();
    await button('Show the code').click();
    const link = await p.getByRole('link', { name: 'Open on this device' }).getAttribute('href');
    assert.ok(await p.getByRole('img', { name: /Code to scan/ }).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0));
    await inspect('telegram');
    tg.account(7).write(`/start ${new URL(link!).searchParams.get('start')}`);
    await toast(/Person 7/);
    await p.getByRole('switch').click();
    await p.getByRole('switch', { checked: true }).waitFor();
    await until(async () => (await s.api('GET', '/api/telegram')).body.erase === true);
    await inspect('telegram-linked');
    await button('Remove access for Person 7').click();
    await button('Show the code').waitFor();
    await button('Stop the bot').click();
    await p.getByLabel('Bot token').waitFor();
  });

  await step('connect an AI agent with the text shown, then remove it', async () => {
    await p.getByRole('link', { name: 'AI agents' }).click();
    await p.getByLabel('Agent name').fill('Office Claude');
    await inspect('agents');
    await button('Create access').click();
    await p.getByText('Waiting for its first connection').waitFor();
    await inspect('agents-setup');
    for (const app of ['Claude Desktop', 'Codex', 'Cursor', 'OpenClaw', 'Hermes', 'Another application']) { await p.getByLabel('Your application').selectOption(app); assert.match((await p.locator('.code').textContent())!, /Bearer cartafol_[\w-]{43}/); }
    await button('Copy').click();
    await toast('Copied.');
    const [url, header] = (await p.locator('.code').textContent())!.split('\n');
    assert.equal(url, `${address}/mcp`);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(url!), { requestInit: { headers: { Authorization: header!.replace('Authorization: ', '') } } }));
    assert.equal((await client.listTools()).tools.length, 10);
    await client.close();
    await p.getByText('Your agent is connected.').waitFor();
    await inspect('agents-linked');
    await button('I’m done').click();
    await p.getByText(/Reads and changes, last seen on/).waitFor();
    await button('Remove Office Claude').click();
    await p.getByText('None yet.').waitFor();
  });

  await step('link and remove a phone', async () => {
    await p.getByRole('link', { name: 'Phones' }).click();
    await p.getByLabel('Address the phone will use').fill('http://localhost:8080');
    await button('Show the code').click();
    await p.getByText(/cannot reach/).waitFor();
    await inspect('phones');
    await p.getByLabel('Address the phone will use').fill('http://192.168.1.20:8080');
    const [r] = await Promise.all([p.waitForResponse(/devices\/link/), button('Show the code').click()]), { link } = await r.json() as { link: string };
    assert.equal(new URL(link).searchParams.get('server'), 'http://192.168.1.20:8080');
    assert.ok(await p.getByRole('img', { name: /Code to scan/ }).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0));
    await inspect('phones-code');
    assert.equal((await fetch(`${address}/api/devices`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: new URL(link).searchParams.get('code'), name: 'Pixel 9' }) })).status, 201);
    await toast('Pixel 9 is linked.');
    await inspect('phones-linked');
    await button('Remove Pixel 9').click();
    await p.getByText('None yet.').waitFor();
  });

  await step('phone: menu', async () => {
    await p.setViewportSize({ width: 390, height: 844 });
    await button('Menu').click();
    if (screenshots) await p.screenshot({ path: path.join(screenshots, 'menu-390.png') });
    await p.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Documents' }).click();
    await p.getByRole('heading', { name: 'All documents' }).waitFor();
    assert.equal(await p.locator('nav.open').count(), 0);
    // The category only changes the end of the address: the menu must close too.
    await button('Menu').click();
    await p.locator('nav.open .category').first().click();
    await p.waitForURL(/category=/);
    assert.equal(await p.locator('nav.open').count(), 0);
    await p.setViewportSize({ width: 1440, height: 960 });
  });

  await step('appearance: choose, keep, follow the device', async () => {
    const [light, dark] = ['rgb(238, 241, 240)', 'rgb(15, 21, 19)'], background = (x: Page = p) => x.evaluate(() => getComputedStyle(document.body).backgroundColor), bar = () => p.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].find((m) => matchMedia(m.media).matches)!.content);
    await p.getByRole('link', { name: 'Account' }).click();
    const choice = p.getByLabel('Appearance');
    assert.deepEqual([await choice.inputValue(), await background(), await bar()], ['auto', light, '#EEF1F0']);
    await choice.selectOption({ label: 'Dark' });
    assert.deepEqual([await background(), await bar()], [dark, '#0F1513']);
    // Another open tab follows, and the page starts dark from its first display, before the rest of the code.
    const other = await context.newPage(); await other.goto(`${address}/account`); assert.equal(await background(other), dark);
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    await p.route('**/assets/*.js', async (r) => { await held; await r.continue(); });
    await p.reload({ waitUntil: 'commit' }); await p.waitForFunction(() => document.body && getComputedStyle(document.body).backgroundColor === 'rgb(15, 21, 19)' && !document.querySelector('#root > *'));
    release(); await choice.waitFor(); await p.unroute('**/assets/*.js');
    assert.equal(await choice.inputValue(), 'dark');
    await choice.selectOption({ label: 'Light' }); await p.emulateMedia({ colorScheme: 'dark' });
    assert.equal(await background(), light); await until(async () => (await background(other)) === light); await other.close();
    await choice.selectOption({ label: 'Same as device' }); assert.equal(await background(), dark);
    await p.emulateMedia({ colorScheme: 'light' }); assert.equal(await background(), light);
  });

  await step('log: errors, filters, details, history of a document', async () => {
    s.log.error('ai', 'Internal error: {reason}', { params: { reason: 'the disk is full' }, details: { stack: 'Error: the disk is full\n    at write (file.ts:12)' } });
    await p.goto(address);
    await p.getByRole('button', { name: /Settings.*new error/ }).waitFor(); await inspect('menu-folded');
    await p.getByRole('button', { name: /Settings.*new error/ }).click();
    await p.setViewportSize({ width: 390, height: 844 }); await button('Menu').click(); await inspect('menu-settings');
    await p.getByRole('link', { name: /Log.*new error/ }).click();
    await p.getByRole('heading', { name: 'What happened' }).waitFor();
    await p.getByText('Internal error: the disk is full').waitFor();
    await p.getByRole('link', { name: 'Log', exact: true }).waitFor(); // seen: the badge goes away
    for (const d of (await p.locator('.events summary').all()).slice(0, 6)) await d.click();
    await inspect('log');
    await button('Problems only').click(); await p.waitForURL(/show=problems/);
    await until(async () => !(await p.locator('.events li.info').count())); await inspect('log-problems');
    await p.getByLabel('Subject').selectOption('settings'); await p.getByText('No problem to report.').waitFor();
    await button('Everything').click(); await p.getByText('Settings changed').first().waitFor();
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: 'Download the log' }).click()]);
    assert.match(file.suggestedFilename(), /^cartafol-log-/); assert.match(fs.readFileSync(await file.path(), 'utf8'), /ERROR .*Internal error: the disk is full/);
    await p.goto(address); await p.locator('.docs tbody a').first().click(); await p.getByRole('link', { name: 'History' }).click();
    await p.getByText('Only what concerns one document.').waitFor(); await p.getByText(/^Filed in/).first().waitFor(); await inspect('log-document');
    await button('See the whole log').click(); await p.getByRole('heading', { name: 'Right now' }).waitFor();
  });

  await step('account: password, expired session, sign-in', async () => {
    await p.getByRole('link', { name: 'Account' }).click();
    await p.getByLabel('Current password').fill('wrong');
    await p.getByLabel('New password').fill('another drawer');
    await button('Change').click();
    await p.getByRole('alert').waitFor();
    await inspect('account');
    await p.getByLabel('Current password').fill('drawer of papers');
    await button('Change').click();
    await toast(/Password changed/);
    await context.clearCookies();
    await p.getByRole('link', { name: 'Categories' }).or(p.getByRole('link', { name: 'Documents', exact: true })).first().click();
    await p.getByRole('heading', { name: 'Please sign in' }).waitFor({ timeout: 20_000 });
    await inspect('sign-in');
    await p.getByLabel('Password', { exact: true }).fill('another drawer');
    await button('Sign in').click();
    await p.getByRole('heading', { name: 'All documents' }).waitFor();
    await p.goto(`${address}/documents/9999`);
    await p.getByRole('heading', { name: 'This document no longer exists' }).waitFor();
    await p.goto(`${address}/account`);
    await button('Sign out').click();
    await p.getByRole('heading', { name: 'Please sign in' }).waitFor();
  });
} catch (e) { console.error(e); process.exitCode = 1; } finally {
  await browser.close(); await s.close(); tg.close(); hub.close(); fs.rmSync(dir, { recursive: true, force: true });
}
for (const [title, list] of [['Errors in the console', alerts], ['Defects', defects]] as const) if (list.length) { process.exitCode = 1; console.log(`\n${title}:\n${[...new Set(list)].join('\n')}`); }
