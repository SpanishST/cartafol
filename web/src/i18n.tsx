import { Fragment, type ReactNode } from 'react';
import { brancherLangue, choisirLangue, creerT, estLangue, MENU_LANGUES, morceler, type Fichier, type Fichiers, type Langue } from '../../core/src/shared/i18n.ts';
import fr from '../../core/src/shared/locales/fr.ts';

const CLE = 'cartafol.langue';
const garde = (): string | null => { try { return localStorage.getItem(CLE); } catch { return null; } };
const choisie = garde();
/** Le choix fait dans ce navigateur, sinon ses propres langues. */
export const langue: Langue = estLangue(choisie) ? choisie : choisirLangue(navigator.languages) ?? 'en';

/** Un fichier par langue, téléchargé seulement s'il sert. */
const LECTEURS = import.meta.glob<Fichier>(['../../core/src/shared/locales/*.ts', '!**/fr.ts'], { import: 'default' });
export const lireLangue = async (l: Langue): Promise<Fichier> => (l === 'fr' ? fr : LECTEURS[`../../core/src/shared/locales/${l}.ts`]!());
// L'anglais complète les langues dont la traduction n'est pas finie. Les autres modules attendent la fin de cette ligne.
const lus = await Promise.all((langue === 'fr' ? [] : [...new Set<Langue>([langue, 'en'])]).map(async (l) => [l, await lireLangue(l)] as const));
brancherLangue(() => langue, { fr, ...Object.fromEntries(lus) } as Fichiers);
document.documentElement.lang = langue;

export const t = creerT(true);
/** Place des éléments dans une phrase traduite : <a>…</a> passe par `elements.a`. */
export const riche = (texte: string, elements: Record<string, (contenu: string) => ReactNode>) => morceler(texte).map((x, i) => <Fragment key={i}>{x.balise ? elements[x.balise]!(x.t) : x.t}</Fragment>);

/** La liste des langues, chacune écrite dans la sienne. */
export const ListeLangues = <P extends object>({ valeur, choisir, ...p }: { valeur: Langue; choisir: (l: Langue) => void } & P) => <select {...p} value={valeur} onChange={(e) => choisir(e.target.value as Langue)}>{MENU_LANGUES.map(({ code, nom }) => <option key={code} value={code} lang={code}>{nom}</option>)}</select>;
/** Les textes sont lus au chargement : on recharge la page. */
const changer = (l: string) => { try { localStorage.setItem(CLE, l); } catch { /* navigation privée : le choix ne tient pas */ } location.reload(); };
export const ChoixLangue = ({ id, label }: { id?: string; label?: string }) => <ListeLangues id={id} aria-label={label} valeur={langue} choisir={changer} />;
