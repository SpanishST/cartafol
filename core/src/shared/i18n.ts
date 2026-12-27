import type en from './locales/en.ts';
import fr from './locales/fr.ts';

/**
 * Langues de l'interface, partagées par le serveur, le web et l'app. Sans aucune dépendance.
 * Le texte français écrit dans le code sert de clé. Tout ce qui dépend d'une langue tient dans son fichier, locales/xx.ts.
 * Le code peut porter une région, « pt-BR » par exemple. `nom` : comme ses lecteurs l'écrivent.
 */
export const LANGUES = {
  fr: { nom: 'Français', locale: 'fr-FR' },
  en: { nom: 'English', locale: 'en-GB' },
  es: { nom: 'Español', locale: 'es-ES' },
  gl: { nom: 'Galego', locale: 'gl-ES' },
  it: { nom: 'Italiano', locale: 'it-IT' },
  de: { nom: 'Deutsch', locale: 'de-DE' },
} as const;
export type Langue = keyof typeof LANGUES;
export const CODES = Object.keys(LANGUES) as [Langue, ...Langue[]];
export const estLangue = (l: unknown): l is Langue => typeof l === 'string' && Object.hasOwn(LANGUES, l);
/** Pour les listes de choix, dans l'ordre alphabétique. */
export const MENU_LANGUES = CODES.map((code) => ({ code, nom: LANGUES[code].nom as string })).sort((a, b) => a.nom.localeCompare(b.nom));

type Domaine = [nom: string, description: string];
/** Ce qui change d'une langue à l'autre, en dehors des textes. */
export type Regles = {
  /** Numéro de la forme à prendre dans « une page|des pages », en partant de 0. Il peut y en avoir une seule, ou plus de deux. */
  pluriel: (n: number) => number;
  montant: (nombre: string, signe: string) => string;
  /** Entre jour, mois et année quand on saisit une date dans cet ordre. null : seulement 2026-03-18, car 03/04/2026 est en mars ou en avril selon les pays. */
  separateurDate: '/' | '.' | '-' | null;
  /** Retouche une date écrite en toutes lettres. */
  jour?: (date: string) => string;
  /** Typographie des textes affichés sur un écran. */
  typo?: (texte: string) => string;
  /** Créés au premier démarrage. Les domaines sont dans le même ordre pour chaque langue ; le dernier reçoit ce qui n'entre nulle part. */
  depart: { espace: string; domaines: [Domaine, Domaine, Domaine, Domaine, Domaine, Domaine, Domaine, Domaine, Domaine] };
  /** Pour les consignes de l'IA, écrites en français : `langue` y est donc nommée en français, le reste est dans la langue. */
  redaction: { langue: string; illisible: string; titre: string; types: string; cles: [string, string] };
};
export type Anglais = Regles & { textes: Record<string, string> };
export type Cle = keyof typeof en.textes;
/** Un texte pas encore traduit s'affiche en anglais. « npm run languages » dit ce qui manque. */
export type Fichier = Regles & { textes: { readonly [C in Cle]?: string } };
export type Fichiers = { fr: Fichier } & { [L in Langue]?: Fichier };

/**
 * La première langue connue d'une liste comme « fr-CA, en;q=0.8 ». La région compte si elle est connue, sinon une autre région convient.
 * L'anglais sert à qui n'en a aucune. Rend null si rien n'est demandé.
 */
export const choisirLangue = <L extends string = Langue>(demandees: string | readonly string[] | null | undefined, codes: readonly L[] = CODES as readonly string[] as readonly L[]): L | 'en' | null => {
  const base = (c: string) => c.split('-')[0]!;
  const l = (typeof demandees === 'string' ? demandees.split(',') : demandees ?? []).map((x) => x.trim().toLowerCase().split(/[;.@]/)[0]!.replaceAll('_', '-')).filter((x) => /^[a-z]{2,3}(-|$)/.test(x));
  for (const x of l) {
    const trouve = codes.find((c) => c.toLowerCase() === x) ?? codes.find((c) => c === base(x)) ?? codes.find((c) => base(c) === base(x));
    if (trouve) return trouve;
  }
  return l.length ? 'en' : null;
};

let source: () => Langue = () => 'fr', charges: Fichiers = { fr };
/** Dit où lire la langue du moment : choix du navigateur, du téléphone, ou de la demande en cours sur le serveur. Et donne les langues chargées. */
export const brancherLangue = (f: () => Langue, fichiers: Fichiers) => { source = f; charges = fichiers; };
export const langue = () => source();
export const locale = () => LANGUES[source()].locale;
export const regles = (): Regles => charges[source()] ?? charges.en ?? charges.fr;

/** Un paramètre peut être lui-même un message à traduire. */
export type Parametres = { [nom: string]: string | number | Message };
export type Message = { m: string; p?: Parametres };

export const typo = (t: string) => regles().typo?.(t) ?? t;

/**
 * « {nom} » est remplacé par le paramètre. « {n} page|{n} pages » choisit selon n, avec la règle de la langue.
 * « Annuler##correction » s'affiche « Annuler » : la précision sépare deux sens qu'une autre langue dit autrement.
 * Un texte absent s'affiche en anglais, sinon en français. `insecable` colle les nombres au mot qui suit.
 */
export const traduire = (l: Langue, cle: string, p: Parametres = {}, insecable = false, fichiers: Fichiers = charges): string => {
  const dans = (x: Langue): string | undefined => (fichiers[x]?.textes as Record<string, string> | undefined)?.[cle];
  const de: Langue = l === 'fr' ? 'fr' : dans(l) !== undefined ? l : dans('en') !== undefined ? 'en' : 'fr';
  const texte = dans(de) ?? cle.split('##')[0]!, formes = 'n' in p ? texte.split('|') : [texte];
  const forme = formes[formes.length > 1 ? Math.min(fichiers[de]!.pluriel(Number(p.n)), formes.length - 1) : 0]!;
  return forme.replace(/\{(\w+)\}( ?)/g, (tout, nom: string, espace: string) => {
    const v = p[nom];
    if (v === undefined) return tout;
    if (typeof v === 'number') return v.toLocaleString(LANGUES[l].locale) + (insecable && espace ? '\u00a0' : espace);
    return (typeof v === 'string' ? v : traduire(l, v.m, v.p, insecable, fichiers)) + espace;
  });
};

/** Fonction de traduction dans la langue du moment. `soin` : typographie pour un écran. */
export const creerT = (soin = false) => (cle: Cle, p?: Parametres): string => {
  const r = traduire(langue(), cle, p, soin);
  return soin ? typo(r) : r;
};

/** Erreur à montrer à l'utilisateur : elle voyage sans être traduite, et se traduit au moment de l'afficher. */
export class ErreurTraduisible extends Error {
  contenu: Message;
  constructor(contenu: Message | string) { const c = typeof contenu === 'string' ? { m: contenu } : contenu; super(traduire('fr', c.m, c.p)); this.contenu = c; }
}
export const messageDErreur = (e: unknown): Message => (e instanceof ErreurTraduisible ? e.contenu : { m: e instanceof Error ? e.message : String(e) });
/** Pour garder un message en base ou sur le disque. Un texte simple, écrit par une ancienne version, reste lisible. */
export const ecrireMessage = (m: Message) => JSON.stringify(m);
export const lireMessage = (t: string): Message => { if (t.startsWith('{"m":')) try { return JSON.parse(t) as Message; } catch { /* texte simple */ } return { m: t }; };

/** Coupe « avant <a>lien</a> après » en morceaux, pour y placer des éléments d'interface. */
export const morceler = (texte: string): { t: string; balise?: string }[] => texte.split(/(<(\w+)>.*?<\/\2>)/).flatMap((x, i, l) => {
  if (i % 3 === 2) return [];
  const m = i % 3 === 1 ? /^<(\w+)>(.*)<\/\w+>$/s.exec(x) : null;
  return m ? [{ balise: m[1]!, t: m[2]! }] : x && l ? [{ t: x }] : [];
});
