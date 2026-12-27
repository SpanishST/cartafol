import fs from 'node:fs';
import path from 'node:path';
import { CODES } from '@cartafol/core/shared/i18n.ts';
import { z } from 'zod';
import { expliquer, t } from './i18n.ts';

export const racine = path.resolve(import.meta.dirname, '../..');
const Env = z.object({
  CARTAFOL_DATA: z.string().default(path.join(racine, 'data')),
  CARTAFOL_TOKEN: z.string().min(16, 'au moins 16 caractères').optional(),
  /** Langue des titres et descriptions écrits par l'IA. Sans réponse ici, Cartafol la demande après le premier mot de passe. */
  CARTAFOL_LANGUAGE: z.enum(CODES).optional(),
  CARTAFOL_HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).default(8080),
  OPENROUTER_URL: z.url().default('https://openrouter.ai/api/v1'),
  OPENROUTER_API_KEY: z.string().default(''),
  MODEL: z.string().default('qwen/qwen4-35b-a3b'),
  TEXT_MODEL: z.string().default(''),
  REASONING: z.enum(['none', 'low', 'medium', 'high']).default('none'),
  SEARCH_MODEL: z.string().default('qwen/qwen3-embedding-8b'),
  /** Service des embeddings. Absent ou vide : le même que pour le modèle, avec sa clé. */
  SEARCH_URL: z.url().optional(),
  SEARCH_API_KEY: z.string().default(''),
  SEARCH_DIMENSIONS: z.coerce.number().int().positive().default(1024),
  MONTHLY_BUDGET: z.coerce.number().nonnegative().default(5),
  TELEGRAM_TOKEN: z.string().regex(/^\d+:[\w-]{30,}$/, 'recopiez le jeton donné par @BotFather, de la forme 123456:ABC…').optional(),
  TELEGRAM_URL: z.url().default('https://api.telegram.org'),
  TELEGRAM_WAIT_SECONDS: z.coerce.number().positive().default(3),
  TELEGRAM_DELETE_PHOTOS: z.enum(['yes', 'no']).default('no'),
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
