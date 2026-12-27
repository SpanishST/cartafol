import { AsyncLocalStorage } from 'node:async_hooks';
import { brancherLangue, choisirLangue, creerT, langue, lireMessage, messageDErreur, traduire, type Cle, type Langue, type Parametres } from '@cartafol/core/shared/i18n.ts';
import { FICHIERS } from '@cartafol/core/shared/translations.ts';
import { z } from 'zod';

/** Le serveur parle à plusieurs personnes à la fois : chaque demande, chaque conversation porte sa langue. */
const contexte = new AsyncLocalStorage<Langue>();
brancherLangue(() => contexte.getStore() ?? 'fr', FICHIERS);
export const enLangue = <T>(l: Langue, f: () => T): T => contexte.run(l, f);
export const t = creerT();
/** Le texte d'une erreur ou d'un message gardé en base, dans la langue du moment. */
export const enClair = (e: unknown): string => { const c = typeof e === 'string' ? lireMessage(e) : messageDErreur(e); return traduire(langue(), c.m, c.p); };

/** La langue de la machine, pour ce qui s'affiche dans un terminal. */
export const langueSysteme = (env: NodeJS.ProcessEnv = process.env): Langue => choisirLangue([env.CARTAFOL_LANGUAGE, env.LC_ALL, env.LC_MESSAGES, env.LANG, Intl.DateTimeFormat().resolvedOptions().locale].filter((x) => x !== undefined)) ?? 'en';

/** Zod parle déjà une cinquantaine de langues, sous des noms comme « ptBR » ou « de ». */
const messagesZod = (l: string) => { const z2 = z.locales as Record<string, typeof z.locales.en>; return z2[l.replace('-', '')] ?? z2[l.split('-')[0]!] ?? z.locales.en; };

/** Explique ce qui ne va pas dans des données refusées. À analyser avec `reportInput`, sinon Zod ne sait plus ce qu'il a reçu. */
export const expliquer = (e: z.ZodError): string => {
  const { localeError } = messagesZod(langue())();
  return z.prettifyError(new z.ZodError(e.issues.map((i) => {
    if (Object.hasOwn(FICHIERS.en.textes, i.message)) return { ...i, message: t(i.message as Cle) };
    const m = localeError(i as Parameters<typeof localeError>[0]);
    return { ...i, message: (typeof m === 'string' ? m : m?.message) ?? i.message };
  })));
};
export type { Cle, Langue, Parametres };
