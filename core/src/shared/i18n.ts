/**
 * Langues de l'interface, partagées par le serveur, le web et l'app. Sans aucune dépendance.
 * Le texte français écrit dans le code sert de clé ; chaque autre langue a son dictionnaire, contrôlé par les types.
 * Pour ajouter une langue : la déclarer ici, puis suivre les erreurs de « npm run types ».
 */
export const LANGUES = { fr: { nom: 'Français', locale: 'fr-FR' }, en: { nom: 'English', locale: 'en-GB' } } as const;
export type Langue = keyof typeof LANGUES;
export const estLangue = (l: unknown): l is Langue => typeof l === 'string' && Object.hasOwn(LANGUES, l);

/** La première langue connue d'une liste comme « fr-CA, en;q=0.8 ». L'anglais sert à qui n'en a aucune. Rend null si rien n'est demandé. */
export const choisirLangue = (demandees: string | readonly string[] | null | undefined): Langue | null => {
  const l = (typeof demandees === 'string' ? demandees.split(',') : demandees ?? []).map((x) => x.trim().toLowerCase().split(/[-_;.@]/)[0]!).filter((x) => /^[a-z]{2,3}$/.test(x));
  return l.length ? l.find(estLangue) ?? 'en' : null;
};

let source: () => Langue = () => 'fr';
/** Dit où lire la langue du moment : choix du navigateur, du téléphone, ou de la demande en cours sur le serveur. */
export const brancherLangue = (f: () => Langue) => { source = f; };
export const langue = () => source();
export const locale = () => LANGUES[source()].locale;

export type Dictionnaire = Readonly<Record<string, string>>;
export type Dictionnaires<D extends Dictionnaire = Dictionnaire> = Record<Exclude<Langue, 'fr'>, D>;
/** Un paramètre peut être lui-même un message à traduire. */
export type Parametres = { [nom: string]: string | number | Message };
export type Message = { m: string; p?: Parametres };

/** Espaces insécables du français. Sans effet sur l'anglais, qui n'en met pas avant la ponctuation. */
export const typo = (t: string) => t.replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»').replace(/ ([?!:;€$])/g, '\u00a0$1');

/**
 * « {nom} » est remplacé par le paramètre. « {n} page|{n} pages » choisit selon n : le français met 0 au singulier, l'anglais au pluriel.
 * « Annuler##correction » s'affiche « Annuler » : la précision sépare deux sens qu'une autre langue dit autrement.
 * Un texte absent du dictionnaire reste en français. `insecable` colle les nombres au mot qui suit.
 */
export const traduire = (dicos: Dictionnaires, l: Langue, cle: string, p: Parametres = {}, insecable = false): string => {
  const nu = cle.split('##')[0]!, texte = l === 'fr' ? nu : dicos[l][cle] ?? nu, formes = 'n' in p ? texte.split('|') : [texte], n = Number(p.n);
  const forme = formes.length > 1 && !(l === 'fr' ? Math.abs(n) < 2 : n === 1) ? formes[1]! : formes[0]!;
  return forme.replace(/\{(\w+)\}( ?)/g, (tout, nom: string, espace: string) => {
    const v = p[nom];
    if (v === undefined) return tout;
    if (typeof v === 'number') return v.toLocaleString(LANGUES[l].locale) + (insecable && espace ? '\u00a0' : espace);
    return (typeof v === 'string' ? v : traduire(dicos, l, v.m, v.p, insecable)) + espace;
  });
};

/** Fonction de traduction d'une partie de Cartafol, dans la langue du moment. `soin` : typographie pour un écran. */
export const creerT = <D extends Dictionnaire>(dicos: Dictionnaires<D>, soin = false) => (cle: keyof D & string, p?: Parametres): string => {
  const r = traduire(dicos, langue(), cle, p, soin);
  return soin && langue() === 'fr' ? typo(r) : r;
};

/** Erreur à montrer à l'utilisateur : elle voyage sans être traduite, et se traduit au moment de l'afficher. */
export class ErreurTraduisible extends Error {
  contenu: Message;
  constructor(contenu: Message | string) { const c = typeof contenu === 'string' ? { m: contenu } : contenu; super(traduire({ en: {} }, 'fr', c.m, c.p)); this.contenu = c; }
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
