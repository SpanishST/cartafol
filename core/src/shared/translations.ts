import type { Locale, Language } from './i18n.ts';
import de from './locales/de.ts';
import en from './locales/en.ts';
import es from './locales/es.ts';
import fr from './locales/fr.ts';
import gl from './locales/gl.ts';
import it from './locales/it.ts';

/** All the languages, for the server and the app. The web only downloads its own: do not import this file from web/. */
export const LOCALES: Record<Language, Locale> = { en, fr, es, gl, it, de };
