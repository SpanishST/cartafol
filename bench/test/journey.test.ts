// Parcours complet contre un faux serveur OpenRouter : aucune clé, aucun document réel.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'cartafol-bench-'));
const donnees = path.join(dossier, 'data');
let url = '';
let demandes: any[] = [];
let cout = 0.001;
let panne = 0;

const facture = { titre: 'Facture de mars', description: 'Électricité', type: 'facture', domaine: 'Logement', emetteur: 'Électricité du Val', date_document: '2026-03-18', dates_possibles: [], champs: [
  { cle: 'total', nature: 'montant', valeur: '84.20', page: 1, citation: 'Total à payer 84,20 €' },
  { cle: 'emission', nature: 'date', valeur: '2026-03-18', page: 1, citation: 'le 18 mars 2026' },
  { cle: 'inventé', nature: 'montant', valeur: '99.00', page: 1, citation: 'Frais 99,00 €' }] };

const serveur = http.createServer(async (req, res) => {
  let corps = '';
  for await (const c of req) corps += c;
  const b = JSON.parse(corps);
  demandes.push({ route: req.url, ...b });
  const envoyer = (code: number, v: object) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (panne > 0) { panne--; return envoyer(200, { error: { code: 502, message: 'panne du fournisseur' } }); }
  if (req.url === '/embeddings') {
    // Vecteur grossier : un axe par thème.
    const data = b.input.map((t: string, index: number) => ({ index, embedding: Array.from({ length: b.dimensions }, (_, i) => (i === 0 ? 0.1 : i === 1 && /lectricit|courant/.test(t) ? 1 : i === 2 && /chat|animal/.test(t) ? 1 : 0)) }));
    return envoyer(200, { data: data.reverse(), usage: { cost: 0.00001, prompt_tokens: 5 } });
  }
  const images = b.messages[1].content.filter((c: any) => c.type === 'image_url').length;
  const relance = b.messages.length > 2;
  const valeur = b.response_format.json_schema.name === 'extraction'
    ? { pages: Array.from({ length: images }, (_, i) => ({ contenu: i ? 'Suite' : 'Facture du le 18 mars 2026\nTotal à payer **84,20 €**', debut_document: i === 0 })) }
    : facture;
  // Un modèle se trompe une fois de format, pour vérifier la relance.
  const contenu = b.model.startsWith('mistralai') && !relance ? '{"oups":' : JSON.stringify(valeur);
  envoyer(200, { choices: [{ finish_reason: 'stop', message: { content: contenu } }], usage: { cost: cout, prompt_tokens: 100, completion_tokens: 50 } });
});

const bench = (commande: string, env: Record<string, string> = {}) => new Promise<{ code: number | null; sortie: string }>((ok) => {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, '../src/cli.ts'), commande], {
    env: { ...process.env, OPENROUTER_URL: url, OPENROUTER_API_KEY: 'cle-de-test', BENCH_DONNEES: donnees, BENCH_RESULTATS: path.join(dossier, 'results'), BENCH_BUDGET: '2', BENCH_PAUSE_MS: '5', ...env } });
  let sortie = '';
  p.stdout.on('data', (d) => (sortie += d)); p.stderr.on('data', (d) => (sortie += d));
  p.on('close', (code) => ok({ code, sortie }));
});

const pdf = () => {
  const objets = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]/Contents 4 0 R>>', '<</Length 24>>stream\n0 0 1 rg 20 20 90 90 re f\nendstream'];
  let s = '%PDF-1.4\n'; const pos: number[] = [];
  objets.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj${o}endobj\n`; });
  const debut = s.length;
  return s + `xref\n0 5\n0000000000 65535 f \n${pos.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${debut}\n%%EOF`;
};

before(async () => {
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(serveur.address() as { port: number }).port}`;
  const doc = path.join(donnees, 'documents');
  fs.mkdirSync(path.join(doc, 'facture', 'telegram'), { recursive: true });
  const image = (l: number, h: number) => sharp({ create: { width: l, height: h, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  fs.writeFileSync(path.join(doc, 'facture', 'page 2.jpg'), await image(300, 400));
  fs.writeFileSync(path.join(doc, 'facture', 'page 10.jpg'), await image(300, 400));
  fs.writeFileSync(path.join(doc, 'facture', 'telegram', '1.jpg'), await image(150, 200));
  fs.writeFileSync(path.join(doc, 'assurance-chat.pdf'), pdf(), 'latin1');
});
after(() => { serveur.close(); fs.rmSync(dossier, { recursive: true, force: true }); });

test('parcours complet', async (t) => {
  await t.test('verifier compte les documents et les pages', async () => {
    const r = await bench('verifier');
    assert.equal(r.code, 0, r.sortie);
    assert.match(r.sortie, /2 documents, dont 1 aussi reçus par Telegram, 4 pages/);
  });
  await t.test('le plafond de dépense arrête tout', async () => {
    demandes = []; cout = 1;
    const r = await bench('lire', { BENCH_BUDGET: '0.5' });
    assert.equal(r.code, 1);
    assert.match(r.sortie, /Plafond de 0.5 \$ atteint/);
    assert.ok(demandes.length <= 12, `${demandes.length} appels`);
    cout = 0.001;
  });
  await t.test('lire : confidentialité, relances, puis reprise sans repayer', async () => {
    demandes = []; panne = 2;
    const r = await bench('lire');
    assert.equal(r.code, 0, r.sortie);
    assert.doesNotMatch(r.sortie, /ÉCHEC/);
    assert.ok(demandes.every((d) => d.provider.zdr === true && d.provider.data_collection === 'deny'));
    const chat = demandes.find((d) => d.route === '/chat/completions');
    assert.equal(chat.provider.require_parameters, true);
    assert.doesNotMatch(JSON.stringify(chat.response_format), /minimum|maximum|\$schema/);
    assert.match(JSON.stringify(chat.messages), /data:image\/jpeg;base64,/);
    demandes = [];
    const encore = await bench('lire');
    assert.equal(encore.code, 0, encore.sortie);
    assert.equal(demandes.length, 0);
  });
  await t.test('attendus : préremplit sans la valeur inventée, garde les corrections', async () => {
    const f = path.join(donnees, 'expected.json');
    assert.equal((await bench('attendus')).code, 0);
    const a = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(a.facture, { verifie: false, domaine: 'Logement', emetteur: 'Électricité du Val', dates: ['2026-03-18'], montants: ['84.20'] });
    a.facture = { ...a.facture, verifie: true, montants: ['84.20', '12.00'] };
    fs.writeFileSync(f, JSON.stringify(a));
    await bench('attendus');
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')).facture, a.facture);
  });
  await t.test('recherche et rapport', async () => {
    fs.writeFileSync(path.join(donnees, 'searches.json'), JSON.stringify([{ requete: 'note de courant', document: 'facture' }]));
    const r = await bench('recherche');
    assert.equal(r.code, 0, r.sortie);
    assert.match(r.sortie, /1 sur 1 dans les 3 premiers/);
    const rapport = await bench('rapport');
    assert.equal(rapport.code, 0, rapport.sortie);
    assert.match(rapport.sortie, /\| qwen\/qwen4-35b-a3b \| 66,7 % \| 100,0 % \| 100,0 % \| 33,3 % \| 0 sur 2 \| 0 sur 3 \|/);
    assert.match(rapport.sortie, /aucun modèle n’atteint 95 %/);
    assert.match(rapport.sortie, /facture : 12\.00/);
    assert.match(rapport.sortie, /Scan ou photo Telegram/);
  });
  await t.test('fichier mal rempli : message clair', async () => {
    fs.writeFileSync(path.join(donnees, 'searches.json'), '[{"requete": "x"}]');
    const r = await bench('verifier');
    assert.equal(r.code, 1);
    assert.match(r.sortie, /searches\.json est mal rempli/);
  });
});
