import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { MoteurIndisponible, ReponseInvalide, RIEN } from '@cartafol/core/engine.ts';
import { demarrer, dossierTemporaire, fauxMoteur, jusqua, photos } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage) await f(); });
const nouveau = async () => {
  const dossier = dossierTemporaire(), moteur = fauxMoteur(), s = await demarrer(dossier, moteur);
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  return { dossier, moteur, ...s };
};
const fichiers = (d: string) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /originals|pages/.test(e.parentPath)).length;

test('5 photos donnent 2 documents classés avec leur contenu', async () => {
  const s = await nouveau();
  const r = await s.envoyer(await photos(1, 2, 3, 4, 5));
  assert.equal(r.code, 202);
  await s.repos();
  const { corps } = await s.api('GET', `/api/envois/${r.corps.id}`);
  assert.equal(corps.etat, 'termine');
  assert.deepEqual(corps.documents.map((d: any) => [d.titre, d.domaine, d.emetteur, d.date, d.pages, d.etat]), [
    ['Facture d’électricité de mars', 'Logement', 'Électricité du Val', '2026-03-18', 3, 'classe'],
    ['Garantie du lave-linge', 'Achats', 'Maison Verdier SA', null, 2, 'a_verifier']]);
  // Le prix lu (494) ne correspond pas à la citation (449).
  assert.deepEqual(corps.documents[1].raisons, ['prix : montant absent de la citation']);
  const d = (await s.api('GET', `/api/documents/${corps.documents[0].id}`)).corps;
  assert.match(d.contenu[0].contenu, /84,20 €/);
  const image = await s.api('GET', `/api/pages/${d.contenu[0].id}/image`);
  assert.deepEqual([...(image.corps as Buffer).subarray(0, 2)], [0xff, 0xd8]);
});

test('sans jeton, rien ne sort', async () => {
  const s = await nouveau();
  for (const url of ['/api/documents', '/api/etat', '/api/inconnu']) assert.equal((await s.app.inject({ url })).statusCode, 401, url);
  assert.equal((await s.app.inject({ url: '/api/documents', headers: { authorization: 'Bearer faux' } })).statusCode, 401);
  assert.equal((await s.app.inject({ url: '/api/sante' })).statusCode, 200);
});

test('coupes choisies à la main, et document unique', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1, 2, 3), { coupes: '3' });
  await s.repos(); // les envois sont lus en parallèle : sans attendre, le second peut finir le premier
  await s.envoyer(await photos(4, 6, 7), { coupes: '' });
  await s.repos();
  assert.deepEqual(s.base.tous<{ n: number }>('SELECT count(*) n FROM page GROUP BY document_id ORDER BY document_id').map((l) => l.n), [2, 1, 3]);
});

test('doublons et envoi répété', async () => {
  const s = await nouveau(), id = crypto.randomUUID(), p = await photos(1, 2);
  await s.envoyer([...p, p[0]!], { id });
  await s.repos();
  assert.equal(s.base.un<{ n: number }>('SELECT count(*) n FROM page')!.n, 2);
  const encore = await s.envoyer(p, { id });
  assert.equal(encore.code, 200);
  assert.equal(encore.corps.etat, 'termine');
  await s.envoyer(await photos(4), { id }); // même envoi, autre fichier : ignoré sans laisser de trace
  assert.equal(fichiers(s.dossier), 4);
  const autre = await s.envoyer(p);
  assert.equal(autre.corps.etat, 'doublon');
  assert.equal(autre.corps.doublons[0].envoi, id);
});

test('une page longue est lue par lots, un lot payé n’est pas relu', async () => {
  const s = await nouveau();
  let n = 0;
  s.moteur.avant = (nom) => { if (nom === 'extraction' && ++n === 2) throw new MoteurIndisponible('panne'); };
  await s.envoyer(await photos(1, 2, 3, 4, 5, 6, 7, 8));
  await s.repos();
  assert.equal(n, 3); // lot 1, lot 2 en panne, lot 2 seul
  assert.equal(s.base.un<{ n: number }>('SELECT count(*) n FROM page WHERE contenu IS NULL')!.n, 0);
});

test('moteur en panne : on attend sans perdre, et la raison est visible', async () => {
  const s = await nouveau();
  let panne = true;
  s.moteur.avant = () => { if (panne) throw new MoteurIndisponible('crédit épuisé'); };
  const { corps } = await s.envoyer(await photos(1));
  await jusqua(() => s.base.un('SELECT 1 FROM tache WHERE attentes >= 4')); // plus que le nombre d'essais permis
  assert.deepEqual(((e) => [e.etat, e.attente])((await s.api('GET', `/api/envois/${corps.id}`)).corps), ['en_cours', 'crédit épuisé']);
  panne = false;
  await s.repos();
  assert.equal((await s.api('GET', `/api/envois/${corps.id}`)).corps.etat, 'termine');
});

test('classement impossible : document à vérifier, mais lisible et trouvable', async () => {
  const s = await nouveau();
  s.moteur.avant = (nom) => { if (nom === 'classement') throw new ReponseInvalide('pas du JSON', RIEN); };
  const { corps } = await s.envoyer(await photos(4));
  await s.repos();
  const [d] = (await s.api('GET', `/api/envois/${corps.id}`)).corps.documents;
  assert.equal(d.etat, 'a_verifier');
  assert.equal(d.domaine, 'Autre');
  assert.equal((await s.api('GET', '/api/recherche?q=40-218')).corps.resultats[0].document.id, d.id);
});

test('fichiers refusés ou abîmés', async () => {
  const s = await nouveau();
  const texte = await s.envoyer([...(await photos(1)), Buffer.from('bonjour')]);
  assert.equal(texte.code, 415);
  assert.equal(fichiers(s.dossier), 0, 'aucun fichier orphelin');
  assert.equal((await s.envoyer([])).code, 400);
  const casse = await s.envoyer([Buffer.from('%PDF-1.4 n’importe quoi')]);
  assert.equal(casse.code, 202);
  await s.repos();
  const e = (await s.api('GET', `/api/envois/${casse.corps.id}`)).corps;
  assert.deepEqual([e.etat, e.erreur], ['echec', 'PDF illisible.']);
  assert.equal((await s.api('POST', `/api/envois/${casse.corps.id}/relancer`)).corps.etat, 'en_cours');
  await s.repos();
  assert.equal((await s.api('DELETE', `/api/envois/${casse.corps.id}`)).code, 204);
  assert.equal(fichiers(s.dossier), 0);
});

test('supprimer un document efface ses fichiers et son index', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1, 4));
  await s.repos();
  assert.equal(fichiers(s.dossier), 4);
  assert.equal((await s.api('DELETE', '/api/documents/1')).code, 204);
  assert.equal(fichiers(s.dossier), 2);
  assert.equal((await s.api('DELETE', '/api/documents/2')).code, 204);
  assert.equal(fichiers(s.dossier), 0);
  for (const t of ['envoi', 'fichier', 'page', 'champ', 'passage', 'mots', 'sens']) assert.equal(s.base.un<{ n: number }>(`SELECT count(*) n FROM ${t}`)!.n, 0, t);
  assert.equal((await s.envoyer(await photos(1))).code, 202, 'on peut le renvoyer');
  await s.repos();
  assert.ok(fs.existsSync(path.join(s.dossier, 'cartafol.db')));
});
