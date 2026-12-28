/** Les écrans du web dans chaque langue traduite : aucun texte resté en français ou en anglais, rien ne déborde. « node web/test/languages.ts de es » pour en choisir. */
import fs from 'node:fs';
import { CODES, LANGUES, traduire, type Cle, type Langue } from '@cartafol/core/shared/i18n.ts';
import { FICHIERS } from '@cartafol/core/shared/translations.ts';
import { chromium, type Browser } from 'playwright-core';
import { fauxTelegram } from '../../server/test/fake-telegram.ts';
import { demarrer, dossierTemporaire, jusqua } from '../../server/test/helpers.ts';
import { creerInspecteur } from './inspect.ts';
import { dessiner, fauxModele } from './papers.ts';

const captures = process.env.SCREENSHOTS;
if (captures) fs.mkdirSync(captures, { recursive: true });
const net = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ').trim();
const motif = (x: string) => new RegExp(`^${x.replace(/<\/?\w>/g, '').replace(/[.*+?^$()[\]\\|]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`);
const formes = (textes: string[]) => textes.flatMap((x) => x.split('##')[0]!.split(/(?<=\S)\|(?=\S)/)).map(net);

const visiter = async (nav: Browser, papiers: Awaited<ReturnType<typeof dessiner>>, l: Langue) => {
  const dossier = dossierTemporaire(), modele = fauxModele(), tg = await fauxTelegram(), defauts: string[] = [];
  const s = await demarrer(dossier, modele, 8, { TELEGRAM_URL: tg.env.TELEGRAM_URL, OPENROUTER_URL: 'http://127.0.0.1:1/v1' }), adresse = await s.app.listen({ host: '127.0.0.1', port: 0 });
  const p = await (await nav.newContext({ viewport: { width: 1440, height: 960 }, locale: LANGUES[l].locale })).newPage(), t = (c: Cle, n?: object) => net(traduire(l, c, n as never));
  p.setDefaultTimeout(15_000); p.on('pageerror', (e) => defauts.push(String(e)));
  // Un texte est oublié s'il est connu en français ou en anglais, et n'est pas aussi un texte de cette langue.
  const siens = new Set(formes(Object.values(FICHIERS[l].textes))), ailleurs = formes([...Object.keys(FICHIERS.en.textes), ...Object.values(FICHIERS.en.textes)]).filter((x) => !siens.has(x) && /\p{L}{3}/u.test(x.replace(/\{\w+\}/g, ''))).map(motif), les = [...siens].map(motif);
  const mesurer = creerInspecteur(p, defauts, captures), bouton = (c: Cle) => p.getByRole('button', { name: t(c), exact: true });
  const voir = async (nom: string) => {
    const textes = await p.evaluate(() => { const r: string[] = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!w.currentNode.parentElement?.closest('script,style,.contenu,.extrait,.source,.valeurs label,option')) r.push(w.currentNode.nodeValue!); for (const e of document.querySelectorAll('*')) for (const a of ['aria-label', 'placeholder', 'alt', 'title']) if (e.hasAttribute(a)) r.push(e.getAttribute(a)!); return r; });
    for (const x of new Set(textes.map(net))) if (x && ailleurs.some((r) => r.test(x)) && !les.some((r) => r.test(x))) defauts.push(`${l} ${nom} : pas traduit, « ${x} »`);
    await mesurer(`${l}-${nom}`);
  };
  try {
    await p.goto(adresse); await p.getByRole('heading', { name: t('Choisissez un mot de passe') }).waitFor(); await voir('01-password');
    await p.getByLabel(t('Mot de passe'), { exact: true }).fill('un tiroir à papiers'); await p.getByLabel(t('Le même, pour vérifier')).fill('un tiroir à papiers'); await bouton('Continuer').click();
    await p.getByRole('heading', { name: t('Dans quelle langue ranger vos documents ?') }).waitFor(); await p.getByText(FICHIERS[l].redaction.titre).waitFor(); await voir('02-language');
    await bouton('Commencer').click(); await p.getByText(t('Aucun document pour l’instant. Ajoutez une photo ou un PDF, ou déposez vos fichiers n’importe où sur cette page.')).waitFor(); await voir('03-empty');
    modele.noms = Object.fromEntries(FICHIERS.fr.depart.domaines.map(([nom], i) => [nom, FICHIERS[l].depart.domaines[i]![0]]));
    await s.api('POST', '/api/espaces', { nom: 'B2' }); await p.reload(); await p.getByRole('heading', { level: 1 }).waitFor(); await p.waitForLoadState('networkidle');
    await p.locator('input[type=file]').first().setInputFiles([1, 2, 3, 4, 5, 6, 7].map((n) => ({ name: `photo ${n}.jpg`, mimeType: 'image/jpeg', buffer: papiers[n]! })));
    await p.getByRole('dialog').waitFor(); await voir('04-which-space'); await p.getByRole('dialog').getByRole('button', { name: FICHIERS[l].depart.espace }).click();
    await jusqua(() => s.base.un('SELECT 1 FROM envoi')); await s.repos(); await p.goto(adresse); await p.locator('.docs tbody a').first().waitFor(); await voir('05-documents');
    await p.goto(`${adresse}/review`); await p.locator('.question').waitFor(); await voir('06-question');
    await p.goto(`${adresse}/documents/1`); await p.locator('.valeurs').waitFor(); await voir('07-document');
    await bouton('Pages mal séparées').click(); await p.locator('.coupes li').first().waitFor(); await voir('08-split'); await p.keyboard.press('Escape');
    await bouton('Supprimer').click(); await p.getByRole('dialog').waitFor(); await voir('09-delete'); await p.keyboard.press('Escape');
    await p.goto(`${adresse}/search?q=garantie`); await p.locator('.resultats li').first().waitFor(); await voir('10-search');
    for (const [nom, chemin, titre] of [['11-categories', 'domains', 'Domaines'], ['12-spaces', 'spaces', 'Espaces'], ['13-engine', 'engine', 'Qui lit vos documents ?'], ['14-phones', 'phones', 'Relier un téléphone'], ['15-telegram', 'telegram', 'Utiliser Cartafol depuis Telegram'], ['16-agents', 'agents', 'Relier un agent IA'], ['17-account', 'account', 'Compte'], ['18-not-found', 'nulle-part', 'Cette page n’existe pas']] as [string, string, Cle][]) {
      await p.goto(`${adresse}/${chemin}`); await p.getByRole('heading', { name: t(titre), exact: true }).first().waitFor(); await p.waitForLoadState('networkidle'); await voir(nom);
    }
    await p.goto(`${adresse}/agents`); await p.getByLabel(t('Nom de l’agent')).fill('Claude'); await bouton('Créer l’accès').click(); await p.locator('.code').waitFor(); await p.getByLabel(t('Votre application')).selectOption('Claude Desktop'); await voir('19-agent-access');
    console.log(`✔ ${LANGUES[l].nom}`);
  } catch (e) { defauts.push(`${l} : ${e}`); if (captures) await p.screenshot({ path: `${captures}/${l}-echec.png` }); } finally { await p.context().close(); await s.fermer(); tg.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); }
  return defauts;
};

const choisies = process.argv.slice(2), nav = await chromium.launch({ channel: process.env.TEST_BROWSER ?? 'msedge' });
const papiers = await dessiner(nav), aFaire = CODES.filter((l) => (choisies.length ? choisies.includes(l) : l !== 'fr' && l !== 'en')), defauts: string[] = [];
// Quatre langues à la fois : assez pour aller vite, sans étouffer la machine quand il y en aura vingt.
await Promise.all(Array.from({ length: 4 }, async () => { for (let l = aFaire.shift(); l; l = aFaire.shift()) defauts.push(...await visiter(nav, papiers, l)); }));
await nav.close();
if (defauts.length) { process.exitCode = 1; console.log(`\nDéfauts :\n${[...new Set(defauts)].join('\n')}`); }
