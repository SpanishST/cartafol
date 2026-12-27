import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, test } from 'node:test';
import { lireConfig } from '../src/config.ts';
import { creerServeur } from '../src/server.ts';
import { fauxTelegram, JETON } from './fake-telegram.ts';
import { classerTexte, CONTENUS, demarrer, DIM, dossierTemporaire, fauxMoteur, jusqua, photos, vecteur } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage) await f(); });
const nouveau = async (env: Record<string, string> = {}) => {
  const dossier = dossierTemporaire(), moteur = fauxMoteur(), s = await demarrer(dossier, moteur, DIM, env);
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  return { dossier, moteur, ...s };
};
const navigateur = (app: Awaited<ReturnType<typeof creerServeur>>['app']) => {
  let cookie = '';
  return async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: object, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method, url, headers: { host: 'cartafol.maison', cookie, ...headers }, ...(payload ? { payload } : {}) });
    const pose = r.headers['set-cookie']?.toString();
    if (pose) cookie = pose.split(';')[0]!;
    return { code: r.statusCode, pose, corps: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body };
  };
};

test('mot de passe : création, connexion, sessions', async () => {
  const s = await nouveau(), a = navigateur(s.app), autre = navigateur(s.app);
  assert.deepEqual((await a('GET', '/api/session')).corps, { configure: false, connecte: false, langue_choisie: false });
  assert.equal((await a('GET', '/api/documents')).code, 401);
  assert.equal((await a('POST', '/api/session', { motdepasse: 'court' })).code, 400);
  const r = await a('POST', '/api/session', { motdepasse: 'tiroir à papiers' });
  assert.match(r.pose!, /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(r.pose!, /Secure/);
  assert.equal((await a('GET', '/api/documents')).code, 200);
  assert.equal((await autre('POST', '/api/session', { motdepasse: 'je prends la place' })).code, 401, 'le mot de passe ne se crée qu’une fois');
  assert.match((await autre('POST', '/api/session', { motdepasse: 'tiroir à papiers' }, { 'x-forwarded-proto': 'https' })).pose!, /Secure/);
  // Changer ferme les autres sessions, pas la sienne.
  assert.equal((await a('PATCH', '/api/compte', { ancien: 'faux', nouveau: 'nouveau secret' })).code, 401);
  assert.equal((await a('PATCH', '/api/compte', { ancien: 'tiroir à papiers', nouveau: 'nouveau secret' })).code, 200);
  assert.equal((await a('GET', '/api/documents')).code, 200);
  assert.equal((await autre('GET', '/api/documents')).code, 401);
  assert.equal((await a('DELETE', '/api/compte')).code, 403);
  await a('DELETE', '/api/session');
  assert.equal((await a('GET', '/api/documents')).code, 401);
  assert.equal((await s.api('DELETE', '/api/compte')).code, 204);
  assert.equal((await a('GET', '/api/session')).corps.configure, false);
  const brut = JSON.stringify([s.base.tous('SELECT * FROM reglage'), s.base.tous('SELECT * FROM session')]);
  assert.doesNotMatch(brut, /secret|tiroir/);
});

test('essais répétés : bloqués même envoyés ensemble', async () => {
  const s = await nouveau(), a = navigateur(s.app);
  await a('POST', '/api/session', { motdepasse: 'tiroir à papiers' });
  const codes = await Promise.all(Array.from({ length: 12 }, () => navigateur(s.app)('POST', '/api/session', { motdepasse: 'au hasard' }).then((r) => r.code)));
  assert.equal(codes.filter((c) => c === 401).length, 5);
  assert.equal(codes.filter((c) => c === 429).length, 7);
});

test('un autre site ne peut pas agir avec ma session', async () => {
  const s = await nouveau(), a = navigateur(s.app);
  await a('POST', '/api/session', { motdepasse: 'tiroir à papiers' });
  const d = { nom: 'Pirate', description: 'x' };
  assert.equal((await a('POST', '/api/domaines', d, { origin: 'https://autre.maison' })).code, 403);
  assert.equal((await a('POST', '/api/domaines', d, { origin: 'null' })).code, 403);
  assert.equal((await a('POST', '/api/domaines', d, { origin: 'http://cartafol.maison' })).code, 201);
  assert.equal((await a('POST', '/api/domaines', { ...d, nom: 'B' }, { origin: 'https://docs.fr', 'x-forwarded-host': 'docs.fr' })).code, 201);
});

test('nouveau domaine : propose les documents, ne déplace que les choisis', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1, 2, 3, 4, 5));
  await s.repos();
  const { corps } = await s.api('POST', '/api/domaines/candidats', { nom: 'Électroménager', description: 'Garanties et notices' });
  assert.deepEqual(corps.map((c: any) => c.titre), ['Garantie du lave-linge']);
  assert.equal((await s.api('GET', `/api/documents/${corps[0].id}`)).corps.domaine, 'Achats', 'rien ne bouge avant l’accord');
  assert.equal((await s.api('POST', '/api/domaines', { nom: 'Électroménager', description: 'Garanties', documents: [corps[0].id, 999] })).code, 201);
  assert.equal((await s.api('GET', `/api/documents/${corps[0].id}`)).corps.domaine, 'Électroménager');
});

test('fiche : question, correction vérifiée, annulation, liste et proches', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1, 2, 3, 4, 5, 6, 7));
  assert.equal((await s.api('GET', '/api/envois')).corps.length, 1);
  await s.repos();
  assert.deepEqual((await s.api('GET', '/api/envois')).corps, []);
  const l = (await s.api('GET', '/api/documents?limite=1')).corps;
  assert.deepEqual([l.total, l.documents.length], [4, 1]);
  const elec = (await s.api('GET', '/api/documents?domaine=Logement')).corps.documents[0];
  assert.equal(elec.montant, '84,20\u00a0€');
  const d = (await s.api('GET', '/api/documents?etat=a_verifier')).corps.documents.at(-1);
  const f = (await s.api('GET', `/api/documents/${d.id}`)).corps;
  assert.deepEqual([f.question.sorte, f.question.choix.map((c: any) => c.libelle)], ['champ', ['449,00\u00a0€', '494,00\u00a0€']]);
  assert.equal((await s.api('PATCH', `/api/documents/${d.id}`, { champs: [{ id: f.champs[0].id, valeur: 'beaucoup' }] })).code, 400);
  const r = (await s.api('PATCH', `/api/documents/${d.id}`, { champs: [{ id: f.champs[0].id, valeur: '449.00' }] })).corps;
  assert.deepEqual([r.question, r.corrections.length], [null, 1]);
  const an = (await s.api('POST', `/api/corrections/${r.corrections[0]}/annuler`)).corps;
  assert.deepEqual([an.champs[0].valeur, an.etat, an.question.sorte], ['494.00', 'a_verifier', 'champ']);
  // Les documents 6 et 7 ont la même fiche que la garantie : très proches. La facture, non.
  const p = (await s.api('GET', `/api/documents/${d.id}/proches`)).corps;
  assert.deepEqual(p.map((x: any) => x.titre), ['Garantie du lave-linge', 'Garantie du lave-linge']);
  assert.ok(p.every((x: any) => x.id !== d.id));
  s.base.faire('DELETE FROM sens');
  assert.deepEqual((await s.api('GET', `/api/documents/${d.id}/proches`)).corps, []);
  const mini = await s.api('GET', `/api/pages/${f.contenu[0].id}/image?largeur=160`);
  assert.equal(mini.code, 200);
});

test('réglages : la clé saisie débloque la file, reste secrète et survit au redémarrage', async () => {
  const CLE = 'sk-or-tres-secrete-1234';
  const recu: { modele: string; url: string; cle: string }[] = [];
  const faux = http.createServer(async (req, res) => {
    let t = ''; for await (const c of req) t += c;
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/models') { res.end(JSON.stringify({ data: [{ id: 'z/vision', architecture: { input_modalities: ['text', 'image'] } }, { id: 'a/texte', architecture: { input_modalities: ['text'] } }] })); return; }
    const d = JSON.parse(t), nom = d.response_format?.json_schema.name;
    recu.push({ modele: d.model, url: req.url!, cle: req.headers.authorization! });
    if (!req.headers.authorization!.endsWith(CLE)) { res.statusCode = 401; res.end(JSON.stringify({ error: { code: 401, message: 'No auth' } })); return; }
    const v = nom === 'extraction' ? { pages: [{ contenu: CONTENUS[1], debut_document: true }] } : nom ? classerTexte(d.messages[1].content[0].text) : null;
    res.end(JSON.stringify(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }], usage: { cost: 0.001 } } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vecteur(x) })), usage: { cost: 0 } }));
  }).listen(0, '127.0.0.1');
  await once(faux, 'listening');
  const dossier = dossierTemporaire(), config = lireConfig({ CARTAFOL_DATA: dossier, SEARCH_DIMENSIONS: String(DIM), OPENROUTER_URL: `http://127.0.0.1:${(faux.address() as { port: number }).port}` });
  const lignes: string[] = [], noter = (o: object, m: string) => { lignes.push(m + JSON.stringify(o)); };
  const ouvrir = async () => { const x = await creerServeur(config, { delaiMs: 60_000, pauseMs: 5, journal: { info: noter, warn: noter } }); return { x, api: async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => { const r = await x.app.inject({ method, url, headers: { authorization: `Bearer ${x.jeton}` }, ...(payload ? { payload } : {}) }); return { code: r.statusCode, corps: r.json(), brut: r.body }; } }; };
  let { x, api } = await ouvrir();
  menage.push(async () => { await x.fermer(); faux.closeAllConnections(); faux.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

  const corps = new FormData();
  corps.append('f', new Blob([new Uint8Array((await photos(1))[0]!)]), 'a.png');
  const q = new Request('http://x', { method: 'POST', body: corps });
  const envoi = (await x.app.inject({ method: 'POST', url: '/api/envois', headers: { authorization: `Bearer ${x.jeton}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) })).json();
  await jusqua(async () => (await api('GET', `/api/envois/${envoi.id}`)).corps.attente);
  assert.match((await api('POST', '/api/reglages/tester')).corps.erreur, /Clé OpenRouter absente/);

  // Le prochain essai est dans une minute : seule la saisie de la clé peut le lancer aussitôt.
  const r = await api('PATCH', '/api/reglages', { cle: CLE, modele: 'z/vision', modele_texte: 'a/texte', plafond: 3 });
  assert.equal(r.corps.cle, '1234');
  assert.doesNotMatch(r.brut, new RegExp(CLE));
  await jusqua(async () => (await api('GET', `/api/envois/${envoi.id}`)).corps.etat === 'termine');
  await jusqua(() => !x.base.un('SELECT 1 FROM tache'));
  assert.deepEqual(recu.map((k) => k.modele), ['z/vision', 'a/texte', 'qwen/qwen3-embedding-8b']);
  const essai = (await api('POST', '/api/reglages/tester')).corps;
  assert.deepEqual([essai.ok, essai.montant_lu, essai.date_lue, essai.erreur_recherche], [true, true, true, null]);
  assert.ok(essai.cout > 0);
  assert.deepEqual((await api('GET', '/api/reglages/modeles')).corps, ['z/vision']);

  assert.equal((await api('PATCH', '/api/reglages', { url: 'http://127.0.0.1:1' })).code, 400, 'la clé ne part pas vers une autre adresse');
  assert.equal((await api('PATCH', '/api/reglages', { url: 'file:///etc' })).code, 400);
  assert.equal((await api('PATCH', '/api/reglages', { plafond: 0 })).code, 200);
  assert.match((await api('POST', '/api/reglages/tester')).corps.erreur, /Plafond mensuel de 0 \$/);
  await api('PATCH', '/api/reglages', { plafond: 3 });

  const n = recu.length;
  await x.fermer();
  ({ x, api } = await ouvrir());
  await jusqua(() => !x.base.un('SELECT 1 FROM tache'));
  assert.equal(recu.length, n, 'un redémarrage ne refait pas l’index');
  assert.deepEqual([(await api('GET', '/api/reglages')).corps.cle, (await api('GET', '/api/reglages')).corps.modele], ['1234', 'z/vision']);
  await api('PATCH', '/api/reglages', { modele_recherche: 'autre/modele' });
  await jusqua(async () => { const { index } = (await api('GET', '/api/reglages')).corps; return index.total && index.total === index.faits; });
  assert.equal(recu.at(-1)!.modele, 'autre/modele');

  // Rien de lisible sur le disque ni dans le journal, et une clé perdue n'empêche pas de démarrer.
  await x.fermer();
  for (const f of fs.readdirSync(dossier).filter((f) => f.startsWith('cartafol.db'))) assert.equal(fs.readFileSync(path.join(dossier, f)).includes(CLE), false, f);
  assert.equal(lignes.some((l) => l.includes(CLE)), false);
  fs.rmSync(path.join(dossier, 'secret-key'));
  ({ x, api } = await ouvrir());
  assert.deepEqual([(await api('GET', '/api/reglages')).corps.cle, (await api('GET', '/api/reglages')).corps.a_ressaisir], [null, ['OPENROUTER_API_KEY']]);
});

test('réglages : la recherche peut passer par un autre service, avec sa propre clé', async () => {
  const service = async (cle: string) => {
    const recu: { url: string; cle: string; corps: any }[] = [], etat = { code: 200 };
    const h = http.createServer(async (req, res) => {
      let t = ''; for await (const c of req) t += c;
      const d = JSON.parse(t);
      recu.push({ url: req.url!, cle: req.headers.authorization!, corps: d });
      res.setHeader('Content-Type', 'application/json');
      const code = req.headers.authorization === `Bearer ${cle}` ? etat.code : 401;
      if (code !== 200) { res.statusCode = code; res.end(JSON.stringify({ error: { code, message: 'refus' } })); return; }
      const nom = d.response_format?.json_schema.name;
      const v = nom === 'extraction' ? { pages: [{ contenu: CONTENUS[1], debut_document: true }] } : nom ? classerTexte(d.messages[1].content[0].text) : null;
      res.end(JSON.stringify(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }] } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vecteur(x) })) }));
    }).listen(0, '127.0.0.1');
    await once(h, 'listening');
    menage.push(() => { h.closeAllConnections(); h.close(); });
    return { recu, etat, url: `http://127.0.0.1:${(h.address() as { port: number }).port}` };
  };
  const lecture = await service('cle-lecture-1111'), sens = await service('cle-sens-2222'), dossier = dossierTemporaire();
  const x = await creerServeur(lireConfig({ CARTAFOL_DATA: dossier, SEARCH_DIMENSIONS: String(DIM), OPENROUTER_URL: lecture.url, OPENROUTER_API_KEY: 'cle-lecture-1111' }), { delaiMs: 20, pauseMs: 5 });
  menage.push(async () => { await x.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const api = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => { const r = await x.app.inject({ method, url, headers: { authorization: `Bearer ${x.jeton}` }, ...(payload ? { payload } : {}) }); return { code: r.statusCode, corps: r.json(), brut: r.body }; };
  const essayer = async () => (await api('POST', '/api/reglages/tester-recherche')).corps.erreur;

  // Par défaut, le même service et la même clé.
  let v = (await api('GET', '/api/reglages')).corps;
  assert.deepEqual([v.url_recherche, v.cle_recherche], ['', null]);
  assert.equal(await essayer(), null);
  assert.deepEqual([lecture.recu.at(-1)!.url, lecture.recu.at(-1)!.corps.provider.zdr, sens.recu.length], ['/embeddings', true, 0]);

  assert.equal((await api('PATCH', '/api/reglages', { url_recherche: sens.url })).code, 400, 'la clé de lecture ne sert pas ailleurs');
  assert.equal((await api('PATCH', '/api/reglages', { url_recherche: 'file:///etc', cle_recherche: 'x' })).code, 400);
  const r = await api('PATCH', '/api/reglages', { url_recherche: `${sens.url}/`, cle_recherche: 'cle-sens-2222' });
  assert.deepEqual([r.corps.url_recherche, r.corps.cle_recherche, r.corps.cle], [sens.url, '2222', '1111']);
  assert.doesNotMatch(r.brut, /cle-sens/);

  // Des erreurs répétées font abandonner l'indexation ; corriger les réglages la relance, sans changer de modèle.
  sens.etat.code = 400;
  const corps = new FormData();
  corps.append('f', new Blob([new Uint8Array((await photos(1))[0]!)]), 'a.png');
  const q = new Request('http://x', { method: 'POST', body: corps });
  await x.app.inject({ method: 'POST', url: '/api/envois', headers: { authorization: `Bearer ${x.jeton}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) });
  await jusqua(() => x.base.un('SELECT 1 FROM passage') && !x.base.un('SELECT 1 FROM tache'));
  assert.equal((await api('GET', '/api/reglages')).corps.index.faits, 0);
  assert.match(await essayer(), /Service de recherche, erreur 400/);
  sens.etat.code = 200;
  await api('PATCH', '/api/reglages', { url_recherche: sens.url });
  await jusqua(async () => { const { index } = (await api('GET', '/api/reglages')).corps; return index.total && index.total === index.faits; });
  assert.ok(sens.recu.every((k) => k.url === '/embeddings' && k.cle === 'Bearer cle-sens-2222' && !('provider' in k.corps)));
  assert.ok(lecture.recu.every((k) => k.cle === 'Bearer cle-lecture-1111'));
  assert.equal(lecture.recu.filter((k) => k.url === '/embeddings').length, 1);
  for (const f of fs.readdirSync(dossier).filter((f) => f.startsWith('cartafol.db'))) assert.equal(fs.readFileSync(path.join(dossier, f)).includes('cle-sens-2222'), false, f);

  // Retour au même service : l'autre clé est oubliée.
  v = (await api('PATCH', '/api/reglages', { url_recherche: '' })).corps;
  assert.deepEqual([v.url_recherche, v.cle_recherche, x.reglages.lire().SEARCH_API_KEY], ['', null, '']);
  const n = sens.recu.length;
  assert.equal(await essayer(), null);
  assert.equal(sens.recu.length, n);
});

test('Telegram se règle, se change et se retire sans redémarrer', async () => {
  const tg = await fauxTelegram();
  menage.push(() => tg.fermer());
  const s = await nouveau({ TELEGRAM_URL: tg.env.TELEGRAM_URL, TELEGRAM_WAIT_SECONDS: '0.15' });
  const jeton = (j: string) => s.app.inject({ method: 'PUT', url: '/api/telegram/jeton', headers: { authorization: `Bearer ${s.jeton}` }, payload: { jeton: j } });
  assert.deepEqual((await s.api('GET', '/api/telegram')).corps, { actif: false, etat: 'arrete', bot: null, comptes: [], effacer: false });
  assert.equal((await s.api('POST', '/api/telegram/lien')).code, 409);
  assert.equal((await jeton('nimporte')).statusCode, 400);
  assert.match((await jeton('999:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi')).json().erreur, /ne reconnaît pas/);
  const r = await jeton(JETON);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.includes(JETON), false);
  await jusqua(async () => (await s.api('GET', '/api/telegram')).corps.etat === 'connecte');
  const { lien, qr } = (await s.api('POST', '/api/telegram/lien')).corps;
  assert.match(qr, /^<svg/);
  const moi = tg.compte(7);
  moi.ecrire(`/start ${lien.split('start=')[1]}`);
  await moi.lire(/compte est relié/);
  moi.photo((await photos(1))[0]!);
  await moi.lire(/1 fichier reçu/);
  moi.toucher('Terminé');
  await moi.lire(/Facture/);
  await jeton(JETON); // le même bot : les comptes restent
  assert.equal((await s.api('GET', '/api/telegram')).corps.comptes.length, 1);
  assert.equal((await s.api('PATCH', '/api/telegram', { effacer: true })).corps.effacer, true);
  assert.equal(JSON.parse((await jeton('')).body).actif, false);
  const n = tg.messages.length;
  moi.ecrire('/aide');
  await new Promise((ok) => setTimeout(ok, 400));
  assert.equal(tg.messages.length, n);
});

test('interface : pages servies, adresses inconnues de l’API en JSON', async () => {
  const s = await nouveau();
  const r = await s.app.inject({ url: '/documents/3', headers: { accept: 'text/html' } });
  assert.ok([200, 503].includes(r.statusCode));
  assert.match(r.headers['content-security-policy']!.toString(), /frame-ancestors 'none'/);
  assert.equal((await s.app.inject({ url: '/../package.json' })).body.includes('workspaces'), false);
  assert.equal((await s.api('GET', '/api/rien')).code, 404);
});
