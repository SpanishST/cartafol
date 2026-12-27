import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { expliquer, t } from './i18n.ts';

export const racine = path.resolve(import.meta.dirname, '../..');
const Env = z.object({
  CARTAFOL_DONNEES: z.string().default(path.join(racine, 'data')),
  CARTAFOL_JETON: z.string().min(16, 'au moins 16 caractères').optional(),
  /** Langue des titres et descriptions écrits par l'IA. Sans réponse ici, c'est celle de la personne qui choisit le mot de passe. */
  LANGUE: z.enum(['fr', 'en']).optional(),
  HOTE: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).default(8080),
  OPENROUTER_URL: z.url().default('https://openrouter.ai/api/v1'),
  OPENROUTER_API_KEY: z.string().default(''),
  MODELE: z.string().default('qwen/qwen4-35b-a3b'),
  MODELE_TEXTE: z.string().default(''),
  RAISONNEMENT: z.enum(['none', 'low', 'medium', 'high']).default('none'),
  MODELE_RECHERCHE: z.string().default('qwen/qwen3-embedding-8b'),
  DIMENSIONS: z.coerce.number().int().positive().default(1024),
  BUDGET_MENSUEL: z.coerce.number().nonnegative().default(5),
  TELEGRAM_JETON: z.string().regex(/^\d+:[\w-]{30,}$/, 'recopiez le jeton donné par @BotFather, de la forme 123456:ABC…').optional(),
  TELEGRAM_URL: z.url().default('https://api.telegram.org'),
  TELEGRAM_ATTENTE: z.coerce.number().positive().default(5),
  TELEGRAM_EFFACER: z.enum(['oui', 'non']).default('non'),
});

/** Charge le .env du projet s'il existe. Les variables déjà définies gardent leur valeur. */
export const chargerEnv = () => {
  const fichier = path.join(racine, '.env');
  if (fs.existsSync(fichier)) process.loadEnvFile(fichier);
};

export const lireConfig = (env: NodeJS.ProcessEnv = process.env) => {
  // Une variable laissée vide dans .env compte comme absente.
  const lu = Env.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== '')), { reportInput: true });
  if (!lu.success) throw new Error(`${t('Réglages invalides :')}\n${expliquer(lu.error)}`);
  return lu.data;
};
export type Config = ReturnType<typeof lireConfig>;
