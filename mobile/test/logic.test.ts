import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fiche } from '../../core/src/shared/contract.ts';
import { brancherLangue } from '../../core/src/shared/i18n.ts';
import { FICHIERS } from '../../core/src/shared/translations.ts';
import { enClair } from '../src/logic/i18n.ts';
import { lireContenu } from '../src/logic/content.ts';
import { creerFile, type Lot, type Reponse, type Reseau } from '../src/logic/queue.ts';
import { espaceChoisi } from '../src/logic/spaces.ts';
import { lireAdresse, lireCode } from '../src/logic/link.ts';
import { comparer, lireDate, remplir } from '../src/logic/form.ts';

const lot = (id: string, n = 3, plus: Partial<Lot> = {}): Lot => ({ id, cree_le: new Date().toISOString(), pages: Array.from({ length: n }, (_, i) => ({ fichier: `${id}/${i + 1}`, nom: `page ${i + 1}.jpg`, envoyee: false })), coupes: null, etat: 'attente', erreur: null, doublons: [], suivi: true, ...plus });
const monde = (o: { lie?: boolean } = {}) => {
  const disque = new Map<string, Lot>(), effaces: string[] = [], pages: string[] = [], recus = new Set<string>();
  const m = {
    disque, effaces, pages, lie: o.lie ?? true, avant: async (_: string): Promise<Reponse | void> => {},
    reseau: {
      async page(id, n) { const r = await m.avant(`page ${id}/${n}`); if (r) return r; pages.push(`${id}/${n}`); recus.add(`${id}/${n}`); return { code: 204, corps: null }; },
      async terminer(id, { noms }) { const r = await m.avant(`terminer ${id}`); if (r) return r; const manquantes = noms.map((_, i) => i + 1).filter((n) => !recus.has(`${id}/${n}`)); return manquantes.length ? { code: 409, corps: { manquantes } } : { code: 202, corps: { id, doublons: [] } }; },
    } satisfies Reseau,
    recus,
    ouvrir: () => creerFile({ lister: async () => structuredClone([...disque.values()]), ecrire: async (l) => { disque.set(l.id, structuredClone(l)); }, effacerPages: async (l) => { effaces.push(l.id); }, supprimer: async (l) => { disque.delete(l.id); } }, () => (m.lie ? m.reseau : null)),
  };
  return m;
};

test('file : coupure au milieu, app fermée, puis reprise sans renvoyer les pages reçues', async () => {
  const m = monde(), f = m.ouvrir();
  await f.garder(lot('a'));
  m.avant = async (q) => { if (q === 'page a/3') throw new Error('réseau perdu'); };
  await f.pousser();
  assert.equal(f.lots()[0]!.etat, 'attente');
  assert.match(f.lots()[0]!.erreur!, /injoignable/);
  assert.deepEqual(m.effaces, [], 'rien n’est effacé avant l’accord du serveur');
  m.avant = async () => {};
  const g = m.ouvrir();
  await g.charger(); await g.pousser();
  assert.deepEqual(m.pages, ['a/1', 'a/2', 'a/3']);
  assert.equal(g.lots()[0]!.etat, 'recu');
  assert.equal(g.lots()[0]!.erreur, null);
  assert.deepEqual(m.effaces, ['a']);
});
test('file : le serveur a perdu des pages, elles repartent', async () => {
  const m = monde(), f = m.ouvrir();
  let vide = false;
  m.avant = async (q) => { if (q.startsWith('terminer') && !vide) { vide = true; m.recus.clear(); m.recus.add('a/2'); } };
  await f.garder(lot('a')); await f.pousser();
  assert.deepEqual(m.pages, ['a/1', 'a/2', 'a/3', 'a/1', 'a/3']);
  assert.equal(f.lots()[0]!.etat, 'recu');
});
test('file : un serveur qui perd toujours tout ne fait pas boucler le téléphone', async () => {
  const m = monde(), f = m.ouvrir();
  m.avant = async (q) => { if (q.startsWith('terminer')) m.recus.clear(); };
  await f.garder(lot('a', 1)); await f.pousser();
  assert.equal(f.lots()[0]!.etat, 'attente');
  assert.equal(m.pages.length, 4);
});
test('file : une page refusée n’arrête pas les autres envois, un téléphone retiré garde tout', async () => {
  const m = monde(), f = m.ouvrir();
  m.avant = async (q) => (q === 'terminer a' ? { code: 415, corps: { erreur: 'format non pris en charge' } } : undefined);
  await f.garder(lot('a', 1)); await f.garder(lot('b', 1)); await f.garder(lot('c', 1, { etat: 'brouillon' }));
  await f.pousser();
  assert.deepEqual(f.lots().map((l) => l.etat), ['refuse', 'recu', 'brouillon']);
  assert.deepEqual(m.effaces, ['b']);
  m.avant = async () => ({ code: 401, corps: { erreur: 'x' } });
  await f.garder(lot('d', 1)); await f.pousser();
  assert.match(f.lots().at(-1)!.erreur!, /plus relié/);
  m.lie = false; await f.pousser();
  assert.equal(f.lots().at(-1)!.etat, 'attente');
});
test('file : appels simultanés, ajout et suppression pendant l’envoi', async () => {
  const m = monde(), f = m.ouvrir();
  await f.garder(lot('a', 2));
  m.avant = async (q) => { if (q === 'page a/1') { await f.garder(lot('b', 1)); void f.pousser(); } if (q === 'page b/1') await f.supprimer('b'); };
  await Promise.all([f.pousser(), f.pousser()]);
  assert.deepEqual(m.pages, ['a/1', 'a/2', 'b/1']);
  assert.deepEqual(f.lots().map((l) => [l.id, l.etat]), [['a', 'recu']]);
  assert.equal(m.disque.has('b'), false, 'un lot supprimé pendant l’envoi ne réapparaît pas');
});
test('file : les vieux envois reçus sont oubliés, tout doublon est signalé', async () => {
  const m = monde(), f = m.ouvrir();
  m.disque.set('v', lot('v', 1, { etat: 'recu', cree_le: '2020-01-01T00:00:00Z' })); m.disque.set('w', lot('w', 1, { cree_le: '2020-01-01T00:00:00Z' }));
  await f.charger();
  assert.deepEqual(f.lots().map((l) => l.id), ['w']);
  m.avant = async (q) => (q.startsWith('terminer') ? { code: 200, corps: { id: null, doublons: [{ nom: 'page 1.jpg', envoi: 'x' }] } } : undefined);
  await f.pousser();
  assert.deepEqual([f.lots()[0]!.suivi, f.lots()[0]!.doublons], [false, ['page 1.jpg']]);
});

test('espaces : le dernier choix s’il existe encore, et il part avec l’envoi', async () => {
  const e = (id: number, protege = 0) => ({ id, nom: String(id), protege, documents: 0 });
  assert.equal(espaceChoisi([e(1, 1)], 1), null);
  assert.equal(espaceChoisi([], 3), null);
  assert.equal(espaceChoisi([e(1, 1), e(2)], undefined, 2), 2);
  assert.equal(espaceChoisi([e(1, 1), e(2)], 9, null), 1);
  const recus: object[] = [], disque = new Map<string, Lot>();
  const f = creerFile({ lister: async () => [lot('a', 1, { espace: 2 }), lot('b', 1)], ecrire: async (l) => { disque.set(l.id, l); }, effacerPages: async () => {}, supprimer: async () => {} },
    () => ({ page: async () => ({ code: 204, corps: null }), terminer: async (id, corps) => { recus.push([id, corps.espace]); return { code: 202, corps: { id, doublons: [] } }; } }));
  await f.charger(); await f.pousser();
  assert.deepEqual(recus, [['a', 2], ['b', undefined]]);
});

test('liaison : adresses et codes', () => {
  assert.equal(lireAdresse('192.168.1.5:8080'), 'http://192.168.1.5:8080');
  assert.equal(lireAdresse(' https://Papiers.Maison.lan/recherche?q=1 '), 'https://papiers.maison.lan');
  assert.equal(lireAdresse('papiers.exemple.fr'), 'https://papiers.exemple.fr');
  assert.equal(lireAdresse('nas:8080'), 'http://nas:8080');
  assert.equal(lireAdresse('nas'), 'http://nas');
  for (const x of ['', 'ftp://a', 'http://', 'https://moi@pirate.fr', 'a b c://']) assert.equal(x === 'a b c://' ? null : lireAdresse(x), null, x);
  assert.deepEqual(lireCode('cartafol://link?serveur=http%3A%2F%2F192.168.1.5%3A8080&code=abcDEF_-123456'), { serveur: 'http://192.168.1.5:8080', code: 'abcDEF_-123456' });
  for (const x of ['https://exemple.fr', 'cartafol://link?serveur=javascript%3Aalert&code=abcdefghijk', 'cartafol://link?code=abcdefghijk', 'cartafol://link?serveur=%E0&code=abcdefghijk']) assert.equal(lireCode(x), null, x);
});
test('contenu : mise à plat et citation retrouvée', () => {
  const md = '# Électricité\n\nFacture **du 18 mars**\n\n| Poste | Montant |\n|---|---|\n| Abonnement | 14,10 € |\n\n- un\n- deux\n  1. trois\n\nTotal à payer **84,20 €**\n\n![logo](http://x/y.png)';
  const { blocs, vise } = lireContenu(md, 'total à  payer 84,20 €');
  assert.deepEqual(blocs.map((b) => b.sorte), ['titre', 'texte', 'tableau', 'texte', 'texte', 'texte', 'texte', 'texte']);
  assert.deepEqual(blocs[vise], { sorte: 'texte', retrait: 0, segments: [{ t: 'Total à payer ', marque: true }, { t: '84,20 €', gras: true, marque: true }] });
  const t = lireContenu(md, 'Abonnement 14,10 €');
  assert.equal(t.vise, 2);
  assert.ok((t.blocs[2] as any).lignes[1].flat().every((s: any) => s.marque));
  assert.equal(lireContenu(md, 'absent').vise, -1);
  assert.deepEqual(lireContenu('').blocs, []);
});
test('corrections : dates, montants, seulement ce qui change', () => {
  assert.equal(lireDate('18/3/26'), '2026-03-18');
  assert.equal(lireDate('31/02/2026'), null);
  const d = { titre: 'A', domaine: 'Logement', emetteur: null, date: '2026-03-18', champs: [{ id: 7, cle: 'total', nature: 'montant', valeur: '84.20' }, { id: 8, cle: 'échéance', nature: 'date', valeur: '2026-04-04' }] } as unknown as Fiche, f = remplir(d);
  assert.deepEqual(comparer(d, f), { modification: null, erreurs: {} });
  assert.deepEqual(comparer(d, { ...f, date: '', emetteur: ' EDV ', champs: { ...f.champs, 7: '1 284,5' } }).modification, { date: null, emetteur: 'EDV', champs: [{ id: 7, valeur: '1284.5' }] });
  assert.deepEqual(Object.keys(comparer(d, { ...f, titre: ' ', date: 'hier', champs: { 7: 'x', 8: '' } }).erreurs).sort(), ['7', '8', 'date', 'titre']);
});
test('en anglais : dates sans ambiguïté, montants, erreurs gardées', async () => {
  const m = monde(), f = m.ouvrir();
  m.avant = async () => { throw new Error('réseau perdu'); };
  await f.garder(lot('a', 1)); await f.pousser();
  const garde = f.lots()[0]!.erreur;
  assert.equal(enClair(garde), 'Serveur injoignable. L’envoi reprendra tout seul.');
  try {
    brancherLangue(() => 'en', FICHIERS);
    assert.equal(enClair(garde), 'Server unreachable. Sending will resume by itself.');
    assert.equal(enClair('écrit par la version 1.0.0'), 'écrit par la version 1.0.0');
    assert.deepEqual(['2026-03-18', '18/03/2026', '03/04/2026'].map(lireDate), ['2026-03-18', null, null]);
    const d = { titre: 'A', domaine: 'Housing', emetteur: null, date: '2026-03-18', champs: [{ id: 7, cle: 'total', nature: 'montant', valeur: '84.20' }] } as unknown as Fiche, r = remplir(d);
    assert.deepEqual([r.date, r.champs[7]], ['2026-03-18', '84.20']);
    assert.deepEqual(comparer(d, r), { modification: null, erreurs: {} });
    assert.deepEqual(comparer(d, { ...r, champs: { 7: '1,284.5' } }).modification, { champs: [{ id: 7, valeur: '1284.5' }] });
    assert.deepEqual(comparer(d, { ...r, date: '18/03/2026' }).erreurs, { date: 'Write the date like 2026-03-18.' });
  } finally { brancherLangue(() => 'fr', FICHIERS); }
});
