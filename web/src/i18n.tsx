import { Fragment, type ReactNode } from 'react';
import { connectLanguage, pickLanguage, createT, isLanguage, LANGUAGE_MENU, splitTags, type Locale, type Locales, type Language } from '../../core/src/shared/i18n.ts';
import en from '../../core/src/shared/locales/en.ts';

const KEY = 'cartafol.language';
/** The second key is the one of older versions. */
const kept = (): string | null => { try { return localStorage.getItem(KEY) ?? localStorage.getItem('cartafol.langue'); } catch { return null; } };
const chosen = kept();
/** The choice made in this browser, otherwise its own languages. */
export const language: Language = isLanguage(chosen) ? chosen : pickLanguage(navigator.languages) ?? 'en';

/** One file per language, downloaded only if it is needed. English is already in the code. */
const LOADERS = import.meta.glob<Locale>(['../../core/src/shared/locales/*.ts', '!**/en.ts'], { import: 'default' });
export const loadLanguage = async (l: Language): Promise<Locale> => (l === 'en' ? en : LOADERS[`../../core/src/shared/locales/${l}.ts`]!());
// The other modules wait for this line to finish.
const files: Locales = { en, [language]: await loadLanguage(language) };
connectLanguage(() => language, files);
document.documentElement.lang = language;

export const t = createT(true);
/** Places elements in a translated sentence: <a>…</a> goes through `elements.a`. */
export const rich = (text: string, elements: Record<string, (content: string) => ReactNode>) => splitTags(text).map((x, i) => <Fragment key={i}>{x.tag ? elements[x.tag]!(x.t) : x.t}</Fragment>);

/** The list of languages, each written in its own. */
export const LanguageList = <P extends object>({ value, choose, ...p }: { value: Language; choose: (l: Language) => void } & P) => <select {...p} value={value} onChange={(e) => choose(e.target.value as Language)}>{LANGUAGE_MENU.map(({ code, name }) => <option key={code} value={code} lang={code}>{name}</option>)}</select>;
/** The texts are read on load: reload the page. */
const change = (l: string) => { try { localStorage.setItem(KEY, l); } catch { /* private browsing: the choice does not last */ } location.reload(); };
export const LanguageChoice = ({ id, label }: { id?: string; label?: string }) => <LanguageList id={id} aria-label={label} value={language} choose={change} />;
