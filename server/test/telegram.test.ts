import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { MoteurIndisponible } from '@cartafol/core/engine.ts';
import { pdfDepuisImages } from '@cartafol/core/pdf.ts';
import { lireConfig } from '../src/config.ts';
import { creerServeur } from '../src/server.ts';
import { fauxTelegram, JETON } from './fake-telegram.ts';
import { classerTexte, demarrer, DIM, dossierTemporaire, fauxMoteur, jusqua, lirePage, numeroLu, photos } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage) await f(); });
const nouveau = async (env: Record<string, string> = {}) => {
  const dossier = dossierTemporaire(), moteur = fauxMoteur(), tg = await fauxTelegram();
  let s!: Awaited<ReturnType<typeof demarrer>>, lien = '';
  const lancer = async () => { s = await demarrer(dossier, moteur, DIM, { ...tg.env, ...env }, (l) => { lien = l; }); };
  await lancer();
  await jusqua(() => lien);
  menage.push(async () => { await s.fermer(); tg.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const code = lien.split('start=')[1]!, moi = tg.compte(7);
  const relier = async () => { moi.ecrire(`/start ${code}`); await moi.lire(/Votre compte est relié/); };
  /** Attend le compteur, puis touche « Terminé ». */
  const terminer = async (n: number, apres = 0) => { const m = await moi.lire(new RegExp(`${n} fichiers? reçu`), apres); moi.toucher('Terminé', m); return m.id; };
  return { dossier, moteur, tg, moi, code, relier, terminer, s: () => s, relancer: async () => { await s.fermer(); await lancer(); } };
};
const restes = (d: string) => (fs.existsSync(`${d}/inbox`) ? fs.readdirSync(`${d}/inbox`).length : 0);

test('liaison : un code, une fois ; un inconnu ou un groupe ne reçoit rien', { concurrency: true }, async () => {
  const t = await nouveau(), inconnu = t.tg.compte(99);
  inconnu.ecrire('/start'); inconnu.ecrire('/start mauvais-code'); inconnu.ecrire('bonjour'); inconnu.photo((await photos(1))[0]!);
  await t.relier();
  inconnu.ecrire(`/start ${t.code}`); // déjà servi
  t.moi.ecrire('/derniers', { chat: { id: -5, type: 'group', title: 'g' } });
  t.moi.ecrire('/aide');
  await t.moi.lire(/revoir les derniers/, t.moi.dernier()!.id);
  assert.deepEqual([...new Set(t.tg.messages.map((m) => m.chat))], [7]);
  assert.deepEqual([...new Set(t.tg.appels.filter((a) => a.corps.chat_id).map((a) => a.corps.chat_id))], [7]);
  assert.equal(t.tg.appels.some((a) => a.methode === 'getFile'), false, 'la photo d’un inconnu n’est pas téléchargée');
  // Retirer le compte le rend inconnu.
  const [c] = (await t.s().api('GET', '/api/telegram')).corps.comptes;
  assert.equal((await t.s().api('DELETE', `/api/telegram/comptes/${c.id}`)).code, 200);
  const n = t.tg.messages.length;
  t.moi.ecrire('/aide');
  await jusqua(() => t.tg.enAttente() === 0);
  assert.equal(t.tg.messages.length, n);
});

test('un album devient un document, se retrouve, s’ouvre et se corrige', { concurrency: true }, async () => {
  const t = await nouveau();
  await t.relier();
  const [premier] = (await photos(1, 2, 3)).map((p) => t.moi.photo(p));
  await t.terminer(3);
  const carte = await t.moi.lire(/Facture d’électricité/);
  assert.match(carte.texte, /3 pages/);
  assert.match(carte.texte, /18 mars 2026/);
  assert.match(carte.texte, /Montant total : 84,20\s€/);
  assert.equal(carte.repondreA, premier);
  await jusqua(() => !t.moi.visibles().some((m) => /Je lis/.test(m.texte)));
  assert.equal(restes(t.dossier), 0);

  t.moi.ecrire('note de courant');
  const trouve = await t.moi.lire(/1\. Facture/);
  assert.match(trouve.texte, /Logement, page 1/);
  t.moi.toucher('Ouvrir 1', trouve);
  await jusqua(() => t.moi.dernier()!.fichier);
  const pdf = t.moi.dernier()!;
  assert.equal(pdf.fichier!.nom, 'Facture d’électricité de mars.pdf');
  assert.equal(pdf.fichier!.contenu.toString('latin1').match(/\/Type\/Page\//g)!.length, 3);

  // Corriger en répondant au PDF, puis annuler.
  t.moi.ecrire('Range-le dans Banque', { repondreA: pdf.id });
  assert.match((await t.moi.lire(/C’est corrigé/)).texte, /Rangé dans <b>Banque/);
  t.moi.toucher('Annuler cette correction');
  await t.moi.lire(/Rangé dans <b>Logement/, pdf.id);
  assert.equal(t.s().base.un('SELECT 1 FROM correction'), undefined);

  // Nom de domaine seul : pas besoin du modèle. Par les boutons aussi.
  t.moteur.avant = () => { throw new MoteurIndisponible('panne'); };
  t.moi.ecrire('impôts', { repondreA: carte.id });
  await t.moi.lire(/Rangé dans <b>Impôts/);
  t.moi.ecrire('la date est le 12 mars', { repondreA: carte.id });
  await t.moi.lire(/modèle ne répond pas/);
  t.moteur.avant = () => {};
  t.moi.toucher('Changer de domaine', pdf);
  await jusqua(() => pdf.boutons.some((k) => k.text === 'Santé'));
  t.moi.toucher('Santé', pdf);
  await jusqua(() => /Santé/.test(pdf.texte));

  t.moi.ecrire('date impossible', { repondreA: carte.id });
  await t.moi.lire(/pas compris la correction/);
  t.moi.toucher('Corriger', pdf);
  await jusqua(() => pdf.boutons.some((k) => k.text === 'Écrire la correction'));
  t.moi.toucher('Écrire la correction', pdf);
  const invite = await t.moi.lire(/Que faut-il corriger/);
  assert.equal(invite.force, true);
  t.moi.ecrire('la date est le 12 mars', { repondreA: invite.id });
  await t.moi.lire(/12 mars 2026/, invite.id);

  t.moi.toucher('Supprimer', pdf);
  await jusqua(() => pdf.boutons.some((k) => k.text === 'Supprimer pour de bon'));
  t.moi.toucher('Supprimer pour de bon', pdf);
  await jusqua(() => /^Supprimé/.test(pdf.texte));
  t.moi.toucher('Voir le PDF', carte);
  await jusqua(() => t.tg.appels.some((a) => a.methode === 'answerCallbackQuery' && /inconnu/.test(a.corps.text)));
});

test('une photo : une autre page, ou terminé ; un PDF part seul', { concurrency: true }, async () => {
  const t = await nouveau(), [p1, p2, p4] = await photos(1, 2, 4);
  await t.relier();
  t.moi.photo(p1!);
  const q = await t.moi.lire(/1 fichier reçu[^]*Une autre page/);
  assert.deepEqual(q.boutons.map((k) => k.text), ['Ajouter une page', 'Terminé', 'Tout annuler']);
  await new Promise((ok) => setTimeout(ok, 600)); // quatre fois le délai des PDF
  assert.equal(t.moteur.appels.length, 0, 'sans réponse, rien n’est lu');
  t.moi.photo(p2!); // sans toucher de bouton
  await t.moi.lire(/2 fichiers reçus/);
  t.moi.toucher('Terminé');
  assert.match((await t.moi.lire(/Facture d’électricité/)).texte, /2 pages/);
  await jusqua(() => !t.moi.visibles().some((m) => /fichiers? reçus?|Je lis/.test(m.texte)));

  t.moi.photo(p4!);
  await t.moi.lire(/1 fichier reçu/, q.id);
  t.moi.toucher('Ajouter une page');
  const d = await t.moi.lire(/1 fichier reçu[^]*Envoyez la suite/);
  assert.ok(d.boutons.some((k) => k.text === 'Tout annuler'));
  t.moi.toucher('Tout annuler', d);
  await t.moi.lire(/rien n’a été gardé/);
  assert.equal(restes(t.dossier), 0);

  t.moi.fichier(Buffer.from(await pdfDepuisImages([p4!])), 'garantie.PDF');
  await t.moi.lire(/Garantie du lave-linge/);
  assert.equal(t.s().base.un<{ n: number }>('SELECT count(*) n FROM document')!.n, 2);
});

test('long dossier en plusieurs fois, puis pages recoupées', { concurrency: true }, async () => {
  const t = await nouveau();
  await t.relier();
  t.moi.ecrire('/add');
  await t.moi.lire(/en plusieurs fois si besoin. Je les lis/);
  for (const p of await photos(1, 2, 3)) t.moi.photo(p);
  await t.moi.lire(/3 fichiers reçus/);
  for (const p of await photos(4, 5, 6)) t.moi.photo(p);
  await t.moi.lire(/6 fichiers reçus/);
  await jusqua(() => t.moi.visibles().filter((m) => /reçus|en plusieurs fois si besoin\. Je les lis/.test(m.texte)).length === 1); // un seul compteur
  assert.equal(t.moteur.appels.length, 0, 'rien n’est lu avant « Terminé »');
  t.moi.toucher('Retirer le dernier');
  await t.moi.lire(/5 fichiers reçus/);
  t.moi.toucher('Terminé'); t.moi.toucher('Terminé');
  const r = await t.moi.lire(/2 documents trouvés dans vos 5 pages/);
  assert.match(r.texte, /1\. Facture d’électricité de mars, 3 pages, dans <b>Logement<\/b>\n2\. Garantie du lave-linge, 2 pages, dans <b>Achats<\/b>, à vérifier/);

  const lectures = t.moteur.appels.filter((a) => a === 'extraction').length;
  t.moi.toucher('Mal séparés ?');
  const q = await t.moi.lire(/première page de chaque document/);
  t.moi.ecrire('1, 9', { repondreA: q.id });
  await t.moi.lire(/n’a que 5 pages/);
  t.moi.ecrire('1, 3', { repondreA: q.id });
  const r2 = await t.moi.lire(/2 documents trouvés/, q.id);
  assert.match(r2.texte, /mars, 2 pages.*\n2\..*3 pages/);
  t.moi.toucher('Mal séparés ?', r2);
  await t.moi.lire(/première page de chaque/, r2.id);
  t.moi.toucher('Un seul document');
  assert.match((await t.moi.lire(/Facture d’électricité/, r2.id)).texte, /5 pages/);
  assert.equal(t.moteur.appels.filter((a) => a === 'extraction').length, lectures, 'les images ne sont pas relues');
  assert.equal(t.s().base.un<{ n: number }>('SELECT count(*) n FROM document')!.n, 1);
});

test('questions : date peu lisible, montant douteux, passage illisible', { concurrency: true }, async () => {
  const t = await nouveau();
  await t.relier();
  const d = t.moteur.demander;
  t.moteur.demander = async (x) => {
    if (x.nom === 'classement' && x.texte.includes('Électricité')) return { valeur: x.schema.parse({ ...classerTexte(x.texte), date_document: '', dates_possibles: ['2026-02-11', '2026-02-17', 'n’importe quoi'], emetteur: '' }), usage: { cout: 0, entree: 0, sortie: 0, ms: 0 } };
    if (x.nom === 'extraction' && (await numeroLu(x.images![0]!)) === 1) return { valeur: x.schema.parse({ pages: [{ ...lirePage(1), contenu: 'Électricité <du> Val & Cie\nLe 1[illisible] février 2026\nTotal à payer 84,20 €' }] }), usage: { cout: 0, entree: 0, sortie: 0, ms: 0 } };
    return d.call(t.moteur, x) as never;
  };
  const [p1, p4] = await photos(1, 4);
  t.moi.photo(p1!);
  await t.terminer(1);
  const q = await t.moi.lire(/De quel jour date ce document/);
  assert.match(q.texte, /« Le 1\[illisible\] février 2026 »/);
  assert.match(q.texte, /renvoyez la photo comme fichier/);
  t.moi.fichier(p4!, 'garantie.png');
  await t.terminer(1, q.id);
  const q2 = await t.moi.lire(/Quel est le bon prix/);
  assert.deepEqual(q2.boutons.slice(0, 2).map((k) => k.text), ['449,00\u00a0€', '494,00\u00a0€']);
  assert.doesNotMatch(q2.texte, /renvoyez la photo/);

  t.moi.toucher('17 février 2026', q);
  await jusqua(() => /Qui a envoyé/.test(q.texte));
  t.moi.toucher('Je ne sais pas', q);
  await jusqua(() => /17 février 2026/.test(q.texte) && /Rangé dans/.test(q.texte));
  t.moi.toucher('Question suivante', q);
  const q3 = await t.moi.lire(/Quel est le bon prix/, q2.id);
  t.moi.toucher('449,00\u00a0€', q3);
  await jusqua(() => /Prix : 449,00\s€/.test(q3.texte));
  t.moi.ecrire('/verifier');
  await t.moi.lire(/Rien à vérifier/);
  t.moi.ecrire('/derniers');
  await t.moi.lire(/1\. Garantie du lave-linge[^]*2\. Facture/);
});

test('coupures : album en attente, puis résultat à annoncer', { concurrency: true }, async () => {
  const t = await nouveau({ TELEGRAM_WAIT_SECONDS: '1' });
  await t.relier();
  for (const p of await photos(1, 2)) t.moi.photo(p);
  await jusqua(() => t.s().base.un<{ n: number }>('SELECT count(*) n FROM telegram_page')!.n === 2);
  t.moteur.avant = () => { throw new MoteurIndisponible('Plafond mensuel de 5 $ atteint'); };
  await t.relancer(); // les deux photos sont reçues, « Terminé » n'a pas été touché
  await t.terminer(2);
  await t.moi.lire(/bien reçu et gardé[^]*Plafond mensuel/);
  t.moteur.avant = () => {};
  await t.relancer();
  assert.match((await t.moi.lire(/Facture d’électricité/)).texte, /2 pages/);
  await jusqua(() => !t.moi.visibles().some((m) => /reçu et gardé/.test(m.texte)));
  assert.equal(t.moi.visibles().filter((m) => /Facture/.test(m.texte)).length, 1, 'annoncé une seule fois');
});

test('une photo arrivée pendant le lancement n’est pas perdue', { concurrency: true }, async () => {
  const t = await nouveau();
  await t.relier();
  const [p1, p4] = await photos(1, 4);
  let glisse = false;
  t.tg.refuser((m, corps) => { if (m === 'sendMessage' && /Je lis/.test(corps?.text) && !glisse) { glisse = true; t.moi.photo(p4!); return { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } }; } return null; });
  t.moi.photo(p1!);
  const c = await t.terminer(1);
  await t.moi.lire(/Facture d’électricité/);
  await t.terminer(1, c);
  await t.moi.lire(/Garantie du lave-linge/);
  assert.equal(restes(t.dossier), 0);
});

test('refus et doublons : toujours une réponse claire', { concurrency: true }, async () => {
  const t = await nouveau();
  await t.relier();
  const [p1] = await photos(1);
  t.moi.fichier(p1!, 'enorme.pdf', 21 * 1024 * 1024);
  await t.moi.lire(/dépasse 20 Mo/);
  t.moi.fichier(Buffer.from('bonjour'), 'note <b>.txt');
  await t.moi.lire(/note &lt;b&gt;\.txt : format non pris en charge/);
  t.moi.fichier(Buffer.from('%PDF-1.4 cassé'), 'casse.pdf');
  await t.moi.lire(/PDF illisible/);
  t.moi.toucher('Supprimer');
  await t.moi.lire(/Envoi supprimé/);
  t.moi.photo(p1!);
  await t.terminer(1);
  const carte = await t.moi.lire(/Facture/);
  t.moi.photo(p1!);
  await t.terminer(1, carte.id);
  await t.moi.lire(/Je l’ai déjà/);
  await t.moi.lire(/Facture/, carte.id);
  t.moi.ecrire('/inconnue');
  await t.moi.lire(/ne connais pas cette commande/);
  assert.equal(t.s().base.un<{ n: number }>('SELECT count(*) n FROM document')!.n, 1);
});

test('effacement des photos, seulement si demandé et après classement', { concurrency: true }, async () => {
  const t = await nouveau({ TELEGRAM_DELETE_PHOTOS: 'yes' });
  await t.relier();
  const ids = (await photos(1, 2)).map((p) => t.moi.photo(p));
  await t.terminer(2);
  await t.moi.lire(/Facture/);
  await jusqua(() => t.tg.appels.some((a) => a.methode === 'deleteMessages' && ids.every((i) => a.corps.message_ids.includes(i))));
});

test('Telegram injoignable : dit une fois dans le journal, sans le jeton', { concurrency: true }, async () => {
  const dossier = dossierTemporaire(), lignes: string[] = [];
  const noter = (o: object, m: string) => { lignes.push(`${m} ${JSON.stringify(o)}`); };
  const s = await creerServeur(lireConfig({ CARTAFOL_DATA: dossier, TELEGRAM_TOKEN: JETON, TELEGRAM_URL: 'http://127.0.0.1:1' }), { moteur: fauxMoteur(), journal: { info: noter, warn: noter } });
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  await jusqua(() => lignes.length);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(lignes, ['Telegram est injoignable, nouveaux essais en cours {"code":"ECONNREFUSED"}']);
});

test('jeton refusé : le reste du serveur marche', { concurrency: true }, async () => {
  const dossier = dossierTemporaire(), tg = await fauxTelegram();
  const s = await demarrer(dossier, fauxMoteur(), DIM, { ...tg.env, TELEGRAM_TOKEN: '999:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi' });
  menage.push(async () => { await s.fermer(); tg.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  assert.equal((await s.api('POST', '/api/telegram/lien')).code, 503);
  assert.equal((await s.api('GET', '/api/etat')).code, 200);
});
