import { creerT, lireMessage, type Message, type Parametres } from '../../../core/src/shared/i18n.ts';
import { PARTAGE_EN } from '../../../core/src/shared/locales/en.ts';
import { MOBILE_EN } from '../locales/en.ts';

const EN = { ...PARTAGE_EN, ...MOBILE_EN };
export const t = creerT({ en: EN }, true);
/** Un message à garder sur le disque, traduit seulement quand on l'affiche. */
export const msg = (m: keyof typeof EN, p?: Parametres): Message => (p ? { m, p } : { m });
export const enClair = (garde: string | null) => { const { m, p } = lireMessage(garde ?? ''); return t(m as keyof typeof EN, p); };
