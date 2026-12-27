/**
 * Parcours complets dans un vrai navigateur, contre le vrai serveur et un faux modèle.
 * « npm run test:web » ; SCREENSHOTS=dossier garde une image de chaque écran, TEST_BROWSER choisit chrome ou msedge.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pdfDepuisImages } from '@cartafol/core/pdf.ts';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { chromium, type Page } from 'playwright-core';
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
const contexte = await nav.newContext({ viewport: { width: 1440, height: 960 }, locale: 'fr-FR' });
const p = await contexte.newPage(), alertes: string[] = [], defauts: string[] = [];
p.setDefaultTimeout(8000);
const suivre = (x: Page) => { x.on('pageerror', (e) => alertes.push(String(e))); x.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/status of 4\d\d/.test(m.text())) alertes.push(m.text()); }); };
suivre(p);

const inspecter = creerInspecteur(p, defauts, captures);
const bouton = (nom: string | RegExp) => p.getByRole('button', { name: nom, exact: true });
const avis = (t: string | RegExp) => p.locator('.avis').getByText(t).waitFor();
const etape = async (nom: string, f: () => Promise<unknown>) => { const t = performance.now(); try { await f(); console.log(`✔ ${nom} (${Math.round(performance.now() - t)} ms)`); } catch (e) { console.log(`✖ ${nom}`); if (captures) await p.screenshot({ path: path.join(captures, 'echec.png') }); throw e; } };

try {
  const papiers = await dessiner(nav), fichier = (n: number) => ({ name: `photo ${n}.jpg`, mimeType: 'image/jpeg', buffer: papiers[n]! });

  await etape('créer le mot de passe', async () => {
    await p.goto(adresse);
    await p.getByRole('heading', { name: 'Choisissez un mot de passe' }).waitFor();
    await inspecter('bienvenue');
    await p.getByLabel('Mot de passe', { exact: true }).fill('tiroir à papiers');
    await p.getByLabel('Le même, pour vérifier').fill('autre chose');
    await bouton('Continuer').click();
    await p.getByText('Les deux mots de passe sont différents.').waitFor();
    await p.getByLabel('Le même, pour vérifier').fill('tiroir à papiers');
    await bouton('Continuer').click();
    const question = p.getByRole('heading', { name: 'Dans quelle langue ranger vos documents ?' });
    await question.waitFor();
    // Fermer ou recharger la page ne fait pas sauter la question.
    await p.reload(); await question.waitFor();
    assert.equal(await p.getByLabel('Langue').inputValue(), 'fr');
    await p.getByText('Logement, Santé,').waitFor();
    await inspecter('langue-depart');
    await bouton('Commencer').click();
    await p.getByText('Il manque la clé du modèle').waitFor();
    await inspecter('vide');
  });

  await etape('ajouter par bouton, par dépôt, en PDF', async () => {
    modele.lent = 1500;
    const [choix] = await Promise.all([p.waitForEvent('filechooser'), bouton('Ajouter un fichier').first().click()]);
    // Dans le désordre : l'ordre naturel des noms doit être retrouvé.
    await choix.setFiles([6, 2, 1, 4, 3, 5].map(fichier));
    await avis('6 fichiers reçus');
    await p.getByRole('heading', { name: 'En cours de lecture' }).waitFor();
    await inspecter('en-cours');
    const deposer = async (nom: string, type: string, contenu: Buffer) => {
      const dt = await p.evaluateHandle(([n, t, c]) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(c!), (x) => x.charCodeAt(0))], n!, { type: t! })); return d; }, [nom, type, contenu.toString('base64')]);
      await p.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
      await p.locator('.depot').waitFor();
      await p.dispatchEvent('body', 'drop', { dataTransfer: dt });
      await avis('1 fichier reçu');
    };
    await deposer('releve.jpg', 'image/jpeg', papiers[7]!);
    await deposer('garage.pdf', 'application/pdf', Buffer.from(await pdfDepuisImages([papiers[8]!])));
    modele.lent = 0;
    await s.repos();
    await p.getByRole('heading', { name: 'En cours de lecture' }).waitFor({ state: 'detached' });
    await p.getByRole('heading', { name: '3 documents à vérifier' }).waitFor();
    assert.equal(await p.locator('.docs tbody tr').count(), 6);
    await p.locator('.docs').getByText('84,20').waitFor();
    await inspecter('documents');
  });

  await etape('doublon et fichier illisible', async () => {
    const saisir = p.locator('input[type=file]').first();
    await saisir.setInputFiles([fichier(6)]);
    await avis('Déjà enregistré');
    await saisir.setInputFiles([{ name: 'cassé.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 rien') }]);
    await p.locator('.envois .erreur, .avis .rate').first().waitFor();
    if (await p.locator('.envois .erreur').count()) { await inspecter('echec-envoi'); await p.locator('.envois').getByRole('button', { name: 'Supprimer' }).click(); await p.locator('.envois').waitFor({ state: 'detached' }); }
  });

  await etape('répondre aux questions à la suite', async () => {
    await p.getByRole('link', { name: /^À vérifier/ }).click();
    await p.getByText('Encore 3 à vérifier').waitFor();
    for (let i = 0; i < 3; i++) {
      const q = await p.locator('.question h2').textContent();
      if (/bon prix/.test(q!)) { await inspecter('question'); await p.locator('.question').getByRole('button', { name: /449,00/ }).click(); }
      else if (/quel jour/.test(q!)) { await p.getByText('février 2026').first().waitFor(); await bouton('17 février 2026').click(); }
      else { assert.match(q!, /Qui a envoyé/); await bouton('Écrire son nom').click(); await p.getByLabel('Écrire son nom').fill('Banque du Port'); await bouton('Valider').click(); }
      await p.getByText('Document vérifié').waitFor();
      if (i === 1) await inspecter('verifie');
      if (i < 2) { const avant = p.url(); await p.getByRole('link', { name: 'Document suivant' }).click(); await p.waitForURL((u) => u.href !== avant); await p.locator('.question').waitFor(); }
    }
    await p.getByRole('link', { name: 'C’était le dernier, retour aux documents' }).click();
    await p.getByRole('heading', { name: 'Tous les documents' }).waitFor();
    await p.locator('.doutes').waitFor({ state: 'detached' });
  });

  await etape('photo recadrée, puis remise entière', async () => {
    await p.goto(adresse);
    await p.getByRole('link', { name: 'Relevé de compte de mars' }).click();
    const image = p.getByRole('img', { name: 'Page 1 du document' }), largeur = () => image.evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0));
    await jusqua(async () => { const l = await largeur(); return l > 0 && l < 800; });
    await inspecter('recadree');
    await bouton('Mal recadrée ? Remettre la photo entière').click();
    await jusqua(async () => (await largeur()) === 900);
    assert.equal(await bouton('Mal recadrée ? Remettre la photo entière').count(), 0);
    await p.goto(adresse);
  });

  await etape('fiche : corriger, annuler, retrouver le passage', async () => {
    await p.getByRole('link', { name: 'Facture d’électricité de mars' }).click();
    const montant = p.getByLabel('Montant total');
    assert.equal(await montant.inputValue(), '84,20\u00a0€');
    await montant.fill('douze');
    await montant.press('Enter');
    await p.getByText('Écrivez un montant').waitFor();
    await montant.fill('1 084,5');
    await montant.press('Enter');
    await avis('Corrigé.');
    await jusqua(async () => (await montant.inputValue()).replace(/\s/g, ' ') === '1 084,50 €');
    await bouton('Annuler').click();
    await jusqua(async () => (await montant.inputValue()) === '84,20\u00a0€');
    await montant.fill('3'); await montant.press('Escape');
    assert.equal(await montant.inputValue(), '84,20\u00a0€');
    const date = p.getByLabel('Date du document');
    await date.fill('2026-03-19'); await date.press('Enter');
    await avis('Corrigé.');
    await p.getByLabel('Rangé dans').selectOption('Banque');
    await avis('Rangé dans Banque.');
    await bouton('Renommer').click();
    await p.getByLabel('Titre du document').fill('Électricité, mars');
    await bouton('Enregistrer').click();
    await p.getByRole('heading', { name: 'Électricité, mars' }).waitFor();
    await inspecter('fiche');
    await p.getByRole('button', { name: /Total à payer/ }).click();
    await p.getByRole('region', { name: 'Contenu de la page 1' }).waitFor();
    assert.equal(await p.evaluate(() => [...CSS.highlights.get('vise')!].map(String).join()), 'Total à payer 84,20 €');
    assert.equal(await p.evaluate(() => CSS.highlights.get('lu')!.size), 3);
    await inspecter('contenu');
    await bouton('Page suivante').click();
    await p.getByText('Relevé du 14 janvier').waitFor();
    await bouton('Page').click();
    await bouton('Agrandir').click();
    await bouton('Taille réelle').click();
    await inspecter('agrandi');
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    const pdf = await contexte.request.get(new URL(await p.getByRole('link', { name: 'Ouvrir le PDF' }).getAttribute('href') as string, adresse).href);
    assert.equal(pdf.headers()['content-type'], 'application/pdf');
  });

  await etape('rechercher', async () => {
    await p.goto(`${adresse}/`);
    await p.getByRole('searchbox').fill('garantie machine à laver');
    await p.getByRole('searchbox').press('Enter');
    await p.locator('.resultats li').first().getByText('Garantie du lave-linge').waitFor();
    await inspecter('recherche');
    await p.getByRole('searchbox').fill('main-d’œuvre');
    await bouton('Rechercher').click();
    await p.locator('.extrait mark').first().waitFor();
    await p.locator('.resultats a').first().click();
    await p.getByText('Page 2 sur 2').waitFor();
    await p.goBack();
    await p.getByRole('navigation', { name: 'Filtrer' }).getByRole('link', { name: 'Santé' }).click();
    await p.waitForURL(/domaine=Sant/);
    await p.goto(`${adresse}/search?q=zzzz&domaine=Autre`);
    await p.locator('h1').waitFor();
  });

  await etape('domaines : créer avec propositions, modifier, supprimer', async () => {
    await p.getByRole('link', { name: 'Gérer les domaines' }).click();
    await p.getByLabel('Nom').fill('Voiture');
    await p.getByLabel('Ce qu’on y range').fill('Entretien, assurance auto, carte grise');
    await bouton('Chercher des documents à y ranger').click();
    await p.getByLabel(/Révision de la voiture/).waitFor();
    await inspecter('domaines');
    await bouton(/^Créer et déplacer 1/).click();
    await avis(/Voiture.*créé, avec 1/);
    await p.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: /Voiture/ }).waitFor();
    await bouton('Modifier Voiture').click();
    await p.getByRole('dialog').getByLabel('Nom').fill('Santé');
    await p.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await p.getByRole('dialog').getByText(/existe déjà/).waitFor();
    await inspecter('domaine-modifier');
    await p.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await p.getByLabel(/Où ranger son document/).selectOption('Achats');
    await bouton('Supprimer le domaine').click();
    await avis(/supprimé/);
    await p.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: /Achats/ }).click();
    await p.locator('.docs').getByText('Révision de la voiture').waitFor();
  });

  await etape('espaces : créer, ranger un envoi, filtrer, déplacer, supprimer', async () => {
    const menu = p.getByRole('navigation', { name: 'Navigation principale' }), filtre = p.getByRole('group', { name: 'Filtrer par espace' });
    await p.goto(adresse);
    assert.equal(await filtre.count(), 0);
    await menu.getByRole('link', { name: 'Espaces' }).click();
    await p.getByLabel('Nom').fill('Pro');
    await bouton('Créer l’espace').click();
    await avis('Espace « Pro » créé.');
    await bouton('Modifier Par défaut').click();
    await p.getByRole('dialog').getByLabel('Nom').fill('Perso');
    await p.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await avis('Espace « Perso » enregistré.');
    await inspecter('espaces');
    await menu.getByRole('link', { name: 'Documents' }).click();
    // Rien ne part avant le choix : fermer la question abandonne l'envoi.
    const saisir = p.locator('input[type=file]').first(), pdf = { name: 'contrat.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdfDepuisImages([papiers[7]!])) };
    await saisir.setInputFiles([pdf]);
    await p.getByRole('heading', { name: 'Dans quel espace ?' }).waitFor();
    await inspecter('espace-choix');
    await bouton('Fermer').click();
    assert.equal((await s.api('GET', '/api/envois')).corps.length, 0);
    await saisir.setInputFiles([pdf]);
    await p.getByRole('dialog').getByRole('button', { name: 'Pro' }).click();
    await avis('1 fichier reçu');
    await s.repos();
    await filtre.getByRole('button', { name: 'Pro' }).click();
    await p.waitForURL(/espaces=2/);
    await jusqua(async () => (await p.locator('.docs tbody tr').count()) === 1);
    await inspecter('espace-filtre');
    // Le filtre suit dans la recherche, où il se change aussi.
    await p.getByRole('searchbox').fill('garantie machine à laver');
    await p.getByRole('searchbox').press('Enter');
    await p.waitForURL(/search.*espaces=2/);
    await jusqua(async () => (await p.locator('.resultats li').getByText('Garantie du lave-linge').count()) === 0);
    await filtre.getByRole('button', { name: 'Perso' }).click();
    await p.locator('.resultats li').first().getByText('Garantie du lave-linge').waitFor();
    assert.equal(await filtre.getByRole('button', { name: 'Pro' }).getAttribute('aria-pressed'), 'false');
    await filtre.getByRole('button', { name: 'Tous les espaces' }).click();
    await inspecter('espace-recherche');
    await p.locator('.resultats a').first().click();
    await p.getByLabel('Espace').selectOption('Pro');
    await avis('Déplacé dans l’espace Pro.');
    await inspecter('espace-fiche');
    await bouton('Annuler').click();
    await jusqua(async () => (await p.getByLabel('Espace').inputValue()) === '1');
    await menu.getByRole('link', { name: 'Espaces' }).click();
    await bouton('Modifier Pro').click();
    await p.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await bouton('Supprimer l’espace').click();
    await avis('Espace « Pro » supprimé.');
    await s.api('DELETE', `/api/documents/${(await s.api('GET', '/api/envois/' + s.base.un<{ id: string }>('SELECT id FROM envoi ORDER BY recu_le DESC LIMIT 1')!.id)).corps.documents[0].id}`);
    // Une adresse gardée avec un espace disparu montre tout.
    await p.goto(`${adresse}/?espaces=2`);
    await p.locator('.docs tbody tr').nth(5).waitFor();
    await menu.getByRole('link', { name: /Achats/ }).click();
  });

  await etape('séparer puis supprimer', async () => {
    await p.locator('.docs').getByRole('link', { name: 'Garantie du lave-linge' }).click();
    await bouton('Pages mal séparées').click();
    await p.locator('.coupes li').nth(5).waitFor();
    assert.equal(await p.getByRole('checkbox', { checked: true }).count(), 3);
    await inspecter('separer');
    await p.getByRole('listitem').filter({ hasText: 'Page 2,' }).getByRole('checkbox').check();
    await bouton('Séparer en 5 documents').click();
    await avis(/séparées/);
    await s.repos();
    await jusqua(async () => (await p.locator('.docs tbody tr').count()) === 7);
    await p.locator('.docs').getByRole('link', { name: 'Quittance de loyer de mars' }).click();
    await bouton('Supprimer').click();
    await p.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await avis('Document supprimé.');
    await jusqua(async () => (await p.locator('.docs tbody tr').count()) === 6);
  });

  await etape('moteur : essai, erreur, plafond', async () => {
    await p.getByRole('link', { name: 'Moteur IA' }).click();
    await p.getByLabel('Clé', { exact: true }).fill('sk-essai-1234');
    await bouton('Enregistrer et tester').first().click();
    await p.getByText('La facture d’exemple est bien lue').waitFor();
    await p.getByText('finit par 1234').waitFor();
    await inspecter('moteur');
    modele.panne = 'Clé refusée';
    await bouton('Enregistrer et tester').first().click();
    await p.getByText(/le test échoue/).waitFor();
    modele.panne = '';
    const sens = p.getByRole('region', { name: 'Recherche par le sens' });
    await sens.getByLabel('Service', { exact: true }).selectOption('autre');
    await sens.getByLabel('Adresse du service').fill('http://127.0.0.1:2/v1');
    await sens.getByLabel('Clé', { exact: true }).fill('sk-sens-5678');
    await sens.getByRole('button', { name: 'Enregistrer et tester' }).click();
    await sens.getByText('la recherche par le sens marche').waitFor();
    await sens.getByText('finit par 5678').waitFor();
    await inspecter('moteur-recherche');
    await sens.getByLabel('Service', { exact: true }).selectOption('meme');
    await sens.getByRole('button', { name: 'Enregistrer et tester' }).click();
    await sens.getByText('la recherche par le sens marche').waitFor();
    assert.equal(await sens.getByLabel('Clé', { exact: true }).count(), 0);
    assert.equal((await s.api('GET', '/api/reglages')).corps.url_recherche, '');
    await p.getByLabel(/Dépense maximale/).fill('2,5');
    await p.getByRole('region', { name: 'Plafond de dépense' }).getByRole('button', { name: 'Enregistrer' }).click();
    await p.getByText(/sur 2,50/).waitFor();
  });

  await etape('Telegram : jeton, liaison, retrait', async () => {
    await p.getByRole('link', { name: 'Telegram' }).click();
    await p.getByLabel('Jeton du bot').fill('faux');
    await bouton('Vérifier').click();
    await p.locator('.champ .erreur').waitFor();
    await inspecter('telegram-erreur');
    await p.getByLabel('Jeton du bot').fill(JETON);
    await bouton('Vérifier').click();
    await p.getByText('@cartafol_test_bot').waitFor();
    await bouton('Afficher le code').click();
    const lien = await p.getByRole('link', { name: 'Ouvrir sur cet appareil' }).getAttribute('href');
    assert.ok(await p.getByRole('img', { name: /Code à scanner/ }).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0));
    await inspecter('telegram');
    tg.compte(7).ecrire(`/start ${new URL(lien!).searchParams.get('start')}`);
    await avis(/Personne 7/);
    await p.getByRole('switch').click();
    await p.getByRole('switch', { checked: true }).waitFor();
    await jusqua(async () => (await s.api('GET', '/api/telegram')).corps.effacer === true);
    await inspecter('telegram-relie');
    await bouton('Retirer l’accès de Personne 7').click();
    await bouton('Afficher le code').waitFor();
    await bouton('Arrêter le bot').click();
    await p.getByLabel('Jeton du bot').waitFor();
  });

  await etape('relier un agent IA avec le texte affiché, puis le retirer', async () => {
    await p.getByRole('link', { name: 'Agents IA' }).click();
    await p.getByLabel('Nom de l’agent').fill('Claude du bureau');
    await inspecter('agents');
    await bouton('Créer l’accès').click();
    await p.getByText('En attente de sa première connexion').waitFor();
    await inspecter('agents-config');
    for (const app of ['Claude Desktop', 'Codex', 'Cursor', 'Une autre application']) { await p.getByLabel('Votre application').selectOption(app); assert.match((await p.locator('.code').textContent())!, /Bearer cartafol_[\w-]{43}/); }
    await bouton('Copier').click();
    await avis('Copié.');
    const [url, entete] = (await p.locator('.code').textContent())!.split('\n');
    assert.equal(url, `${adresse}/mcp`);
    const client = new Client({ name: 'essai', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(url!), { requestInit: { headers: { Authorization: entete!.replace('Authorization: ', '') } } }));
    assert.equal((await client.listTools()).tools.length, 10);
    await client.close();
    await p.getByText('Votre agent est connecté.').waitFor();
    await inspecter('agents-relie');
    await bouton('J’ai fini').click();
    await p.getByText(/Lit et modifie, vu le/).waitFor();
    await bouton('Retirer Claude du bureau').click();
    await p.getByText('Aucun pour l’instant.').waitFor();
  });

  await etape('relier et retirer un téléphone', async () => {
    await p.getByRole('link', { name: 'Téléphones' }).click();
    await p.getByLabel('Adresse que le téléphone utilisera').fill('http://localhost:8080');
    await bouton('Afficher le code').click();
    await p.getByText(/ne peut pas joindre/).waitFor();
    await inspecter('telephones');
    await p.getByLabel('Adresse que le téléphone utilisera').fill('http://192.168.1.20:8080');
    const [r] = await Promise.all([p.waitForResponse(/appareils\/lien/), bouton('Afficher le code').click()]), { lien } = await r.json() as { lien: string };
    assert.equal(new URL(lien).searchParams.get('serveur'), 'http://192.168.1.20:8080');
    assert.ok(await p.getByRole('img', { name: /Code à scanner/ }).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0));
    await inspecter('telephones-code');
    assert.equal((await fetch(`${adresse}/api/appareils`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: new URL(lien).searchParams.get('code'), nom: 'Pixel 9' }) })).status, 201);
    await avis('Pixel 9 est relié.');
    await inspecter('telephones-relie');
    await bouton('Retirer Pixel 9').click();
    await p.getByText('Aucun pour l’instant.').waitFor();
  });

  await etape('téléphone : menu', async () => {
    await p.setViewportSize({ width: 390, height: 844 });
    await bouton('Menu').click();
    if (captures) await p.screenshot({ path: path.join(captures, 'menu-390.png') });
    await p.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Documents' }).click();
    await p.getByRole('heading', { name: 'Tous les documents' }).waitFor();
    assert.equal(await p.locator('nav.ouvert').count(), 0);
    // Le domaine ne change que la fin de l'adresse : le menu doit se fermer aussi.
    await bouton('Menu').click();
    await p.locator('nav.ouvert .domaine').first().click();
    await p.waitForURL(/domaine=/);
    assert.equal(await p.locator('nav.ouvert').count(), 0);
    await p.setViewportSize({ width: 1440, height: 960 });
  });

  await etape('compte : mot de passe, session expirée, connexion', async () => {
    await p.getByRole('link', { name: 'Compte' }).click();
    await p.getByLabel('Mot de passe actuel').fill('faux');
    await p.getByLabel('Nouveau mot de passe').fill('nouveau tiroir');
    await bouton('Changer').click();
    await p.getByRole('alert').waitFor();
    await inspecter('compte');
    await p.getByLabel('Mot de passe actuel').fill('tiroir à papiers');
    await bouton('Changer').click();
    await avis(/Mot de passe changé/);
    await contexte.clearCookies();
    await p.getByRole('link', { name: 'Domaines' }).or(p.getByRole('link', { name: 'Documents', exact: true })).first().click();
    await p.getByRole('heading', { name: 'Connectez-vous' }).waitFor({ timeout: 20_000 });
    await inspecter('connexion');
    await p.getByLabel('Mot de passe', { exact: true }).fill('nouveau tiroir');
    await bouton('Se connecter').click();
    await p.getByRole('heading', { name: 'Tous les documents' }).waitFor();
    await p.goto(`${adresse}/documents/9999`);
    await p.getByRole('heading', { name: 'Ce document n’existe plus' }).waitFor();
    await p.goto(`${adresse}/account`);
    await bouton('Se déconnecter').click();
    await p.getByRole('heading', { name: 'Connectez-vous' }).waitFor();
  });
} catch (e) { console.error(e); process.exitCode = 1; } finally {
  await nav.close(); await s.fermer(); tg.fermer(); fs.rmSync(dossier, { recursive: true, force: true });
}
for (const [titre, liste] of [['Erreurs dans la console', alertes], ['Défauts', defauts]] as const) if (liste.length) { process.exitCode = 1; console.log(`\n${titre} :\n${[...new Set(liste)].join('\n')}`); }
