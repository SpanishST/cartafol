import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { demarrer, dossierTemporaire, fauxMoteur, photos } from './helpers.ts';

const dossier = dossierTemporaire(), moteur = fauxMoteur();
let s: Awaited<ReturnType<typeof demarrer>>;
before(async () => { s = await demarrer(dossier, moteur); await s.envoyer(await photos(1, 2, 3, 4, 5)); await s.repos(); });
after(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
const chercher = async (q: string, plus = '') => (await s.api('GET', `/api/recherche?q=${encodeURIComponent(q)}${plus}`)).corps;
const premier = (r: any) => r.resultats[0]?.document.titre;

test('par le sens et par mot exact, sans accent', async () => {
  assert.equal(premier(await chercher('machine à laver en panne')), 'Garantie du lave-linge');
  assert.equal(premier(await chercher('note de courant')), 'Facture d’électricité de mars');
  const r = await chercher('main-d’oeuvre pieces');
  assert.deepEqual([premier(r), r.resultats[0].page], ['Garantie du lave-linge', 2]);
  assert.equal((await chercher('"( OR *')).resultats.length > 0, true); // aucune erreur de syntaxe
});

test('filtre par domaine', async () => {
  assert.deepEqual((await chercher('lave-linge', '&domaine=Logement')).resultats.map((r: any) => r.document.domaine), ['Logement']);
  assert.equal((await s.api('GET', '/api/recherche?q=x&domaine=Rien')).code, 404);
});

test('moteur en panne : la recherche par mots continue', async () => {
  moteur.avant = () => { throw new Error('panne'); };
  const r = await chercher('garantie');
  moteur.avant = () => {};
  assert.deepEqual([r.sens, premier(r)], [false, 'Garantie du lave-linge']);
});

test('corriger lève le doute, garde une trace et met la recherche à jour', async () => {
  const [d] = (await s.api('GET', '/api/documents?etat=a_verifier')).corps.documents;
  const champ = (await s.api('GET', `/api/documents/${d.id}`)).corps.champs[0];
  const r = await s.api('PATCH', `/api/documents/${d.id}`, { champs: [{ id: champ.id, valeur: '449.00' }], titre: 'Garantie Turbowash', domaine: 'logement', date: '2026-02-21' });
  assert.equal(r.code, 200, JSON.stringify(r.corps));
  assert.deepEqual([r.corps.etat, r.corps.raisons, r.corps.domaine, r.corps.champs[0].valeur], ['classe', [], 'Logement', '449.00']);
  await s.repos();
  assert.equal(premier(await chercher('turbowash')), 'Garantie Turbowash');
  assert.equal(s.base.un<{ n: number }>("SELECT count(*) n FROM correction WHERE champ = 'prix' AND avant = '494.00' AND apres = '449.00' AND emetteur_id IS NOT NULL")!.n, 1);
  assert.equal((await s.api('PATCH', `/api/documents/${d.id}`, { date: '2026-02-31' })).code, 400);
  assert.equal((await s.api('PATCH', `/api/documents/${d.id}`, { inconnu: 1 })).code, 400);
});

test('domaines : créer, renommer, supprimer sans perdre de document', async () => {
  const liste = (await s.api('POST', '/api/domaines', { nom: 'Animaux', description: 'Vétérinaire, vaccins' })).corps;
  assert.equal(liste.at(-1).nom, 'Autre'); // toujours en dernier
  const id = liste.find((d: any) => d.nom === 'Animaux').id, autre = liste.at(-1).id;
  assert.equal((await s.api('POST', '/api/domaines', { nom: 'animaux', description: 'x' })).code, 409);
  await s.api('PATCH', '/api/documents/1', { domaine: 'Animaux' });
  assert.equal((await s.api('PATCH', `/api/domaines/${id}`, { nom: 'Chat' })).code, 200);
  assert.equal((await s.api('DELETE', `/api/domaines/${id}`)).code, 400);
  assert.equal((await s.api('DELETE', `/api/domaines/${id}?remplacement=Santé`.replace('é', '%C3%A9'))).code, 200);
  assert.equal((await s.api('GET', '/api/documents/1')).corps.domaine, 'Santé');
  assert.equal((await s.api('DELETE', `/api/domaines/${autre}?remplacement=Achats`)).code, 409);
});

test('une indexation abandonnée est reprise au démarrage', async () => {
  moteur.vectoriser = async () => { throw new Error('réponse absurde'); };
  const d = (await s.api('PATCH', '/api/documents/1', { titre: 'Facture de courant' })).corps;
  await s.repos();
  assert.equal(d.titre, 'Facture de courant');
  assert.ok(s.base.un('SELECT 1 FROM passage WHERE indexe = 0'));
  await s.fermer();
  s = await demarrer(dossier, fauxMoteur());
  await s.repos();
  assert.equal(s.base.un('SELECT 1 FROM passage WHERE indexe = 0'), undefined);
});

test('changer de modèle de recherche reconstruit l’index', async () => {
  await s.fermer();
  const autre = fauxMoteur();
  autre.vectoriser = async (t) => ({ vecteurs: t.map((x) => Float32Array.from([/laver|lave-linge/.test(x) ? 1 : 0, 0.1, 0.1, 0.1])), usage: { cout: 0, entree: 0, sortie: 0, ms: 0 } });
  s = await demarrer(dossier, autre, 4);
  await s.repos();
  const n = (t: string) => s.base.un<{ n: number }>(`SELECT count(*) n FROM ${t}`)!.n;
  assert.equal(n('sens'), n('passage'));
  assert.equal(premier(await chercher('machine à laver')), 'Garantie Turbowash');
});
