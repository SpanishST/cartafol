import fs from 'node:fs';
import path from 'node:path';
import { CODES } from '@cartafol/core/shared/i18n.ts';
import { z } from 'zod';
import { explain, t } from './i18n.ts';
import { LOCAL_IDS, RECOMMENDED } from './local-models.ts';

export const root = path.resolve(import.meta.dirname, '../..');
const Env = z.object({
  CARTAFOL_DATA: z.string().default(path.join(root, 'data')),
  /** Where the documents themselves are kept: a network share, for example. Absent: with the database, in the data folder. */
  CARTAFOL_FILES: z.string().optional(),
  CARTAFOL_TOKEN: z.string().min(16, 'at least 16 characters').optional(),
  /** Language of the titles and descriptions written by the AI. If it is not set here, Cartafol asks after the first password. */
  CARTAFOL_LANGUAGE: z.enum(CODES).optional(),
  CARTAFOL_HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).default(8080),
  OPENROUTER_URL: z.url().default('https://openrouter.ai/api/v1'),
  OPENROUTER_API_KEY: z.string().default(''),
  MODEL: z.string().default('qwen/qwen4-35b-a3b'),
  TEXT_MODEL: z.string().default(''),
  REASONING: z.enum(['none', 'low', 'medium', 'high']).default('none'),
  SEARCH_MODEL: z.string().default('qwen/qwen3-embedding-8b'),
  /** Embedding service. Absent or empty: the same as for the model, with its key. `local`: computed on this server. */
  SEARCH_URL: z.literal('local').or(z.url()).optional(),
  SEARCH_API_KEY: z.string().default(''),
  SEARCH_DIMENSIONS: z.coerce.number().int().positive().default(1024),
  /** With SEARCH_URL=local: one of the models of local-models.ts. */
  SEARCH_LOCAL_MODEL: z.enum(LOCAL_IDS).default(RECOMMENDED),
  /** Where the local search model is downloaded from. */
  HF_ENDPOINT: z.url().default('https://huggingface.co'),
  MONTHLY_BUDGET: z.coerce.number().nonnegative().default(5),
  /** How long the log is kept. */
  LOG_DAYS: z.coerce.number().int().positive().default(90),
  TELEGRAM_TOKEN: z.string().regex(/^\d+:[\w-]{30,}$/, 'copy the token given by @BotFather, it looks like 123456:ABC…').optional(),
  TELEGRAM_URL: z.url().default('https://api.telegram.org'),
  TELEGRAM_WAIT_SECONDS: z.coerce.number().positive().default(3),
  TELEGRAM_DELETE_PHOTOS: z.enum(['yes', 'no']).default('no'),
});

/** Loads the project's .env if there is one. Variables that are already set keep their value. */
export const loadEnv = () => {
  const file = path.join(root, '.env');
  if (fs.existsSync(file)) process.loadEnvFile(file);
};

export const readConfig = (env: NodeJS.ProcessEnv = process.env) => {
  // A variable left empty in .env counts as absent.
  const parsed = Env.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== '')), { reportInput: true });
  if (!parsed.success) throw new Error(`${t('Invalid settings:')}\n${explain(parsed.error)}`);
  return parsed.data;
};
export type Config = ReturnType<typeof readConfig>;
