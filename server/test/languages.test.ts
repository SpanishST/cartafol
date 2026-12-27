import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { MoteurIndisponible } from '@cartafol/core/engine.ts';
import { choisirLangue, CODES, LANGUES, morceler, traduire, type Fichiers } from '@cartafol/core/shared/i18n.ts';
import en from '@cartafol/core/shared/locales/en.ts';
import { dollars, jour, lireMontant, montant, raison } from '@cartafol/core/shared/text.ts';
import { FICHIERS } from '@cartafol/core/shared/translations.ts';
import { enLangue } from '../src/i18n.ts';
import { fauxTelegram } from './fake-telegram.ts';
import { demarrer, DIM, dossierTemporaire, fauxMoteur, jusqua, photos } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage) await f(); });
const nouveau = async (env: Record<string, string> = {}, relier?: (l: string) => void) => {
  const dossier = dossierTemporaire(), moteur = fauxMoteur(), consignes: string[] = [], demander = moteur.demander.bind(moteur);
  moteur.demander = (d) => { consignes.push(d.consigne); return demander(d); };
  const s = await demarrer(dossier, moteur, DIM, env, relier);
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const en = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object, l = 'en-US,en;q=0.9') => { const r = await s.app.inject({ method, url, headers: { authorization: `Bearer ${s.jeton}`, 'accept-language': l }, ...(payload ? { payload } : {}) }); return { code: r.statusCode, corps: r.json() }; };
  return { ...s, moteur, consignes, en };
};
const racine = path.resolve(import.meta.dirname, '../..');
const sources = (d: string): string => fs.readdirSync(path.join(racine, d), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !e.parentPath.includes('locales')).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8')).join('\n').replaceAll('\\n', '\n');

/** Combien de formes une langue distingue : « page|pages » en a deux. */
const formes = (l: keyof typeof FICHIERS) => new Set(Array.from({ length: 1001 }, (_, n) => FICHIERS[l].pluriel(n))).size;

test('textes de chaque langue : mêmes trous, mêmes balises, bon nombre de formes, aucun texte oublié là', () => {
  const code = ['core/src', 'server/src', 'web/src', 'mobile/src'].map(sources).join('\n');
  for (const cle of Object.keys(en.textes)) assert.ok(code.includes(`'${cle}'`), `texte inutilisé : ${cle}`);
  const noms = (t: string) => [...new Set(t.match(/\{\w+\}|<\/?\w>/g))].sort().join(), commandes = (t: string) => (t.match(/(?<![\w<:/])\/[a-z]+/g) ?? []).join();
  for (const l of CODES) for (const [fr, texte] of Object.entries(FICHIERS[l].textes)) {
    assert.ok(texte.trim(), `${l}, vide : ${fr}`);
    assert.equal(noms(texte), noms(fr), `${l} : ${fr}`);
    assert.equal(texte.split('|').length, /\S\|\S/.test(fr) ? formes(l) : texte.split('|').length, `${l}, nombre de formes : ${fr}`);
    assert.equal(commandes(texte), commandes(en.textes[fr as keyof typeof en.textes]), `${l}, commandes du bot : ${fr}`);
  }
});

test('règles de chaque langue : pluriels, contenu de départ', () => {
  for (const l of CODES) {
    const { pluriel, depart, redaction } = FICHIERS[l], cldr = new Intl.PluralRules(LANGUES[l].locale), vus = new Map<string, number>();
    for (let n = 0; n <= 200; n++) { const c = cldr.select(n); assert.equal(pluriel(n), vus.get(c) ?? pluriel(n), `${l}, pluriel de ${n}`); vus.set(c, pluriel(n)); }
    assert.equal(new Set(vus.values()).size, vus.size, `${l} : une forme par catégorie (${[...vus.keys()]})`);
    assert.deepEqual([...new Set(vus.values())].sort(), [...vus.keys()].map((_, i) => i), `${l} : formes numérotées depuis 0`);
    assert.equal(new Set(depart.domaines.map(([nom]) => nom.toLowerCase())).size, 9, l);
    assert.match(redaction.illisible, /^\[.+\]$/);
  }
});

test('une langue à trois formes, encore incomplète : l’anglais prend le relais', () => {
  const polonais = { ...en, pluriel: (n: number) => (n === 1 ? 0 : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 1 : 2), textes: { '{n} page|{n} pages': '{n} strona|{n} strony|{n} stron' } };
  // Le polonais prend ici la place de l'anglais, puis l'anglais sert de secours à une langue vide.
  const pl = { fr: FICHIERS.fr, en: polonais } as Fichiers;
  assert.deepEqual([1, 3, 5, 12, 22].map((n) => traduire('en', '{n} page|{n} pages', { n }, false, pl)), ['1 strona', '3 strony', '5 stron', '12 stron', '22 strony']);
  assert.equal(traduire('xx' as 'en', '{n} page|{n} pages', { n: '0' }, false, { ...FICHIERS, xx: { ...polonais, textes: {} } } as Fichiers), '0 pages');
  assert.equal(traduire('en', 'texte inconnu', {}, false, pl), 'texte inconnu');
  const codes = ['fr', 'en', 'pt-BR', 'pt', 'zh-Hans'];
  assert.deepEqual(['pt-br', 'pt-PT', 'pt_BR.UTF-8', 'zh-CN,en', 'fr-CA', 'nl,pt;q=0.5', 'nl'].map((x) => choisirLangue(x, codes)), ['pt-BR', 'pt', 'pt-BR', 'zh-Hans', 'fr', 'pt', 'en']);
});

test('choix de la langue, pluriels, nombres, dates', () => {
  assert.deepEqual(['fr-CA,en;q=0.8', 'xx-XX,fr;q=0.7', 'xx', '*', '', undefined, 'fr_FR.UTF-8', 'EN'].map((x) => choisirLangue(x)), ['fr', 'fr', 'en', null, null, null, 'fr', 'en']);
  assert.deepEqual([0, 1, 2].map((n) => traduire('fr', '{n} page|{n} pages', { n })), ['0 page', '1 page', '2 pages']);
  assert.deepEqual([0, 1, 2].map((n) => traduire('en', '{n} page|{n} pages', { n })), ['0 pages', '1 page', '2 pages']);
  assert.equal(traduire('fr', 'Annuler##correction'), 'Annuler');
  assert.deepEqual(morceler('avant <a>lien</a> puis <b>gras</b>'), [{ t: 'avant ' }, { balise: 'a', t: 'lien' }, { t: ' puis ' }, { balise: 'b', t: 'gras' }]);
  assert.deepEqual(enLangue('fr', () => [jour('2026-03-01'), montant('1284.5', '€'), dollars(0.0021), lireMontant('1 284,50 €'), lireMontant('1,284'), lireMontant('1.284'), lireMontant('1.284,50'), raison('prix : date impossible')]), ['1er mars 2026', '1\u202f284,50\u00a0€', '0,0021\u00a0$', '1284.50', null, '1284', '1284.50', 'Prix à confirmer']);
  assert.deepEqual(enLangue('en', () => [jour('2026-03-01'), montant('1284.5', '€'), dollars(0.0021), lireMontant('€1,284.50'), lireMontant('1,284'), lireMontant('84,20'), raison('price : date impossible')]), ['1 March 2026', '€1,284.50', '$0.0021', '1284.50', '1284', '84.20', 'Price to confirm']);
});

test('chacun reçoit les messages dans sa langue, même en même temps', async () => {
  const s = await nouveau();
  assert.equal((await s.en('GET', '/api/documents/9')).corps.erreur, 'Unknown document.');
  assert.equal((await s.en('GET', '/api/documents/9', undefined, 'fr')).corps.erreur, 'Document inconnu.');
  assert.match((await s.en('PATCH', '/api/reglages', { modele: ' ' })).corps.erreur, /enter a model/);
  assert.match((await s.en('PATCH', '/api/reglages', { plafond: 'x' })).corps.erreur, /expected number, received string/);
  assert.match((await s.en('PATCH', '/api/reglages', { plafond: 'x' }, 'fr')).corps.erreur, /nombre attendu, chaîne/);
  assert.match((await s.en('POST', '/api/domaines', { nom: 'Santé', description: 'x' })).corps.erreur, /“Santé” already exists/);
  const l = await Promise.all(Array.from({ length: 30 }, (_, i) => s.en('POST', '/api/domaines', { nom: 'Santé', description: 'x' }, i % 2 ? 'fr' : 'en')));
  l.forEach((r, i) => assert.match(r.corps.erreur, i % 2 ? /existe déjà/ : /already exists/));
});

test('une erreur gardée en base se traduit à la lecture', async () => {
  const s = await nouveau();
  const { corps } = await s.envoyer([Buffer.from('%PDF-1.4 rien')]);
  await s.repos();
  assert.equal((await s.en('GET', `/api/envois/${corps.id}`)).corps.erreur, 'This PDF cannot be read.');
  assert.equal((await s.api('GET', `/api/envois/${corps.id}`)).corps.erreur, 'PDF illisible.');
  s.base.faire('UPDATE envoi SET erreur = ? WHERE id = ?', 'écrit par une ancienne version', corps.id);
  assert.equal((await s.en('GET', `/api/envois/${corps.id}`)).corps.erreur, 'écrit par une ancienne version');
  s.moteur.avant = () => { throw new MoteurIndisponible({ m: 'Clé OpenRouter absente : saisissez-la dans Cartafol, page Moteur IA.' }); };
  const e = await s.envoyer(await photos(1));
  await jusqua(async () => (await s.en('GET', `/api/envois/${e.corps.id}`)).corps.attente);
  assert.match((await s.en('GET', `/api/envois/${e.corps.id}`)).corps.attente, /^No OpenRouter key/);
  assert.match((await s.en('GET', '/api/etat')).corps.taches[0].erreur, /^No OpenRouter key/);
  s.moteur.avant = () => {};
});

test('la langue des domaines et des fiches se choisit après le premier mot de passe', async () => {
  const s = await nouveau(), noms = async () => (await s.api('GET', '/api/domaines')).corps.map((d: any) => d.nom);
  // Le mot de passe seul ne décide de rien, même depuis un navigateur en anglais.
  assert.deepEqual((await s.app.inject({ method: 'POST', url: '/api/session', headers: { 'accept-language': 'en-GB' }, payload: { motdepasse: 'drawer of papers' } })).json(), { configure: true, connecte: true, langue_choisie: false });
  assert.equal((await noms())[0], 'Logement');
  await s.en('PATCH', '/api/reglages', { langue: 'en' });
  assert.equal((await s.en('GET', '/api/session')).corps.langue_choisie, true);
  assert.equal((await s.api('GET', '/api/espaces')).corps[0].nom, 'Default');
  assert.deepEqual(await noms(), ['Housing', 'Health', 'Vehicle', 'Bank', 'Taxes', 'Work', 'Family', 'Purchases', 'Other']);
  assert.equal((await s.api('GET', '/api/reglages')).corps.langue, 'en');
  // Le faux modèle répond un domaine français : il n'existe plus, le document va dans « Other ».
  s.moteur.demander = ((d) => { s.consignes.push(d.consigne); return Promise.resolve({ valeur: d.schema.parse(d.nom === 'extraction' ? { pages: [{ contenu: 'Bill, total €84.20', debut_document: true }] } : { titre: ' ', description: 'Power', type: 'invoice', domaine: 'Housing', emetteur: 'Val', date_document: '2026-03-18', dates_possibles: [], champs: [{ cle: 'total amount', nature: 'montant', valeur: '48.20', page: 1, citation: 'total €84.20' }] }), usage: { cout: 0, entree: 0, sortie: 0, ms: 0 } }); }) as typeof s.moteur.demander;
  await s.envoyer(await photos(1)); await s.repos();
  assert.ok(s.consignes.every((c) => /anglais/.test(c)) && s.consignes.length === 2);
  const { corps: d } = await s.en('GET', '/api/documents/1');
  assert.deepEqual([d.titre, d.domaine, d.question.question, d.question.detail, d.question.choix.map((c: any) => c.libelle)], ['Untitled document', 'Housing', 'What is the correct total amount?', 'It says “total €84.20”', ['€84.20', '€48.20']]);

  // Un domaine modifié garde son nom, le document reste rangé, et une correction s'annule encore.
  const autre = (await s.api('GET', '/api/domaines')).corps;
  await s.api('PATCH', `/api/domaines/${autre[1].id}`, { description: 'mes ordonnances' });
  const { corps: c } = await s.api('PATCH', '/api/documents/1', { domaine: 'Bank' });
  await s.api('PATCH', '/api/reglages', { langue: 'fr' });
  assert.deepEqual((await noms()).slice(0, 4), ['Logement', 'Health', 'Véhicule', 'Banque']);
  assert.equal((await s.api('GET', '/api/documents/1')).corps.domaine, 'Banque');
  assert.equal((await s.api('POST', `/api/corrections/${c.corrections[0]}/annuler`)).corps.domaine, 'Logement');
  assert.equal((await s.api('PATCH', `/api/domaines/${autre[8].id}`, { nom: 'Divers' })).code, 409);
});

test('CARTAFOL_LANGUAGE dans .env vaut dès le premier démarrage', async () => {
  const s = await nouveau({ CARTAFOL_LANGUAGE: 'en' });
  assert.equal((await s.api('GET', '/api/domaines')).corps[0].nom, 'Housing');
  assert.equal((await s.api('GET', '/api/documents/9')).corps.erreur, 'Unknown document.', 'sans en-tête, la langue du serveur');
  assert.equal((await s.api('GET', '/api/session')).corps.langue_choisie, true, 'la question n’est pas posée');
});

test('Telegram : la langue du compte, puis celle qu’il choisit', async () => {
  const tg = await fauxTelegram();
  let lien = '';
  const s = await nouveau(tg.env, (l) => { lien = l; });
  menage.push(() => tg.fermer());
  await jusqua(() => lien);
  const moi = tg.compte(7, 'en-US'), elle = tg.compte(8, 'fr');
  moi.ecrire(`/start ${lien.split('start=')[1]}`);
  await moi.lire(/Your account is linked[\s\S]*\/recent/);
  const menu = () => tg.appels.findLast((a) => a.methode === 'setMyCommands' && a.corps.scope.chat_id === 7)!.corps.commands[0].command;
  assert.equal(menu(), 'search');
  elle.ecrire(`/start ${(await s.api('POST', '/api/telegram/lien')).corps.lien.split('start=')[1]}`);
  await elle.lire(/Votre compte est relié/);
  const [p1, , , p4] = await photos(1, 2, 3, 4);
  moi.photo(p1!); elle.photo(p4!);
  await moi.lire(/1 file received[^]*Another page/); moi.toucher('Done');
  await elle.lire(/1 fichier reçu/); elle.toucher('Terminé');
  assert.match((await moi.lire(/Filed in/)).texte, /18 March 2026, 1 page\nMontant total: €84\.20\nFiled in <b>Logement<\/b>/);
  assert.match((await elle.lire(/Quel est le bon prix/)).texte, /Il est écrit « Prix 449,00 € »/);
  moi.toucher('Correct'); await jusqua(() => moi.visibles().some((m) => m.boutons.some((k) => k.text === 'Write the correction')));
  moi.ecrire('/recent'); await moi.lire(/to review/);
  moi.ecrire('/derniers'); await moi.lire(/to review/, moi.dernier()!.id);
  moi.ecrire('/language'); await moi.lire(/Which language/); moi.toucher('Français');
  await moi.lire(/Envoyez-moi une photo/);
  assert.equal(menu(), 'chercher');
  moi.ecrire('/xyz'); await moi.lire(/Je ne connais pas cette commande/);
});
