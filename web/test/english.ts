/** Tous les écrans du web en anglais : aucun texte français oublié, rien ne déborde, pas de défaut d'accessibilité. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import en from '@cartafol/core/shared/locales/en.ts';
import { chromium } from 'playwright-core';
import { fauxTelegram, JETON } from '../../server/test/fake-telegram.ts';
import { demarrer, dossierTemporaire, jusqua } from '../../server/test/helpers.ts';
import { creerInspecteur } from './inspect.ts';
import { dessiner, fauxModele } from './papers.ts';

const captures = process.env.SCREENSHOTS;
if (captures) fs.mkdirSync(captures, { recursive: true });
const dossier = dossierTemporaire(), modele = fauxModele(), tg = await fauxTelegram();
const s = await demarrer(dossier, modele, 8, { TELEGRAM_URL: tg.env.TELEGRAM_URL, TELEGRAM_WAIT_SECONDS: '0.15', OPENROUTER_URL: 'http://127.0.0.1:1/v1' });
const adresse = await s.app.listen({ host: '127.0.0.1', port: 0 });
const nav = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
const p = await (await nav.newContext({ viewport: { width: 1440, height: 960 }, locale: 'en-US' })).newPage(), defauts: string[] = [];
p.setDefaultTimeout(8000);
p.on('pageerror', (e) => defauts.push(String(e)));

/** Chaque texte français connu, avec ses trous. Les documents d'exemple sont en français : seuls les textes de Cartafol comptent. */
const francais = Object.entries(en.textes).filter(([fr, en]) => fr !== en).flatMap(([fr]) => fr.split('##')[0]!.split('|')).filter((x) => /\p{L}{3}/u.test(x.replace(/\{\w+\}/g, '')))
  .map((x) => new RegExp(`^${x.replace(/<\/?\w>/g, '').replace(/[.*+?^$()[\]\\|]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`));
const mesurer = creerInspecteur(p, defauts, captures);
const oublies = async () => {
  const textes = await p.evaluate(() => { const l: string[] = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!w.currentNode.parentElement?.closest('script,style,.contenu,.extrait,.source,.valeurs label')) l.push(w.currentNode.nodeValue!); for (const e of document.querySelectorAll('*')) for (const a of ['aria-label', 'placeholder', 'alt', 'title']) if (e.hasAttribute(a)) l.push(e.getAttribute(a)!); return l; });
  return [...new Set(textes.map((y) => y.replace(/[\u00a0\u202f]/g, ' ').trim()))].filter((x) => francais.some((r) => r.test(x)));
};
const inspecter = async (nom: string) => {
  for (const x of await oublies()) defauts.push(`${nom} : en français, « ${x} »`);
  await mesurer(`en-${nom}`);
};
const bouton = (nom: string | RegExp) => p.getByRole('button', { name: nom, exact: true }), lien = (nom: string | RegExp) => p.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: nom });
const etape = async (nom: string, f: () => Promise<unknown>) => { await f(); console.log(`✔ ${nom}`); };

try {
  const papiers = await dessiner(nav), fichier = (n: number) => ({ name: `photo ${n}.jpg`, mimeType: 'image/jpeg', buffer: papiers[n]! });
  await etape('premier mot de passe, puis langue des fiches', async () => {
    await p.goto(adresse);
    await p.getByRole('heading', { name: 'Choose a password' }).waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
    await inspecter('welcome');
    await p.getByLabel('Password', { exact: true }).fill('drawer of papers'); await p.getByLabel('The same again, to check').fill('drawer of papers');
    await bouton('Continue').click();
    await p.getByRole('heading', { name: 'Which language should your documents be filed in?' }).waitFor();
    assert.equal(await p.getByLabel('Language').inputValue(), 'en', 'la langue du navigateur est proposée');
    await p.getByText('Housing, Health,').waitFor();
    await inspecter('records-language');
    await p.getByLabel('Language').selectOption('fr'); await p.getByText('Logement, Santé,').waitFor(); await p.getByLabel('Language').selectOption('en'); await p.getByText('Housing, Health,').waitFor();
    await bouton('Get started').click();
    await p.getByText('The key for the model').waitFor();
    await inspecter('empty');
    assert.deepEqual((await s.api('GET', '/api/domaines')).corps.slice(0, 2).map((d: any) => d.nom), ['Housing', 'Health']);
  });
  modele.noms = { Logement: 'Housing', Achats: 'Purchases', Santé: 'Health', Banque: 'Bank', Autre: 'Other' };
  await etape('documents, question, fiche', async () => {
    modele.lent = 800;
    await p.locator('input[type=file]').first().setInputFiles([1, 2, 3, 4, 5, 6, 7].map(fichier));
    await p.locator('.avis').getByText('7 files received').waitFor();
    await inspecter('reading');
    modele.lent = 0; await s.repos();
    await p.getByRole('heading', { name: /to review$/ }).waitFor();
    await p.locator('.docs').getByText('€84.20').waitFor();
    await inspecter('documents');
    await lien(/^To review/).click();
    for (let encore = true; encore;) {
      await p.locator('.question').waitFor();
      await inspecter(`question-${await p.locator('.question h2').textContent().then((x) => x!.replace(/\W+/g, '-').slice(0, 20))}`);
      const libre = p.locator('.question').getByRole('button', { name: /^(Write the name|Other date)$/ });
      if (await libre.count()) { await libre.click(); await p.locator('.question input').fill(await p.locator('.question h2').textContent().then((x) => /date/.test(x!)) ? '2026-02-17' : 'Port Bank'); await bouton('Confirm').click(); } else await p.locator('.question .choix').first().click();
      await p.getByText('Document reviewed').waitFor();
      const suivant = p.getByRole('link', { name: 'Next document' });
      encore = await suivant.count() > 0;
      if (encore) { const avant = p.url(); await suivant.click(); await p.waitForURL((u) => u.href !== avant); }
    }
    await inspecter('reviewed');
    await p.goto(`${adresse}/`);
    await p.locator('.docs').getByRole('link', { name: 'Facture d’électricité de mars' }).click();
    const montant = p.getByLabel('Montant total');
    assert.equal(await montant.inputValue(), '€84.20');
    await montant.fill('1,084.5'); await montant.press('Enter');
    await jusqua(async () => (await montant.inputValue()) === '€1,084.50');
    await bouton('Undo').click(); await jusqua(async () => (await montant.inputValue()) === '€84.20');
    await montant.fill('twelve'); await montant.press('Enter'); await p.getByText('Write an amount').waitFor();
    await inspecter('document');
    await bouton('Pages split wrongly').click(); await p.locator('.coupes li').first().waitFor(); await inspecter('split'); await p.keyboard.press('Escape');
    await bouton('Delete').click(); await p.getByRole('dialog').waitFor(); await inspecter('delete'); await p.keyboard.press('Escape');
    await bouton('Enlarge').click(); await inspecter('enlarged'); await p.keyboard.press('Escape');
  });
  await etape('recherche, domaines', async () => {
    await p.goto(`${adresse}/search?q=garantie`); await p.locator('.resultats li').first().waitFor(); await inspecter('search');
    await p.goto(`${adresse}/search?q=zzzz&domaine=Health`); await p.locator('h1').getByText(/No documents|document/).waitFor(); await inspecter('search-empty');
    await p.getByRole('link', { name: 'Manage categories' }).click(); await p.getByLabel('Name').fill('Car'); await p.getByLabel('What goes in it').fill('Entretien, assurance auto'); await bouton('Find documents that belong here').click();
    await p.getByRole('button', { name: /^Create/ }).waitFor(); await inspecter('categories');
    await bouton('Edit Housing').click(); await inspecter('category-edit'); await p.getByRole('dialog').getByRole('button', { name: 'Delete' }).click(); await inspecter('category-delete'); await p.keyboard.press('Escape');
  });
  await etape('espaces', async () => {
    await lien('Spaces').click(); await p.getByLabel('Name').fill('Work'); await bouton('Create the space').click(); await p.locator('.doms').getByText('Work').waitFor(); await inspecter('spaces');
    await bouton('Edit Work').click(); await inspecter('space-edit'); await p.getByRole('dialog').getByRole('button', { name: 'Delete' }).click(); await inspecter('space-delete'); await p.keyboard.press('Escape');
    await p.goto(`${adresse}/?espaces=2`); await p.getByText('No documents here yet.').waitFor(); await inspecter('space-empty');
    await p.goto(`${adresse}/search?q=zzzz&espaces=2`); await p.getByText('search everywhere').waitFor(); await inspecter('space-search');
    await lien('Documents').click(); await p.locator('.docs tbody a').first().waitFor(); await inspecter('space-list'); await p.locator('.docs tbody a').first().click(); await p.getByLabel('Space', { exact: true }).waitFor(); await inspecter('space-document');
    await s.api('DELETE', '/api/espaces/2?remplacement=1');
  });
  await etape('moteur, langue des fiches', async () => {
    await lien('AI engine').click(); await p.getByLabel('Key', { exact: true }).fill('sk-essai-1234'); await bouton('Save and test').first().click();
    await p.getByText('The sample invoice was read correctly').waitFor(); await inspecter('engine');
    modele.panne = 'x'; await bouton('Save and test').first().click(); await p.getByText('Settings saved, but the test fails').waitFor(); await inspecter('engine-error'); modele.panne = '';
    assert.equal(await p.getByLabel('Titles and descriptions in').inputValue(), 'en');
    await p.getByLabel('Titles and descriptions in').selectOption('fr'); await lien(/^Logement/).waitFor();
    await p.getByLabel('Titles and descriptions in').selectOption('en'); await lien(/^Logement/).waitFor({ state: 'detached' });
  });
  await etape('téléphones, Telegram, compte', async () => {
    await lien('Phones').click(); await p.getByLabel('Address the phone will use').fill('http://192.168.1.20:8080'); await bouton('Show the code').click(); await p.getByRole('img', { name: /Code to scan/ }).waitFor(); await inspecter('phones');
    await lien('Telegram').click(); await p.getByLabel('Bot token').fill('faux'); await bouton('Check').click(); await p.getByText('This is not a bot token').waitFor(); await inspecter('telegram-error');
    await p.getByLabel('Bot token').fill(JETON); await bouton('Check').click(); await p.getByText('@cartafol_test_bot').waitFor(); await bouton('Show the code').click(); await p.getByRole('img', { name: /Code to scan/ }).waitFor(); await inspecter('telegram');
    await lien('AI agents').click(); await p.getByLabel('Agent name').fill('Claude'); await bouton('Create access').click(); await p.getByText('Run this in a terminal').waitFor(); await inspecter('agents');
    for (const app of ['Claude Desktop', 'Another application']) { await p.getByLabel('Your application').selectOption(app); await inspecter(`agents-${app.toLowerCase().replaceAll(' ', '-')}`); }
    await lien('Account').click(); await p.getByLabel('Current password').fill('faux'); await p.getByLabel('New password').fill('another drawer'); await bouton('Change').click(); await p.getByText('Incorrect password.').waitFor(); await inspecter('account');
    await p.goto(`${adresse}/documents/9999`); await p.getByRole('heading', { name: 'This document no longer exists' }).waitFor(); await inspecter('missing');
    await p.goto(`${adresse}/nowhere`); await p.getByRole('heading', { name: 'This page does not exist' }).waitFor(); await inspecter('not-found');
  });
  await etape('changer de langue, et la garder', async () => {
    await p.goto(`${adresse}/account`);
    await p.getByLabel('Interface language').selectOption('fr'); await p.getByLabel('Langue de l’interface').waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'fr');
    await p.reload(); await p.getByRole('link', { name: 'Téléphones' }).waitFor();
    assert.ok((await oublies()).length > 8, 'le contrôle repère bien le français');
    await bouton('Se déconnecter').click(); await p.getByRole('heading', { name: 'Connectez-vous' }).waitFor();
    await p.getByLabel('Langue').selectOption('en'); await p.getByRole('heading', { name: 'Please sign in' }).waitFor(); await inspecter('sign-in');
  });
} catch (e) { console.error(e); process.exitCode = 1; if (captures) await p.screenshot({ path: `${captures}/en-echec.png` }); } finally {
  await nav.close(); await s.fermer(); tg.fermer(); fs.rmSync(dossier, { recursive: true, force: true });
}
if (defauts.length) { process.exitCode = 1; console.log(`\nDéfauts :\n${[...new Set(defauts)].join('\n')}`); }
