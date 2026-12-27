import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { preparer } from '@cartafol/core/images.ts';
import { config } from './config.ts';

export type Variante = 'scan' | 'telegram';
export type Entree = { id: string; variante: Variante; fichiers: string[] };

const trier = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true });

const fichiersDe = (dossier: string): string[] =>
  fs.readdirSync(dossier, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => path.join(dossier, e.name)).sort(trier);

/** Un document = un fichier, ou un dossier de pages. Un sous-dossier `telegram` contient les mêmes pages reçues par Telegram. */
export const listerDocuments = (): Entree[] => {
  const racine = path.join(config.donnees, 'documents');
  if (!fs.existsSync(racine)) return [];
  const entrees: Entree[] = [];
  const vus = new Set<string>();
  for (const e of fs.readdirSync(racine, { withFileTypes: true }).sort((a, b) => trier(a.name, b.name))) {
    if (e.name.startsWith('.')) continue;
    const chemin = path.join(racine, e.name);
    const id = e.isDirectory() ? e.name : path.parse(e.name).name;
    if (vus.has(id)) throw new Error(`Deux documents s'appellent « ${id} ». Renommez-en un.`);
    vus.add(id);
    if (e.isFile()) { entrees.push({ id, variante: 'scan', fichiers: [chemin] }); continue; }
    const scan = fichiersDe(chemin);
    if (scan.length) entrees.push({ id, variante: 'scan', fichiers: scan });
    const tg = path.join(chemin, 'telegram');
    if (fs.existsSync(tg)) { const f = fichiersDe(tg); if (f.length) entrees.push({ id, variante: 'telegram', fichiers: f }); }
  }
  return entrees;
};

export const empreinte = (e: Entree): string => {
  const h = createHash('sha256');
  for (const f of e.fichiers) h.update(fs.readFileSync(f));
  return h.digest('hex').slice(0, 16);
};

export const preparerPages = async (e: Entree): Promise<Buffer[]> => {
  const pages: Buffer[] = [];
  for (const f of e.fichiers) {
    try { pages.push(...(await preparer(fs.readFileSync(f)))); } catch (err) { throw new Error(`${path.basename(f)} : ${err instanceof Error ? err.message : err}`); }
  }
  return pages;
};
