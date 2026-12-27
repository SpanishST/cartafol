import type { Cle, Message, Parametres } from './shared/i18n.ts';

/** Un message de ce dossier, dont la traduction est vérifiée par les types. */
export const msg = (m: Cle, p?: Parametres): Message => ({ m, ...(p ? { p } : {}) });
