import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { basculerEspace, espacesValides } from '@cartafol/core/shared/spaces.ts';
import { pdfDepuisImages } from '@cartafol/core/pdf.ts';
import { fauxTelegram } from './fake-telegram.ts';
import { demarrer, DIM, dossierTemporaire, fauxMoteur, jusqua, photos } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage) await f(); });
const nouveau = async (env: Record<string, string> = {}, relier?: (lien: string) => void) => {
  const dossier = dossierTemporaire(), s = await demarrer(dossier, fauxMoteur(), DIM, env, relier);
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const creer = async (nom: string): Promise<number> => { const r = await s.api('POST', '/api/espaces', { nom }); assert.equal(r.code, 201); return r.corps.find((e: any) => e.nom === nom).id; };
  const titres = async (url: string) => (await s.api('GET', url)).corps.documents.map((d: any) => d.titre).sort();
  const trouves = async (q: string, espaces = '') => (await s.api('GET', `/api/recherche?${new URLSearchParams({ q, espaces })}`)).corps.resultats.map((r: any) => r.document.titre).sort();
  return { ...s, creer, titres, trouves };
};
const FACTURE = 'Facture d’électricité de mars', GARANTIE = 'Garantie du lave-linge';

test('choisir où chercher : aucun veut dire tous, à deux on bascule', () => {
  assert.deepEqual(basculerEspace([], 2, [1, 2]), [2]);
  assert.deepEqual(basculerEspace([2], 1, [1, 2]), [1]);
  assert.deepEqual(basculerEspace([1], 1, [1, 2]), []);
  assert.deepEqual(basculerEspace([3], 1, [1, 2, 3]), [1, 3]);
  assert.deepEqual(basculerEspace([1, 3], 2, [1, 2, 3]), []);
  assert.deepEqual(espacesValides([9, 3, 1], [1, 2, 3]), [1, 3]);
});

test('un seul espace : rien ne le montre ; plusieurs : envoi, filtre, déplacement et annulation', async () => {
  const s = await nouveau(), defaut = (await s.api('GET', '/api/espaces')).corps;
  assert.deepEqual(defaut, [{ id: 1, nom: 'Par défaut', protege: 1, documents: 0 }]);
  await s.envoyer(await photos(1, 2, 3));
  await s.repos();
  assert.equal((await s.api('GET', '/api/documents')).corps.documents[0].espace, null);

  const pro = await s.creer('Pro');
  const e = (await s.envoyer(await photos(4, 5), { espace: String(pro) })).corps;
  await s.repos();
  assert.deepEqual((await s.api('GET', '/api/documents')).corps.documents.map((d: any) => [d.titre, d.espace]).sort(), [[FACTURE, 'Par défaut'], [GARANTIE, 'Pro']]);
  assert.deepEqual(await s.titres(`/api/documents?espaces=${pro}`), [GARANTIE]);
  assert.deepEqual(await s.titres(`/api/documents?espaces=1,${pro}`), [FACTURE, GARANTIE]);
  assert.equal((await s.api('GET', '/api/documents?espaces=999')).code, 404);
  assert.equal((await s.api('GET', '/api/documents?espaces=a')).code, 400);

  // Par mot exact et par le sens, dans un espace puis dans tous.
  assert.deepEqual(await s.trouves('électricité', '1'), [FACTURE]);
  assert.equal((await s.trouves('électricité', String(pro))).includes(FACTURE), false);
  assert.equal((await s.trouves('machine à laver', '1')).includes(GARANTIE), false);
  assert.equal((await s.trouves('machine à laver')).includes(GARANTIE), true);
  const domaines = async (espaces: string) => (await s.api('GET', `/api/domaines?espaces=${espaces}`)).corps.filter((d: any) => d.documents).map((d: any) => d.nom);
  assert.deepEqual([await domaines('1'), await domaines(String(pro)), await domaines('')], [['Logement'], ['Achats'], ['Logement', 'Achats']]);

  // Changer d'espace, annuler, puis recouper : les pages restent là où leur document a été déplacé.
  const [doc] = (await s.api('GET', `/api/envois/${e.id}`)).corps.documents;
  const m = (await s.api('PATCH', `/api/documents/${doc.id}`, { espace: 1 })).corps;
  assert.deepEqual([m.espace, m.espace_id, m.corrections.length], ['Par défaut', 1, 1]);
  assert.equal((await s.api('POST', `/api/corrections/${m.corrections[0]}/annuler`)).corps.espace, 'Pro');
  assert.equal((await s.api('PATCH', `/api/documents/${doc.id}`, { espace: 999 })).code, 404);
  await s.api('PATCH', `/api/documents/${doc.id}`, { espace: 1 });
  assert.equal((await s.api('POST', `/api/envois/${e.id}/recouper`, { coupes: [1, 2] })).code, 200);
  await s.repos();
  assert.deepEqual((await s.api('GET', `/api/envois/${e.id}`)).corps.documents.map((d: any) => d.espace), ['Par défaut', 'Par défaut']);
});

test('gérer les espaces : noms uniques, supprimer sans perdre de document ni d’envoi', async () => {
  const s = await nouveau(), pro = await s.creer('Pro');
  assert.equal((await s.api('POST', '/api/espaces', { nom: 'pro' })).code, 409);
  assert.equal((await s.api('POST', '/api/espaces', { nom: ' ' })).code, 400);
  assert.equal((await s.api('PATCH', '/api/espaces/1', { nom: 'Perso' })).corps[0].nom, 'Perso');
  assert.equal((await s.api('PATCH', '/api/espaces/1', { nom: 'PRO' })).code, 409);
  await s.envoyer(await photos(1), { espace: String(pro) });
  await s.repos();
  assert.equal((await s.api('DELETE', `/api/espaces/1?remplacement=${pro}`)).code, 409);
  assert.equal((await s.api('DELETE', `/api/espaces/${pro}?remplacement=${pro}`)).code, 400);
  assert.equal((await s.api('DELETE', `/api/espaces/${pro}`)).code, 400);
  assert.deepEqual((await s.api('DELETE', `/api/espaces/${pro}?remplacement=1`)).corps, [{ id: 1, nom: 'Perso', protege: 1, documents: 1 }]);
  // Un numéro ne ressert pas : un envoi préparé avant la suppression va dans l'espace par défaut, pas dans le nouveau.
  const asso = await s.creer('Asso');
  assert.notEqual(asso, pro);
  const e = (await s.envoyer(await photos(4), { espace: String(pro) })).corps;
  await s.repos();
  assert.equal((await s.api('GET', `/api/envois/${e.id}`)).corps.documents[0].espace, 'Perso');
});

test('téléphone : l’espace arrive avec la fin de l’envoi, une ancienne app marche toujours', async () => {
  const s = await nouveau(), pro = await s.creer('Pro');
  const envoyer = async (n: number, plus: object) => {
    const id = crypto.randomUUID(), h = { authorization: `Bearer ${s.jeton}` };
    await s.app.inject({ method: 'PUT', url: `/api/envois/${id}/pages/1`, headers: { ...h, 'content-type': 'application/octet-stream' }, payload: (await photos(n))[0]! });
    assert.equal((await s.api('POST', `/api/envois/${id}/terminer`, { noms: ['page.png'], coupes: null, ...plus })).code, 202);
    await s.repos();
    return (await s.api('GET', `/api/envois/${id}`)).corps.documents[0].espace;
  };
  assert.equal(await envoyer(1, { espace: pro }), 'Pro');
  assert.equal(await envoyer(4, {}), 'Par défaut');
});

test('l’espace de départ suit la langue tant que personne ne l’a renommé', async () => {
  const s = await nouveau(), nom = async () => (await s.api('GET', '/api/espaces')).corps[0].nom;
  await s.api('PATCH', '/api/reglages', { langue: 'en' });
  assert.equal(await nom(), 'Default');
  await s.api('PATCH', '/api/espaces/1', { nom: 'Perso' });
  await s.api('PATCH', '/api/reglages', { langue: 'fr' });
  assert.equal(await nom(), 'Perso');
});

test('Telegram : l’espace se choisit avant « Terminé », se retient, se filtre et se change', async () => {
  const tg = await fauxTelegram();
  let lien = '';
  const s = await nouveau(tg.env, (l) => { lien = l; });
  menage.push(() => tg.fermer());
  await jusqua(() => lien);
  const moi = tg.compte(7), coches = (m: { boutons: { text: string }[] }) => m.boutons.map((x) => x.text).filter((x) => x.startsWith('✓')), message = (id: number) => moi.visibles().find((m) => m.id === id)!;
  moi.ecrire(`/start ${lien.split('start=')[1]!}`);
  await moi.lire(/Votre compte est relié/);

  // Un seul espace : aucune question.
  moi.photo((await photos(1))[0]!);
  const seul = await moi.lire(/1 fichier reçu/);
  assert.doesNotMatch(seul.texte, /Espace/);
  moi.toucher('Terminé', seul);
  const c1 = await moi.lire(/Facture d’électricité/);
  assert.match(c1.texte, /Rangé dans <b>Logement<\/b>$/);
  assert.equal(c1.boutons.some((x) => x.text === 'Changer d’espace'), false);

  // Plusieurs : même un PDF seul attend une réponse.
  const pro = await s.creer('Pro');
  moi.fichier(await pdfDepuisImages(await photos(4)), 'garantie.pdf');
  const m = await moi.lire(/1 fichier reçu/, c1.id);
  assert.match(m.texte, /Espace : <b>Par défaut<\/b>/);
  assert.deepEqual(coches(m), ['✓ Par défaut']);
  moi.toucher('Pro', m);
  await jusqua(() => /Espace : <b>Pro<\/b>/.test(message(m.id).texte));
  assert.deepEqual(coches(message(m.id)), ['✓ Pro']);
  assert.equal(s.base.un<{ n: number }>('SELECT count(*) n FROM envoi')!.n, 1, 'rien ne part avant « Terminé »');
  moi.toucher('Terminé', message(m.id));
  const c2 = await moi.lire(/Garantie du lave-linge/, m.id);
  if (/juste/.test(c2.texte)) { moi.toucher(c2.boutons[0]!.text, c2); await jusqua(() => /Rangé/.test(message(c2.id).texte)); }
  assert.match(message(c2.id).texte, /Rangé dans <b>Achats<\/b>, espace <b>Pro<\/b>/);

  // Le dernier choix est proposé la fois suivante.
  moi.ecrire('/ajouter');
  const m2 = await moi.lire(/Envoyez vos pages/, c2.id);
  assert.deepEqual(coches(m2), ['✓ Pro']);
  moi.toucher('Annuler', m2);
  await jusqua(() => /Dossier annulé/.test(message(m2.id).texte));

  // Recherche : partout, puis dans un espace, puis dans l'autre, puis partout.
  moi.ecrire('lave-linge');
  const r = await moi.lire(/1\. Garantie/, m2.id);
  assert.match(r.texte, /Achats, Pro, page 1/);
  assert.deepEqual(coches(r), ['✓ Tous les espaces']);
  moi.toucher('Par défaut', r);
  await jusqua(() => coches(message(r.id)).join() === '✓ Par défaut');
  assert.doesNotMatch(message(r.id).texte, /Garantie/);
  moi.toucher('Pro', message(r.id));
  await jusqua(() => coches(message(r.id)).join() === '✓ Pro');
  assert.match(message(r.id).texte, /Garantie/);
  moi.toucher('Tous les espaces', message(r.id));
  await jusqua(() => coches(message(r.id)).join() === '✓ Tous les espaces');

  // Déplacer un document, par les boutons puis par écrit.
  moi.toucher('Changer d’espace', message(c2.id));
  await jusqua(() => message(c2.id).boutons.some((x) => x.text === 'Par défaut'));
  moi.toucher('Par défaut', message(c2.id));
  await jusqua(() => /espace <b>Par défaut<\/b>/.test(message(c2.id).texte));
  moi.ecrire('espace pro', { repondreA: c2.id });
  assert.match((await moi.lire(/C’est corrigé/)).texte, /espace <b>Pro<\/b>/);

  // Supprimer l'espace choisi : la conversation suit.
  await s.api('DELETE', `/api/espaces/${pro}?remplacement=1`);
  assert.equal(s.base.un<{ e: number }>('SELECT espace_id e FROM telegram_compte')!.e, 1);
});
