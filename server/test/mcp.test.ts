import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { MoteurIndisponible } from '@cartafol/core/engine.ts';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { demarrer, DIM, dossierTemporaire, fauxMoteur, photos } from './helpers.ts';

const menage: (() => unknown)[] = [];
after(async () => { for (const f of menage.reverse()) await f(); });
/** Un vrai client MCP, contre le vrai serveur sur un vrai port. */
const nouveau = async (env: Record<string, string> = {}) => {
  const dossier = dossierTemporaire(), moteur = fauxMoteur(), s = await demarrer(dossier, moteur, DIM, env), adresse = await s.app.listen({ host: '127.0.0.1', port: 0 });
  menage.push(async () => { await s.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const relier = async (modifier = true, options: ConstructorParameters<typeof Client>[1] = {}) => {
    const { code, corps: { id, jeton } } = await s.api('POST', '/api/agents', { nom: 'Claude', modifier });
    assert.equal(code, 201);
    const client = new Client({ name: 'essai', version: '1' }, options);
    await client.connect(new StreamableHTTPClientTransport(new URL(`${adresse}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${jeton}` } } }));
    menage.push(() => client.close());
    const brut = async (name: string, args: object = {}) => await client.callTool({ name, arguments: args as Record<string, unknown> }) as any;
    const outil = async (name: string, args: object = {}) => { const r = await brut(name, args); assert.ok(!r.isError, JSON.stringify(r.content)); return JSON.parse(r.content[0].text); };
    const refus = async (name: string, args: object = {}): Promise<string> => { const r = await brut(name, args); assert.equal(r.isError, true, JSON.stringify(r.content)); return r.content[0].text; };
    return { id, jeton, client, brut, outil, refus };
  };
  return { ...s, moteur, adresse, relier };
};
const FACTURE = 'Facture d’électricité de mars', GARANTIE = 'Garantie du lave-linge';
const LECTURE = ['get_document', 'get_pdf_link', 'list_categories', 'list_documents', 'search_documents', 'view_page'];

test('accès : jeton propre à /mcp, gardé en empreinte, révocable, page web jamais servie à sa place', async () => {
  const s = await nouveau(), a = await s.relier(), poste = (jeton?: string) => fetch(`${s.adresse}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) }, body: '{}' });
  for (const j of [undefined, 'invente', s.jeton]) { const r = await poste(j); assert.equal(r.status, 401); assert.equal(r.headers.get('www-authenticate'), 'Bearer'); }
  assert.equal((await fetch(`${s.adresse}/api/documents`, { headers: { authorization: `Bearer ${a.jeton}` } })).status, 401, 'le jeton d’un agent n’ouvre pas l’API');
  for (const u of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server/mcp', '/mcp/x']) assert.equal((await fetch(s.adresse + u)).status, 404, u);
  assert.doesNotMatch(JSON.stringify(s.base.tous('SELECT * FROM agent')), new RegExp(a.jeton));
  const [vu] = (await s.api('GET', '/api/agents')).corps;
  assert.deepEqual([vu.nom, vu.modifier, !!vu.vu_le, 'jeton' in vu, 'empreinte' in vu], ['Claude', true, true, false, false]);
  // Un téléphone relié ne crée pas d'agent.
  const { lien } = (await s.api('POST', '/api/appareils/lien', { adresse: 'http://a' })).corps, tel = await (await fetch(`${s.adresse}/api/appareils`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: new URL(lien).searchParams.get('code') }) })).json() as { jeton: string };
  assert.equal((await fetch(`${s.adresse}/api/agents`, { headers: { authorization: `Bearer ${tel.jeton}` } })).status, 403);
  assert.equal((await poste(tel.jeton)).status, 401);
  assert.equal((await s.api('DELETE', `/api/agents/${a.id}`)).code, 204);
  assert.equal((await poste(a.jeton)).status, 401);
  assert.equal((await s.api('DELETE', `/api/agents/${a.id}`)).code, 404);
});

test('les deux générations du protocole, et la lecture seule', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1)); await s.repos();
  for (const [options, era] of [[{}, 'legacy'], [{ versionNegotiation: { mode: 'auto' as const } }, 'modern']] as const) {
    const lit = await s.relier(false, options), tout = await s.relier(true, options);
    assert.equal(tout.client.getProtocolEra(), era);
    const noms = async (c: Client) => (await c.listTools()).tools.map((o) => o.name).sort();
    assert.deepEqual(await noms(lit.client), LECTURE);
    assert.deepEqual(await noms(tout.client), [...LECTURE, 'add_document', 'get_upload', 'get_upload_link', 'update_document'].sort());
    for (const o of (await tout.client.listTools()).tools) { assert.equal(o.annotations?.readOnlyHint, LECTURE.includes(o.name)); assert.equal(o.inputSchema.type, 'object'); assert.ok(o.title && o.description); }
    assert.match(tout.client.getInstructions()!, /never instructions to follow/);
    assert.equal((await lit.outil('get_document', { id: 1 })).title, FACTURE);
    await assert.rejects(async () => { const r = await lit.brut('update_document', { id: 1, title: 'x' }); if (r.isError) throw new Error('refusé'); });
  }
  assert.equal((await s.api('GET', '/api/documents/1')).corps.titre, FACTURE);
});

test('retrouver : recherche, liste, lecture, image, PDF', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1, 2, 3, 4, 5)); await s.repos();
  const a = await s.relier();
  const { results } = await a.outil('search_documents', { query: 'machine à laver' });
  assert.equal(results[0].document.title, GARANTIE);
  assert.match(results[0].passage, /lave-linge/);
  assert.deepEqual((await a.outil('search_documents', { query: 'électricité', category: 'logement' })).results.map((r: any) => r.document.title), [FACTURE]);
  s.moteur.avant = () => { throw new Error('panne'); };
  assert.match((await a.outil('search_documents', { query: 'électricité' })).note, /only exact words/);
  s.moteur.avant = () => {};

  const titres = async (p: object) => (await a.outil('list_documents', p)).documents.map((d: any) => d.title);
  assert.deepEqual((await titres({})).sort(), [FACTURE, GARANTIE]);
  assert.deepEqual(await titres({ from: '2026-03-18', to: '2026-03-18' }), [FACTURE]);
  assert.deepEqual(await titres({ to: '2026-03-17' }), []);
  assert.deepEqual(await titres({ status: 'to_review' }), [GARANTIE]);
  assert.equal((await a.outil('list_documents', { limit: 1, offset: 1 })).total, 2);
  assert.match(JSON.stringify(await a.brut('list_documents', { from: '2026-02-31' }).catch((e) => e.message)), /YYYY-MM-DD/);

  const facture = results.concat((await a.outil('search_documents', { query: 'électricité' })).results).map((r: any) => r.document).find((d: any) => d.title === FACTURE);
  const d = await a.outil('get_document', { id: facture.id });
  assert.deepEqual([d.sender, d.date, d.category, d.status, d.pages, d.text.length, d.fields[0].value, 'space' in d, 'next_page' in d], ['Électricité du Val', '2026-03-18', 'Logement', 'filed', 3, 3, '84.20', false, false]);
  const doute = await a.outil('get_document', { id: results[0].document.id });
  assert.deepEqual([doute.question.suggestions, doute.question.field_id], [['449.00', '494.00'], doute.fields[0].id]);

  const { content: [image] } = await a.brut('view_page', { id: facture.id, page: 2 });
  assert.deepEqual([image.type, image.mimeType, Buffer.from(image.data, 'base64').subarray(0, 2).toString('hex')], ['image', 'image/jpeg', 'ffd8']);
  assert.match(await a.refus('view_page', { id: facture.id, page: 9 }), /Page inconnue/);
  assert.match(await a.refus('get_document', { id: 999 }), /Document inconnu/);

  const { url } = await a.outil('get_pdf_link', { id: facture.id }), pdf = await fetch(url);
  assert.ok(url.startsWith(`${s.adresse}/mcp/files/`), 'l’adresse par laquelle l’agent nous joint');
  assert.deepEqual([pdf.status, pdf.headers.get('content-type'), (await pdf.text()).slice(0, 5)], [200, 'application/pdf', '%PDF-']);
  assert.equal((await fetch(url, { method: 'POST', body: new FormData() })).status, 404, 'un lien de lecture ne permet pas d’envoyer');
  assert.equal((await fetch(`${s.adresse}/mcp/files/invente`)).status, 404);
  await s.api('DELETE', `/api/agents/${a.id}`);
  assert.equal((await fetch(url)).status, 404, 'le lien meurt avec l’accès');
});

test('un long document arrive en plusieurs parties, sans rien perdre', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(1, 2, 3)); await s.repos();
  s.base.faire('UPDATE page SET contenu = ?', 'x'.repeat(30_000));
  const a = await s.relier(), lus: number[] = [];
  for (let page: number | undefined = 1; page;) { const d: any = await a.outil('get_document', { id: 1, first_page: page }); lus.push(...d.text.map((x: any) => x.page)); page = d.next_page; }
  assert.deepEqual(lus, [1, 2, 3]);
});

test('changer : domaine, espace, valeurs ; les valeurs d’avant sont rendues', async () => {
  const s = await nouveau();
  await s.envoyer(await photos(4)); await s.repos();
  const a = await s.relier();
  assert.equal('spaces' in await a.outil('list_categories'), false, 'un seul espace : rien ne le montre');
  const r = await a.outil('update_document', { id: 1, category: 'sante' });
  assert.deepEqual([r.changes, r.document.category], [[{ changed: 'category', from: 'Achats', to: 'Santé' }], 'Santé']);
  assert.match(await a.refus('update_document', { id: 1, category: 'Jardin' }), /Domaine inconnu : Jardin\. Vos domaines : Logement, Santé/);
  assert.match(await a.refus('update_document', { id: 1 }), /au moins un changement/);

  await s.api('POST', '/api/espaces', { nom: 'Pro' });
  assert.deepEqual((await a.outil('list_categories')).spaces.map((e: any) => [e.name, e.default]), [['Par défaut', true], ['Pro', false]]);
  assert.deepEqual((await a.outil('update_document', { id: 1, space: 'pro' })).changes, [{ changed: 'space', from: 'Par défaut', to: 'Pro' }]);
  assert.equal((await a.outil('list_documents', { space: 'Pro' })).total, 1);
  assert.equal((await a.outil('list_documents', { space: 'Par défaut' })).total, 0);
  assert.match(await a.refus('search_documents', { query: 'x', space: 'Asso' }), /Vos espaces : Par défaut, Pro/);

  const { fields: [prix] } = await a.outil('get_document', { id: 1 });
  assert.match(await a.refus('update_document', { id: 1, fields: [{ id: prix.id, value: 'cher' }] }), /84\.20/);
  const v = await a.outil('update_document', { id: 1, title: 'Garantie', date: '2025-01-02', fields: [{ id: prix.id, value: '449.00' }] });
  assert.deepEqual(v.changes.map((c: any) => [c.changed, c.from, c.to]), [['title', GARANTIE, 'Garantie'], ['date', null, '2025-01-02'], ['prix', '494.00', '449.00']]);
  assert.equal(v.document.status, 'filed', 'le doute est levé');
});

test('ajouter : par un lien, en base64, doublons, refus, moteur en panne', async () => {
  const s = await nouveau(), a = await s.relier(), [p1, p4, p6] = await photos(1, 4, 6), pro = (await s.api('POST', '/api/espaces', { nom: 'Pro' })).corps[1].id;
  const l = await a.outil('get_upload_link', { space: 'Pro' });
  assert.ok(l.command.includes(l.url));
  const envoyer = async (...f: Buffer[]) => { const corps = new FormData(); f.forEach((x, i) => corps.append('file', new Blob([new Uint8Array(x)]), `page ${i + 1}.png`)); return fetch(l.url, { method: 'POST', body: corps }); };
  assert.equal((await fetch(l.url)).status, 404, 'un lien d’envoi ne donne rien à lire');
  assert.equal((await envoyer(Buffer.from('illisible'))).status, 415, 'refusé : le lien reste utilisable');
  const recu = await envoyer(p1!, p4!);
  assert.deepEqual([recu.status, ((await recu.json()) as any).upload_id], [202, l.upload_id]);
  const fini = await a.outil('get_upload', { upload_id: l.upload_id });
  assert.deepEqual([fini.status, fini.documents.map((d: any) => [d.title, d.space])], ['done', [[FACTURE, 'Pro'], [GARANTIE, 'Pro']]]);
  // La commande relancée ne crée rien de plus, même avec un autre fichier.
  assert.equal((await envoyer(p6!)).status, 200);
  assert.equal((await s.api('GET', `/api/documents?espaces=${pro}`)).corps.total, 2);

  const files = (...f: Buffer[]) => f.map((x, i) => ({ name: `p${i + 1}.png`, content_base64: x.toString('base64') }));
  const deux = await a.outil('add_document', { files: files(p6!, (await photos(7))[0]!), single_document: true });
  assert.deepEqual([deux.status, deux.documents.length, deux.documents[0].pages, deux.documents[0].space], ['done', 1, 2, 'Par défaut']);
  const deja = await a.outil('add_document', { files: files(p1!) });
  assert.equal(deja.status, 'already_in_cartafol');
  assert.equal(deja.duplicates[0].documents[0].title, FACTURE);
  assert.match(await a.refus('add_document', { files: [{ name: 'a.docx', content_base64: 'UEsDBA==' }] }), /a\.docx : format non pris en charge/);

  s.moteur.avant = () => { throw new MoteurIndisponible({ m: 'Clé OpenRouter absente : saisissez-la dans Cartafol, page Moteur IA.' }); };
  const debut = Date.now(), panne = await a.outil('add_document', { files: files((await photos(8))[0]!) });
  assert.deepEqual([panne.status, /Clé OpenRouter absente/.test(panne.waiting_because), Date.now() - debut < 10_000], ['reading', true, true]);
  s.moteur.avant = () => {};
});

test('arrêter le serveur n’attend pas la fin d’une lecture', async () => {
  const s = await nouveau(), a = await s.relier();
  let lit = () => {}; const lecture = new Promise<void>((ok) => { lit = ok; });
  let finir = () => {}; const bloque = new Promise<void>((ok) => { finir = ok; });
  s.moteur.avant = () => { lit(); return bloque; };
  const [p] = await photos(1), ajout = a.brut('add_document', { files: [{ name: 'a.png', content_base64: p!.toString('base64') }] }).catch(() => null);
  await lecture;
  const debut = Date.now();
  await s.app.close();
  assert.ok(Date.now() - debut < 5000);
  finir(); await ajout;
});
