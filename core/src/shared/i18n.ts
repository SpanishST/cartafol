import en from './locales/en.ts';
import type { TEXTS } from './texts.ts';

/**
 * Languages of the interface, shared by the server, the web and the app. No dependencies.
 * The English text written in the code is the key, listed in texts.ts. Everything that depends on a language is in its file, locales/xx.ts.
 * The code can carry a region, "pt-BR" for example. `name`: as its readers write it.
 */
export const LANGUAGES = {
  en: { name: 'English', locale: 'en-GB' },
  fr: { name: 'Français', locale: 'fr-FR' },
  es: { name: 'Español', locale: 'es-ES' },
  gl: { name: 'Galego', locale: 'gl-ES' },
  it: { name: 'Italiano', locale: 'it-IT' },
  de: { name: 'Deutsch', locale: 'de-DE' },
} as const;
export type Language = keyof typeof LANGUAGES;
export const CODES = Object.keys(LANGUAGES) as [Language, ...Language[]];
export const isLanguage = (l: unknown): l is Language => typeof l === 'string' && Object.hasOwn(LANGUAGES, l);
/** For lists of choices, in alphabetical order. */
export const LANGUAGE_MENU = CODES.map((code) => ({ code, name: LANGUAGES[code].name as string })).sort((a, b) => a.name.localeCompare(b.name));

type Category = [name: string, description: string];
/** What changes from one language to another, apart from the texts. */
export type Rules = {
  /** Number of the form to use in "one page|several pages", starting from 0. There can be only one, or more than two. */
  plural: (n: number) => number;
  formatAmount: (number: string, sign: string) => string;
  /** Between day, month and year when a date is typed in that order. null: only 2026-03-18, because 03/04/2026 is in March or in April depending on the country. */
  dateSeparator: '/' | '.' | '-' | null;
  /** Adjusts a date written in words. */
  formatDay?: (date: string) => string;
  /** Typography of the texts shown on a screen. */
  typeset?: (text: string) => string;
  /** Created on first start. The categories are in the same order in every language; the last one takes whatever fits nowhere else. */
  start: { space: string; categories: [Category, Category, Category, Category, Category, Category, Category, Category, Category] };
  /** Local names of the bot commands, next to the English ones, which always work. Telegram only accepts unaccented lowercase letters. */
  commands?: { search: string; add: string; recent: string; review: string; language: string; help: string };
  /** For the AI prompts, written in English: `language` is therefore the English name of the language, the rest is in the language itself. */
  writing: { language: string; illegible: string; title: string; types: string; keys: [string, string] };
};
export type Key = (typeof TEXTS)[number];
/** A text that is not translated yet is shown in English. "npm run languages" says what is missing. */
export type Locale = Rules & { texts: { readonly [C in Key]?: string } };
export type Locales = { en: Locale } & { [L in Language]?: Locale };

/**
 * The first known language of a list such as "fr-CA, en;q=0.8". The region counts if it is known, otherwise another region will do.
 * English if none of them is known. Returns null if nothing is requested.
 */
export const pickLanguage = <L extends string = Language>(requested: string | readonly string[] | null | undefined, codes: readonly L[] = CODES as readonly string[] as readonly L[]): L | 'en' | null => {
  const base = (c: string) => c.split('-')[0]!;
  const l = (typeof requested === 'string' ? requested.split(',') : requested ?? []).map((x) => x.trim().toLowerCase().split(/[;.@]/)[0]!.replaceAll('_', '-')).filter((x) => /^[a-z]{2,3}(-|$)/.test(x));
  for (const x of l) {
    const found = codes.find((c) => c.toLowerCase() === x) ?? codes.find((c) => c === base(x)) ?? codes.find((c) => base(c) === base(x));
    if (found) return found;
  }
  return l.length ? 'en' : null;
};

let source: () => Language = () => 'en', loaded: Locales = { en };
/** Says where to read the current language: choice of the browser, of the phone, or of the request being handled on the server. And gives the loaded languages. */
export const connectLanguage = (f: () => Language, files: Locales) => { source = f; loaded = files; };
export const language = () => source();
export const locale = () => LANGUAGES[source()].locale;
export const rules = (): Rules => loaded[source()] ?? loaded.en;

/** A parameter can itself be a message to translate. */
export type Params = { [name: string]: string | number | Message };
export type Message = { m: string; p?: Params };

export const typeset = (t: string) => rules().typeset?.(t) ?? t;

/**
 * "{name}" is replaced by the parameter. "{n} page|{n} pages" picks a form from n, with the rule of the language.
 * "Search##title" is shown as "Search": the hint separates two meanings that another language says differently.
 * A missing text is shown in English. `nonBreaking` keeps numbers attached to the word that follows.
 */
export const translate = (l: Language, key: string, p: Params = {}, nonBreaking = false, files: Locales = loaded): string => {
  const translated = (files[l]?.texts as Record<string, string> | undefined)?.[key];
  const text = translated ?? key.split('##')[0]!, forms = 'n' in p ? text.split('|') : [text];
  const { plural } = translated === undefined ? files.en : files[l]!;
  const form = forms[forms.length > 1 ? Math.min(plural(Number(p.n)), forms.length - 1) : 0]!;
  return form.replace(/\{(\w+)\}( ?)/g, (whole, name: string, space: string) => {
    const v = p[name];
    if (v === undefined) return whole;
    if (typeof v === 'number') return v.toLocaleString(LANGUAGES[l].locale) + (nonBreaking && space ? '\u00a0' : space);
    return (typeof v === 'string' ? v : translate(l, v.m, v.p, nonBreaking, files)) + space;
  });
};

/** Translation function in the current language. `forScreen`: typography for a screen. */
export const createT = (forScreen = false) => (key: Key, p?: Params): string => {
  const r = translate(language(), key, p, forScreen);
  return forScreen ? typeset(r) : r;
};

/** Error to show to the user: it travels untranslated, and is translated when shown. */
export class TranslatableError extends Error {
  content: Message;
  constructor(content: Message | string) { const c = typeof content === 'string' ? { m: content } : content; super(translate('en', c.m, c.p)); this.content = c; }
}
export const errorMessage = (e: unknown): Message => (e instanceof TranslatableError ? e.content : { m: e instanceof Error ? e.message : String(e) });
/** To keep a message in the database or on disk. Plain text, written by an older version, stays readable. */
export const serializeMessage = (m: Message) => JSON.stringify(m);
export const parseMessage = (t: string): Message => { if (t.startsWith('{"m":')) try { return JSON.parse(t) as Message; } catch { /* plain text */ } return { m: t }; };

/** Splits "before <a>link</a> after" into pieces, to place interface elements in it. */
export const splitTags = (text: string): { t: string; tag?: string }[] => text.split(/(<(\w+)>.*?<\/\2>)/).flatMap((x, i, l) => {
  if (i % 3 === 2) return [];
  const m = i % 3 === 1 ? /^<(\w+)>(.*)<\/\w+>$/s.exec(x) : null;
  return m ? [{ tag: m[1]!, t: m[2]! }] : x && l ? [{ t: x }] : [];
});
