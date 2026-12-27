import type { Message, Parametres } from './shared/i18n.ts';
import type { CORE_EN } from './locales/en.ts';

/** Un message de ce dossier, dont la traduction est vérifiée par les types. */
export const msg = (m: keyof typeof CORE_EN, p?: Parametres): Message => ({ m, ...(p ? { p } : {}) });
