import { Fragment, type ReactNode } from 'react';
import { brancherLangue, choisirLangue, creerT, estLangue, LANGUES, morceler, type Langue } from '../../core/src/shared/i18n.ts';
import { PARTAGE_EN } from '../../core/src/shared/locales/en.ts';
import { WEB_EN } from './locales/en.ts';

const CLE = 'cartafol.langue';
const garde = (): string | null => { try { return localStorage.getItem(CLE); } catch { return null; } };
const choisie = garde();
/** Le choix fait dans ce navigateur, sinon ses propres langues. */
export const langue: Langue = estLangue(choisie) ? choisie : choisirLangue(navigator.languages) ?? 'en';
brancherLangue(() => langue);
document.documentElement.lang = langue;

export const t = creerT({ en: { ...PARTAGE_EN, ...WEB_EN } }, true);
/** Place des éléments dans une phrase traduite : <a>…</a> passe par `elements.a`. */
export const riche = (texte: string, elements: Record<string, (contenu: string) => ReactNode>) => morceler(texte).map((x, i) => <Fragment key={i}>{x.balise ? elements[x.balise]!(x.t) : x.t}</Fragment>);

/** Les textes sont lus au chargement : on recharge la page. */
const changer = (l: string) => { try { localStorage.setItem(CLE, l); } catch { /* navigation privée : le choix ne tient pas */ } location.reload(); };
export const ChoixLangue = ({ id, label }: { id?: string; label?: string }) => <select id={id} aria-label={label} value={langue} onChange={(e) => changer(e.target.value)}>{Object.entries(LANGUES).map(([l, { nom }]) => <option key={l} value={l} lang={l}>{nom}</option>)}</select>;
