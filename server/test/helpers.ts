import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { RIEN, type Moteur } from '@cartafol/core/engine.ts';
import sharp from 'sharp';
import { lireConfig } from '../src/config.ts';
import { creerServeur } from '../src/server.ts';

export const DIM = 8;
export const dossierTemporaire = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cartafol-'));

/** Une image dont la couleur identifie la page : le faux modèle « lit » cette couleur. */
export const photo = (n: number) => sharp({ create: { width: 60, height: 80, channels: 3, background: { r: n * 20, g: 0, b: 0 } } }).png().toBuffer();
export const numeroLu = async (jpeg: Buffer) => Math.round((await sharp(jpeg).stats()).channels[0]!.mean / 20);

// Pages 1 à 3 : une facture d'électricité. Pages 4 et 5 : une garantie de lave-linge.
export const CONTENUS: Record<number, string> = {
  1: 'Électricité du Val\nFacture du 18 mars 2026\nTotal à payer **84,20 €**', 2: 'Détail de la consommation', 3: 'Conditions générales',
  4: 'Maison Verdier\nGarantie du lave-linge, contrat n° 40-218\nPrix 449,00 €', 5: 'Pièces et main-d’œuvre couvertes 24 mois',
};
export const lirePage = (n: number) => ({ contenu: CONTENUS[n] ?? `Page ${n}`, debut_document: n === 1 || n === 4 || n > 5 });
/** Ce que le faux modèle comprend des corrections écrites. */
export const corrigerTexte = (texte: string) => {
  const { phrase, document } = JSON.parse(texte);
  const champ = Object.keys(document).find((k) => k.startsWith('champ_'));
  if (/range-le dans/i.test(phrase)) return { cible: 'domaine', valeur: /dans (\S+)/.exec(phrase)![1]! };
  if (/date/.test(phrase)) return { cible: 'date', valeur: /impossible/.test(phrase) ? '2026-02-31' : '2026-03-12' };
  if (/montant/.test(phrase)) return { cible: champ!, valeur: '99.90' };
  return { cible: 'aucun', valeur: '' };
};
export const classerTexte = (texte: string) => {
  const elec = texte.includes('Électricité');
  return elec
    ? { titre: 'Facture d’électricité de mars', description: 'Consommation de février et mars', type: 'facture', domaine: 'Logement', emetteur: 'Électricité du Val', date_document: '2026-03-18', dates_possibles: [], champs: [{ cle: 'montant total', nature: 'montant', valeur: '84.20', page: 1, citation: 'Total à payer 84,20 €' }] }
    : { titre: 'Garantie du lave-linge', description: 'Appareil couvert deux ans', type: 'garantie', domaine: 'Achats', emetteur: 'Maison Verdier SA', date_document: '', dates_possibles: [], champs: [{ cle: 'prix', nature: 'montant', valeur: '494.00', page: 1, citation: 'Prix 449,00 €' }] };
};
/** Vecteur grossier : un axe par thème, pour simuler la recherche par le sens. */
export const vecteur = (t: string, d = DIM) => Array.from({ length: d }, (_, i) => (i === 0 ? 0.1 : i === 1 && /lectricit|courant/i.test(t) ? 1 : i === 2 && /lave-linge|machine à laver/i.test(t) ? 1 : 0));

export type Faux = Moteur & { appels: string[]; avant: (nom: string) => Promise<void> | void };
export const fauxMoteur = (): Faux => {
  const f: Faux = {
    appels: [], avant: () => {},
    async demander(d) {
      f.appels.push(d.nom);
      await f.avant(d.nom);
      const v = d.nom === 'extraction' ? { pages: await Promise.all(d.images!.map(async (i) => lirePage(await numeroLu(i)))) } : d.nom === 'tri' ? { documents: [...JSON.parse(d.texte).documents.filter((x: any) => /lave-linge/.test(x.titre)).map((x: any) => x.id), 999] } : d.nom === 'correction' ? corrigerTexte(d.texte) : classerTexte(d.texte);
      return { valeur: d.schema.parse(v), usage: RIEN };
    },
    async vectoriser(textes) { f.appels.push('vecteurs'); await f.avant('vecteurs'); return { vecteurs: textes.map((t) => Float32Array.from(vecteur(t))), usage: RIEN }; },
  };
  return f;
};

export const demarrer = async (dossier: string, moteur: Moteur, dim = DIM, env: Record<string, string> = {}, relier?: (lien: string) => void) => {
  const s = await creerServeur(lireConfig({ CARTAFOL_DATA: dossier, SEARCH_DIMENSIONS: String(dim), ...env }), { moteur, delaiMs: 20, ...(relier ? { relier } : {}) });
  const api = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const r = await s.app.inject({ method, url, headers: { authorization: `Bearer ${s.jeton}` }, ...(payload ? { payload } : {}) });
    return { code: r.statusCode, corps: r.headers['content-type']?.toString().includes('json') ? r.json() : r.rawPayload };
  };
  const envoyer = async (fichiers: Buffer[], champs: Record<string, string> = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(champs)) f.append(k, v);
    fichiers.forEach((b, i) => f.append('pages', new Blob([new Uint8Array(b)]), `photo ${i + 1}.png`));
    const q = new Request('http://x', { method: 'POST', body: f });
    const r = await s.app.inject({ method: 'POST', url: '/api/envois', headers: { authorization: `Bearer ${s.jeton}`, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) });
    return { code: r.statusCode, corps: r.json() };
  };
  /** Attend que la file soit vide. */
  const repos = () => jusqua(() => !s.base.un('SELECT 1 FROM tache'));
  return { ...s, api, envoyer, repos };
};
export const jusqua = async (vrai: () => unknown, ms = 30_000) => {
  for (const fin = Date.now() + ms; ; await attendre(10)) { if (await vrai()) return; if (Date.now() > fin) throw new Error('Délai dépassé.'); }
};
export const photos = (...n: number[]) => Promise.all(n.map(photo));
