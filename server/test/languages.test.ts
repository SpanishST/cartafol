import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { EngineUnavailable } from '@cartafol/core/engine.ts';
import { pickLanguage, CODES, LANGUAGES, splitTags, translate, type Locales } from '@cartafol/core/shared/i18n.ts';
import en from '@cartafol/core/shared/locales/en.ts';
import { TEXTS } from '@cartafol/core/shared/texts.ts';
import { dollars, formatDay, parseAmount, formatAmount, describeReason } from '@cartafol/core/shared/text.ts';
import { LOCALES } from '@cartafol/core/shared/translations.ts';
import { inLanguage } from '../src/i18n.ts';
import { fakeTelegram } from './fake-telegram.ts';
import { start, DIM, tempDir, fakeEngine, until, photos } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const setup = async (env: Record<string, string> = {}, onLink?: (l: string) => void) => {
  const dir = tempDir(), engine = fakeEngine(), prompts: string[] = [], ask = engine.ask.bind(engine);
  engine.ask = (d) => { prompts.push(d.prompt); return ask(d); };
  const s = await start(dir, engine, DIM, env, onLink);
  cleanup.push(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const en = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object, l = 'en-US,en;q=0.9') => { const r = await s.app.inject({ method, url, headers: { authorization: `Bearer ${s.token}`, 'accept-language': l }, ...(payload ? { payload } : {}) }); return { code: r.statusCode, body: r.json() }; };
  return { ...s, engine, prompts, en };
};
const root = path.resolve(import.meta.dirname, '../..');
const sources = (d: string): string => fs.readdirSync(path.join(root, d), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !e.parentPath.includes('locales') && e.name !== 'texts.ts').map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8')).join('\n').replaceAll('\\n', '\n');

/** How many forms a language distinguishes: "page|pages" has two. */
const forms = (l: keyof typeof LOCALES) => new Set(Array.from({ length: 1001 }, (_, n) => LOCALES[l].plural(n))).size;

test('texts of each language: same placeholders, same tags, right number of forms, no unused text', () => {
  const code = ['core/src', 'server/src', 'web/src', 'mobile/src'].map(sources).join('\n');
  assert.equal(new Set(TEXTS).size, TEXTS.length, 'no text is listed twice');
  for (const key of TEXTS) assert.ok(code.includes(`'${key}'`), `unused text: ${key}`);
  const names = (t: string) => [...new Set(t.match(/\{\w+\}|<\/?\w>/g))].sort().join(), commands = (t: string) => (t.match(/(?<![\w<:/])\/[a-z]+/g) ?? []).join();
  for (const l of CODES) for (const [key, text] of Object.entries(LOCALES[l].texts)) {
    assert.ok(text.trim(), `${l}, empty: ${key}`);
    assert.equal(names(text), names(key), `${l}: ${key}`);
    assert.equal(text.split('|').length, /\S\|\S/.test(key) ? forms(l) : text.split('|').length, `${l}, number of forms: ${key}`);
    assert.equal(commands(text), commands(key).replace(/\w+/g, (c) => (LOCALES[l].commands as Record<string, string> | undefined)?.[c] ?? c), `${l}, bot commands: ${key}`);
  }
});

test('rules of each language: plurals, starting content', () => {
  for (const l of CODES) {
    const { plural, start, writing } = LOCALES[l], cldr = new Intl.PluralRules(LANGUAGES[l].locale), seen = new Map<string, number>();
    for (let n = 0; n <= 200; n++) { const c = cldr.select(n); assert.equal(plural(n), seen.get(c) ?? plural(n), `${l}, plural of ${n}`); seen.set(c, plural(n)); }
    assert.equal(new Set(seen.values()).size, seen.size, `${l}: one form per category (${[...seen.keys()]})`);
    assert.deepEqual([...new Set(seen.values())].sort(), [...seen.keys()].map((_, i) => i), `${l}: forms numbered from 0`);
    assert.equal(new Set(start.categories.map(([name]) => name.toLowerCase())).size, 9, l);
    assert.match(writing.illegible, /^\[.+\]$/);
  }
});

test('a language with three forms, still incomplete: English takes over', () => {
  const polish = { ...en, plural: (n: number) => (n === 1 ? 0 : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 1 : 2), texts: { '{n} page|{n} pages': '{n} strona|{n} strony|{n} stron' } };
  // Polish takes the place of English here, then English serves as the fallback of an empty language.
  const pl = { en: polish } as Locales;
  assert.deepEqual([1, 3, 5, 12, 22].map((n) => translate('en', '{n} page|{n} pages', { n }, false, pl)), ['1 strona', '3 strony', '5 stron', '12 stron', '22 strony']);
  assert.equal(translate('xx' as 'en', '{n} page|{n} pages', { n: '0' }, false, { ...LOCALES, xx: { ...polish, texts: {} } } as Locales), '0 pages');
  assert.equal(translate('en', 'unknown text', {}, false, pl), 'unknown text');
  const codes = ['fr', 'en', 'pt-BR', 'pt', 'zh-Hans'];
  assert.deepEqual(['pt-br', 'pt-PT', 'pt_BR.UTF-8', 'zh-CN,en', 'fr-CA', 'nl,pt;q=0.5', 'nl'].map((x) => pickLanguage(x, codes)), ['pt-BR', 'pt', 'pt-BR', 'zh-Hans', 'fr', 'pt', 'en']);
});

test('choice of the language, plurals, numbers, dates', () => {
  assert.deepEqual(['fr-CA,en;q=0.8', 'xx-XX,fr;q=0.7', 'xx', '*', '', undefined, 'fr_FR.UTF-8', 'EN'].map((x) => pickLanguage(x)), ['fr', 'fr', 'en', null, null, null, 'fr', 'en']);
  assert.deepEqual([0, 1, 2].map((n) => translate('fr', '{n} page|{n} pages', { n })), ['0 page', '1 page', '2 pages']);
  assert.deepEqual([0, 1, 2].map((n) => translate('en', '{n} page|{n} pages', { n })), ['0 pages', '1 page', '2 pages']);
  assert.equal(translate('fr', 'Undo'), 'Annuler');
  assert.deepEqual(splitTags('before <a>link</a> then <b>bold</b>'), [{ t: 'before ' }, { tag: 'a', t: 'link' }, { t: ' then ' }, { tag: 'b', t: 'bold' }]);
  assert.deepEqual(inLanguage('fr', () => [formatDay('2026-03-01'), formatAmount('1284.5', '€'), dollars(0.0021), parseAmount('1 284,50 €'), parseAmount('1,284'), parseAmount('1.284'), parseAmount('1.284,50'), describeReason('prix: impossible date')]), ['1er mars 2026', '1\u202f284,50\u00a0€', '0,0021\u00a0$', '1284.50', null, '1284', '1284.50', 'Prix à confirmer']);
  assert.deepEqual(inLanguage('en', () => [formatDay('2026-03-01'), formatAmount('1284.5', '€'), dollars(0.0021), parseAmount('€1,284.50'), parseAmount('1,284'), parseAmount('84,20'), describeReason('price: impossible date')]), ['1 March 2026', '€1,284.50', '$0.0021', '1284.50', '1284', '84.20', 'Price to confirm']);
});

test('everyone gets messages in their language, even at the same time', async () => {
  const s = await setup();
  assert.equal((await s.en('GET', '/api/documents/9')).body.error, 'Unknown document.');
  assert.equal((await s.en('GET', '/api/documents/9', undefined, 'fr')).body.error, 'Document inconnu.');
  assert.match((await s.en('PATCH', '/api/settings', { model: ' ' })).body.error, /enter a model/);
  assert.match((await s.en('PATCH', '/api/settings', { limit: 'x' })).body.error, /expected number, received string/);
  assert.match((await s.en('PATCH', '/api/settings', { limit: 'x' }, 'fr')).body.error, /nombre attendu, chaîne/);
  assert.match((await s.en('POST', '/api/categories', { name: 'Health', description: 'x' })).body.error, /“Health” already exists/);
  const l = await Promise.all(Array.from({ length: 30 }, (_, i) => s.en('POST', '/api/categories', { name: 'Health', description: 'x' }, i % 2 ? 'fr' : 'en')));
  l.forEach((r, i) => assert.match(r.body.error, i % 2 ? /existe déjà/ : /already exists/));
});

test('an error kept in the database is translated when read', async () => {
  const s = await setup();
  const { body } = await s.send([Buffer.from('%PDF-1.4 nothing')]);
  await s.idle();
  assert.equal((await s.en('GET', `/api/uploads/${body.id}`)).body.error, 'This PDF cannot be read.');
  assert.equal((await s.en('GET', `/api/uploads/${body.id}`, undefined, 'fr')).body.error, 'PDF illisible.');
  s.db.run('UPDATE upload SET error = ? WHERE id = ?', 'written by an older version', body.id);
  assert.equal((await s.en('GET', `/api/uploads/${body.id}`)).body.error, 'written by an older version');
  s.engine.before = () => { throw new EngineUnavailable({ m: 'No OpenRouter key: enter it in Cartafol, on the AI engine page.' }); };
  const e = await s.send(await photos(1));
  await until(async () => (await s.en('GET', `/api/uploads/${e.body.id}`)).body.waiting_reason);
  assert.match((await s.en('GET', `/api/uploads/${e.body.id}`)).body.waiting_reason, /^No OpenRouter key/);
  assert.match((await s.en('GET', '/api/status')).body.tasks[0].error, /^No OpenRouter key/);
  s.engine.before = () => {};
});

test('the language of the categories and records is chosen after the first password', async () => {
  const s = await setup(), names = async () => (await s.api('GET', '/api/categories')).body.map((d: any) => d.name);
  // The password alone decides nothing, even from a browser in another language.
  assert.deepEqual((await s.app.inject({ method: 'POST', url: '/api/session', headers: { 'accept-language': 'fr-FR' }, payload: { password: 'drawer of papers' } })).json(), { configured: true, signed_in: true, language_chosen: false });
  assert.equal((await names())[0], 'Housing');
  await s.en('PATCH', '/api/settings', { language: 'fr' });
  assert.equal((await s.en('GET', '/api/session')).body.language_chosen, true);
  assert.equal((await s.api('GET', '/api/spaces')).body[0].name, 'Par défaut');
  assert.deepEqual(await names(), ['Logement', 'Santé', 'Véhicule', 'Banque', 'Impôts', 'Travail', 'Famille', 'Achats', 'Autre']);
  assert.equal((await s.api('GET', '/api/settings')).body.language, 'fr');
  s.engine.ask = ((d) => { s.prompts.push(d.prompt); return Promise.resolve({ value: d.schema.parse(d.name === 'extraction' ? { pages: [{ content: 'Bill, total €84.20', starts_document: true }] } : { title: ' ', description: 'Power', type: 'invoice', category: 'Logement', sender: 'Val', document_date: '2026-03-18', possible_dates: [], fields: [{ key: 'total amount', kind: 'amount', value: '48.20', page: 1, quote: 'total €84.20' }] }), usage: { cost: 0, input: 0, output: 0, ms: 0 } }); }) as typeof s.engine.ask;
  await s.send(await photos(1)); await s.idle();
  assert.ok(s.prompts.every((c) => /in French/.test(c)) && s.prompts.length === 2);
  const { body: d } = await s.en('GET', '/api/documents/1');
  assert.deepEqual([d.title, d.category, d.question.question, d.question.detail, d.question.choices.map((c: any) => c.label)], ['Document sans titre', 'Logement', 'What is the correct total amount?', 'It says “total €84.20”', ['€84.20', '€48.20']]);

  // A category that was changed keeps its name, the document stays filed, and a correction can still be undone.
  const other = (await s.api('GET', '/api/categories')).body;
  await s.api('PATCH', `/api/categories/${other[1].id}`, { description: 'my prescriptions' });
  const { body: c } = await s.api('PATCH', '/api/documents/1', { category: 'Banque' });
  await s.api('PATCH', '/api/settings', { language: 'en' });
  assert.deepEqual((await names()).slice(0, 4), ['Housing', 'Santé', 'Vehicle', 'Bank']);
  assert.equal((await s.api('GET', '/api/documents/1')).body.category, 'Bank');
  assert.equal((await s.api('POST', `/api/corrections/${c.corrections[0]}/undo`)).body.category, 'Housing');
  assert.equal((await s.api('PATCH', `/api/categories/${other[8].id}`, { name: 'Santé' })).code, 409);
});

test('CARTAFOL_LANGUAGE in .env applies from the first start', async () => {
  const s = await setup({ CARTAFOL_LANGUAGE: 'fr' });
  assert.equal((await s.api('GET', '/api/categories')).body[0].name, 'Logement');
  assert.equal((await s.api('GET', '/api/documents/9')).body.error, 'Document inconnu.', "without a header, the server's language");
  assert.equal((await s.api('GET', '/api/session')).body.language_chosen, true, 'the question is not asked');
});

test('Telegram: the language of the account, then the one it chooses', async () => {
  const tg = await fakeTelegram();
  let link = '';
  const s = await setup(tg.env, (l) => { link = l; });
  cleanup.push(() => tg.close());
  await until(() => link);
  const me = tg.account(7, 'en-US'), her = tg.account(8, 'fr');
  me.write(`/start ${link.split('start=')[1]}`);
  await me.read(/Your account is linked[\s\S]*\/recent/);
  const menu = () => tg.calls.findLast((a) => a.method === 'setMyCommands' && a.body.scope.chat_id === 7)!.body.commands[0].command;
  assert.equal(menu(), 'search');
  her.write(`/start ${(await s.api('POST', '/api/telegram/link')).body.link.split('start=')[1]}`);
  await her.read(/Votre compte est relié/);
  const [p1, , , p4] = await photos(1, 2, 3, 4);
  me.photo(p1!); her.photo(p4!);
  await me.read(/1 file received[^]*Another page/); me.tap('Done');
  await her.read(/1 fichier reçu/); her.tap('Terminé');
  assert.match((await me.read(/Filed in/)).text, /18 March 2026, 1 page\nTotal amount: €84\.20\nFiled in <b>Housing<\/b>/);
  assert.match((await her.read(/Quel est le bon price/)).text, /Il est écrit « Price €449\.00 »/);
  me.tap('Correct'); await until(() => me.visible().some((m) => m.buttons.some((k) => k.text === 'Write the correction')));
  me.write('/recent'); await me.read(/to review/);
  me.write('/derniers'); await me.read(/to review/, me.last()!.id);
  me.write('/language'); await me.read(/Which language/); me.tap('Français');
  await me.read(/Envoyez-moi une photo/);
  assert.equal(menu(), 'chercher');
  me.write('/xyz'); await me.read(/Je ne connais pas cette commande/);
});
