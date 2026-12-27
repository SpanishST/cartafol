import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { rangerReception } from '../src/api-devices.ts';
import { creerStockage } from '../src/storage.ts';
import { demarrer, DIM, dossierTemporaire, fauxMoteur, photos } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage) await f(); });
const nouveau = async () => {
  const dossier = dossierTemporaire(), s = await demarrer(dossier, fauxMoteur(), DIM);
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const tel = (jeton: string) => async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object | Buffer) => {
    const r = await s.app.inject({ method, url, headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(Buffer.isBuffer(payload) ? { 'content-type': 'application/octet-stream' } : {}) }, ...(payload ? { payload } : {}) });
    return { code: r.statusCode, corps: r.headers['content-type']?.toString().includes('json') ? r.json() : r.body };
  };
  const relier = async () => {
    const { lien } = (await s.api('POST', '/api/appareils/lien', { adresse: 'http://192.168.1.5:8080/telephones' })).corps, u = new URL(lien);
    assert.equal(u.searchParams.get('serveur'), 'http://192.168.1.5:8080');
    return { code: u.searchParams.get('code')!, ...(await tel('')('POST', '/api/appareils', { code: u.searchParams.get('code'), nom: 'Pixel' })) .corps };
  };
  return { ...s, dossier, tel, relier };
};

test('liaison par code : une seule fois, jeton révocable, réglages interdits', async () => {
  const s = await nouveau(), anonyme = s.tel('');
  assert.equal((await anonyme('GET', '/api/appareils')).code, 401);
  assert.equal((await anonyme('POST', '/api/appareils/lien', { adresse: 'http://a' })).code, 401);
  assert.equal((await anonyme('POST', '/api/appareils', { code: 'inventé' })).code, 401);
  const r = await s.relier(), t = s.tel(r.jeton);
  assert.equal((await anonyme('POST', '/api/appareils', { code: r.code })).code, 401, 'un code ne sert qu’une fois');
  assert.equal((await t('GET', '/api/documents')).code, 200);
  for (const [m, u] of [['GET', '/api/reglages'], ['PATCH', '/api/reglages'], ['POST', '/api/reglages/tester'], ['GET', '/api/telegram'], ['PUT', '/api/telegram/jeton'], ['GET', '/api/appareils'], ['GET', '/api/%61ppareils'], ['DELETE', '/api/appareils/1'], ['POST', '/api/appareils/lien'], ['DELETE', '/api/compte'], ['PATCH', '/api/compte'], ['POST', '/api/session']] as const) assert.equal((await t(m, u, m === 'GET' || m === 'DELETE' ? undefined : {})).code, 403, `${m} ${u}`);
  assert.doesNotMatch(JSON.stringify(s.base.tous('SELECT * FROM appareil')), new RegExp(r.jeton));
  assert.equal((await s.api('GET', '/api/appareils')).corps.appareils[0].nom, 'Pixel');
  assert.equal((await s.api('DELETE', `/api/appareils/${r.id}`)).code, 204);
  assert.equal((await t('GET', '/api/documents')).code, 401);
});

test('liaison par mot de passe, et retrait par le téléphone', async () => {
  const s = await nouveau(), anonyme = s.tel('');
  assert.equal((await anonyme('POST', '/api/appareils', { motdepasse: 'n’importe quoi' })).code, 401, 'aucun mot de passe choisi : rien ne s’ouvre');
  await anonyme('POST', '/api/session', { motdepasse: 'tiroir à papiers' });
  assert.equal((await anonyme('POST', '/api/appareils', { motdepasse: 'faux' })).code, 401);
  const { corps, code } = await anonyme('POST', '/api/appareils', { motdepasse: 'tiroir à papiers', nom: 'Galaxy' });
  assert.equal(code, 201);
  assert.equal((await s.tel(corps.jeton)('DELETE', '/api/appareils/moi')).code, 204);
  assert.equal((await s.tel(corps.jeton)('GET', '/api/etat')).code, 401);
});

test('envoi page par page : reprise, ordre, coupes, répétition sans doublon', async () => {
  const s = await nouveau(), t = s.tel((await s.relier()).jeton), id = crypto.randomUUID(), p = await photos(1, 2, 3, 4, 5), noms = p.map((_, i) => `page ${i + 1}.jpg`);
  for (const n of [5, 1, 3]) assert.equal((await t('PUT', `/api/envois/${id}/pages/${n}`, p[n - 1]!)).code, 204);
  const manque = await t('POST', `/api/envois/${id}/terminer`, { noms, coupes: [4] });
  assert.equal(manque.code, 409);
  assert.deepEqual(manque.corps.manquantes, [2, 4]);
  await t('PUT', `/api/envois/${id}/pages/2`, p[1]!); await t('PUT', `/api/envois/${id}/pages/4`, p[3]!);
  // Le téléphone n'a pas reçu la réponse et recommence, même en parallèle.
  const codes = await Promise.all([1, 2, 3].map(() => t('POST', `/api/envois/${id}/terminer`, { noms, coupes: [4] })));
  assert.ok(codes.some((c) => c.code === 202));
  await s.repos();
  const fin = await t('POST', `/api/envois/${id}/terminer`, { noms, coupes: [4] });
  assert.equal(fin.corps.etat, 'termine');
  assert.deepEqual(fin.corps.documents.map((d: any) => [d.titre, d.pages]), [['Facture d’électricité de mars', 3], ['Garantie du lave-linge', 2]]);
  assert.equal(fs.existsSync(path.join(s.dossier, 'inbox', id)), false);
  assert.equal((await t('PUT', `/api/envois/${id}/pages/1`, p[0]!)).code, 204);
  assert.equal(fs.existsSync(path.join(s.dossier, 'inbox', id)), false, 'une page en retard ne laisse rien derrière elle');
  const autre = crypto.randomUUID();
  await t('PUT', `/api/envois/${autre}/pages/1`, p[0]!);
  assert.equal((await t('POST', `/api/envois/${autre}/terminer`, { noms: ['x.jpg'] })).corps.etat, 'doublon');
});

test('envoi page par page : demandes refusées, vieux dossiers effacés', async () => {
  const s = await nouveau(), t = s.tel((await s.relier()).jeton), id = crypto.randomUUID(), [p] = await photos(1);
  assert.equal((await t('PUT', `/api/envois/..%2F..%2Fx/pages/1`, p!)).code, 400);
  assert.equal((await t('PUT', `/api/envois/${id}/pages/0`, p!)).code, 400);
  assert.equal((await t('PUT', `/api/envois/${id}/pages/1`, Buffer.from('ni image ni pdf'))).code, 204);
  assert.equal((await t('POST', `/api/envois/${id}/terminer`, { noms: ['a.jpg'] })).code, 415);
  const d = path.join(s.dossier, 'inbox', id), vieux = new Date(Date.now() - 15 * 86_400_000), stockage = creerStockage(s.dossier);
  await rangerReception(stockage);
  assert.ok(fs.existsSync(d));
  fs.utimesSync(d, vieux, vieux);
  const telegram = path.join(s.dossier, 'inbox', '7-100.jpg');
  fs.writeFileSync(telegram, 'x'); fs.utimesSync(telegram, vieux, vieux);
  await rangerReception(stockage);
  assert.equal(fs.existsSync(d), false);
  assert.ok(fs.existsSync(telegram), 'une photo Telegram attend « Terminé » sans limite');
});

test('même fichier envoyé deux fois en même temps, l’une échoue : l’original reste', async () => {
  const s = await nouveau(), [p] = await photos(1);
  const r = await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? s.envoyer([p!, Buffer.from('illisible')]) : s.envoyer([p!]))));
  assert.ok(r.every(({ code }, i) => (i % 2 ? code === 415 : code < 300)), JSON.stringify(r));
  await s.repos();
  const { chemin } = s.base.un<{ chemin: string }>('SELECT chemin FROM fichier')!;
  assert.ok(fs.existsSync(path.join(s.dossier, chemin)));
  assert.equal((await s.api('GET', '/api/documents')).corps.total, 1);
});
