import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const ici = path.resolve(import.meta.dirname, '..');
const lireJson = (f: string): unknown => JSON.parse(fs.readFileSync(f, 'utf8'));

const Modeles = z.object({
  lecture: z.array(z.object({ id: z.string(), raisonnement: z.enum(['none', 'low', 'medium', 'high']) })).min(1),
  embeddings: z.object({ id: z.string(), dimensions: z.number().int().positive() }),
});
export type Modele = z.infer<typeof Modeles>['lecture'][number];

/** Les variables BENCH_* permettent aux tests de travailler dans un dossier à part. */
export const config = {
  donnees: process.env.BENCH_DONNEES ?? path.join(ici, 'data'),
  resultats: process.env.BENCH_RESULTATS ?? path.join(ici, 'results'),
  url: process.env.OPENROUTER_URL ?? 'https://openrouter.ai/api/v1',
  cle: process.env.OPENROUTER_API_KEY ?? '',
  budget: Number(process.env.BENCH_BUDGET || 2),
  modeles: Modeles.parse(lireJson(path.join(ici, 'models.json'))),
  domaines: z.array(z.object({ nom: z.string(), description: z.string() })).parse(lireJson(path.join(ici, 'domains.json'))),
};

const Attendu = z.object({
  verifie: z.boolean(),
  domaine: z.string(),
  emetteur: z.string(),
  dates: z.array(z.iso.date()),
  montants: z.array(z.string().regex(/^-?\d+\.\d{2}$/, 'écrire 84.20, avec un point et deux décimales')),
});
export type Attendu = z.infer<typeof Attendu>;
const Attendus = z.record(z.string(), Attendu);
const Recherches = z.array(z.object({ requete: z.string().min(1), document: z.string().min(1) }));
export type Recherche = z.infer<typeof Recherches>[number];

const lireOuVide = <T>(nom: string, schema: z.ZodType<T>, vide: T): T => {
  const f = path.join(config.donnees, nom);
  if (!fs.existsSync(f)) return vide;
  const lu = schema.safeParse(lireJson(f));
  if (!lu.success) throw new Error(`${f} est mal rempli :\n${z.prettifyError(lu.error)}`);
  return lu.data;
};
export const lireAttendus = () => lireOuVide('expected.json', Attendus, {});
export const lireRecherches = () => lireOuVide('searches.json', Recherches, []);
export const ecrireJson = (f: string, v: unknown) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
};
