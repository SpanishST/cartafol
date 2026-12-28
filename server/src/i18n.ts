import { AsyncLocalStorage } from 'node:async_hooks';
import { connectLanguage, pickLanguage, createT, language, parseMessage, errorMessage, translate, type Key, type Language, type Params } from '@cartafol/core/shared/i18n.ts';
import { TEXTS } from '@cartafol/core/shared/texts.ts';
import { LOCALES } from '@cartafol/core/shared/translations.ts';
import { z } from 'zod';

/** The server talks to several people at once: each request, each chat carries its language. */
const context = new AsyncLocalStorage<Language>();
connectLanguage(() => context.getStore() ?? 'en', LOCALES);
export const inLanguage = <T>(l: Language, f: () => T): T => context.run(l, f);
export const t = createT();
/** The text of an error or of a message kept in the database, in the current language. */
export const toText = (e: unknown): string => { const c = typeof e === 'string' ? parseMessage(e) : errorMessage(e); return translate(language(), c.m, c.p); };

/** The language of the machine, for what is shown in a terminal. */
export const systemLanguage = (env: NodeJS.ProcessEnv = process.env): Language => pickLanguage([env.CARTAFOL_LANGUAGE, env.LC_ALL, env.LC_MESSAGES, env.LANG, Intl.DateTimeFormat().resolvedOptions().locale].filter((x) => x !== undefined)) ?? 'en';

/** Zod already speaks some fifty languages, under names such as "ptBR" or "de". */
const zodMessages = (l: string) => { const z2 = z.locales as Record<string, typeof z.locales.en>; return z2[l.replace('-', '')] ?? z2[l.split('-')[0]!] ?? z.locales.en; };

const TRANSLATED = new Set<string>(TEXTS);
/** Explains what is wrong with refused data. Parse it with `reportInput`, otherwise Zod no longer knows what it received. */
export const explain = (e: z.ZodError): string => {
  const { localeError } = zodMessages(language())();
  return z.prettifyError(new z.ZodError(e.issues.map((i) => {
    if (TRANSLATED.has(i.message)) return { ...i, message: t(i.message as Key) };
    const m = localeError(i as Parameters<typeof localeError>[0]);
    return { ...i, message: (typeof m === 'string' ? m : m?.message) ?? i.message };
  })));
};
export type { Key, Language, Params };
