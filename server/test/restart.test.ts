// Le vrai programme, contre un faux OpenRouter, tué net en plein traitement.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { classerTexte, dossierTemporaire, jusqua, lirePage, numeroLu, photos, vecteur } from './helpers.ts';

test('tué en plein classement, il reprend sans relire ni perdre', async () => {
  const dossier = dossierTemporaire();
  const noms: string[] = [];
  let bloque = true;
  const faux = http.createServer(async (req, res) => {
    let t = '';
    for await (const c of req) t += c;
    const d = JSON.parse(t);
    const nom = req.url === '/embeddings' ? 'vecteurs' : d.response_format.json_schema.name;
    noms.push(nom);
    if (nom === 'classement' && bloque) return; // ne répond jamais
    const contenu = d.messages?.[1].content;
    const images = contenu?.filter((c: any) => c.type === 'image_url').map((c: any) => Buffer.from(c.image_url.url.split(',')[1], 'base64')) ?? [];
    const v = nom === 'extraction' ? { pages: await Promise.all(images.map(async (i: Buffer) => lirePage(await numeroLu(i)))) } : nom === 'classement' ? classerTexte(contenu[0].text) : null;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(v ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(v) } }], usage: { cost: 0.001 } } : { data: d.input.map((x: string, index: number) => ({ index, embedding: vecteur(x, d.dimensions) })), usage: { cost: 0 } }));
  }).listen(0, '127.0.0.1');
  await once(faux, 'listening');
  const jeton = 'jeton-de-test-assez-long';
  const lancer = async () => {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, '../src/index.ts')], {
      env: { ...process.env, CARTAFOL_DATA: dossier, CARTAFOL_TOKEN: jeton, CARTAFOL_LANGUAGE: 'fr', PORT: '0', OPENROUTER_API_KEY: 'x', OPENROUTER_URL: `http://127.0.0.1:${(faux.address() as { port: number }).port}` } });
    let sortie = '';
    p.stdout.on('data', (d) => (sortie += d)); p.stderr.on('data', (d) => (sortie += d));
    try { await jusqua(() => { if (p.exitCode !== null) throw new Error(sortie); return /écoute sur (\S+)/.test(sortie); }, 40_000); } catch (e) { p.kill('SIGKILL'); throw e; } // sinon le test ne finirait jamais
    return { p, url: /écoute sur (\S+)/.exec(sortie)![1]!, sortie: () => sortie };
  };
  const headers = { Authorization: `Bearer ${jeton}` };
  let s = await lancer();
  try {
    const f = new FormData();
    (await photos(1, 2, 3, 4, 5)).forEach((b, i) => f.append('pages', new Blob([new Uint8Array(b)]), `${i}.png`));
    const { id } = await (await fetch(`${s.url}/api/envois`, { method: 'POST', body: f, headers })).json() as { id: string };
    await jusqua(() => noms.filter((n) => n === 'classement').length === 2);
    s.p.kill('SIGKILL');
    await once(s.p, 'exit');
    bloque = false;
    s = await lancer();
    let e: any;
    await jusqua(async () => { e = await (await fetch(`${s.url}/api/envois/${id}`, { headers })).json(); return e.etat === 'termine'; });
    assert.deepEqual(e.documents.map((d: any) => [d.titre, d.pages]), [['Facture d’électricité de mars', 3], ['Garantie du lave-linge', 2]]);
    assert.equal(noms.filter((n) => n === 'extraction').length, 1, 'les images ne sont pas relues');
    assert.doesNotMatch(s.sortie(), new RegExp(jeton), 'le jeton n’apparaît pas dans le journal');
  } finally { s.p.kill('SIGKILL'); await once(s.p, 'exit').catch(() => {}); faux.closeAllConnections(); faux.close(); fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
