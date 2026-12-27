import { creerT, lireMessage, type Cle, type Message, type Parametres } from '../../../core/src/shared/i18n.ts';

export const t = creerT(true);
/** Un message à garder sur le disque, traduit seulement quand on l'affiche. */
export const msg = (m: Cle, p?: Parametres): Message => (p ? { m, p } : { m });
export const enClair = (garde: string | null) => { const { m, p } = lireMessage(garde ?? ''); return t(m as Cle, p); };
