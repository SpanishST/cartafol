import { jour, majuscule } from '@cartafol/core/shared/text.ts';
import { t } from './i18n.ts';
import { couper, prochaineQuestion, valeurLisible, type Doc } from './questions.ts';

export { couper, jour };
export type Bouton = { text: string; callback_data: string };
export type Clavier = Bouton[][];
export const bouton = (text: string, callback_data: string): Bouton => ({ text, callback_data });

/** Les messages partent en HTML : tout ce qui vient d'un document doit passer par ici. */
export const h = (x: string) => x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const gras = (x: string) => `<b>${h(x)}</b>`;
export const enPages = (n: number) => t('{n} page|{n} pages', { n });
export const enDocuments = (n: number) => t('{n} document|{n} documents', { n });

/** L'espace n'est nommé que s'il y en a plusieurs. */
export const range = (domaine: string, espace: string | null) => (espace === null ? t('Rangé dans {domaine}', { domaine }) : t('Rangé dans {domaine}, espace {espace}', { domaine, espace }));

export const carte = (d: Doc): string => [
  gras(couper(d.titre, 120)),
  h([couper(d.emetteur ?? '', 80), d.date ? jour(d.date) : '', enPages(d.pages)].filter(Boolean).join(', ')),
  ...d.champs.filter((c) => !c.probleme && (c.nature === 'montant' || (c.nature === 'date' && c.valeur !== d.date))).slice(0, 3).map((c) => h(t('{champ} : {valeur}', { champ: majuscule(couper(c.cle, 40)), valeur: valeurLisible(c) }))),
  range(gras(d.domaine ?? ''), d.espace === null ? null : gras(d.espace)),
].join('\n');

export const clavierDocument = ({ id, espace }: Pick<Doc, 'id' | 'espace'>, { pdf = true } = {}): Clavier => [
  [...(pdf ? [bouton(t('Voir le PDF'), `ouv:${id}`)] : []), bouton(t('Corriger'), `cor:${id}`)],
  [bouton(t('Changer de domaine'), `dom:${id}`), ...(espace === null ? [] : [bouton(t('Changer d’espace'), `esp:${id}`)])],
];
export const clavierCorriger = (id: number, separable: boolean): Clavier => [
  [bouton(t('Écrire la correction'), `ecr:${id}`)],
  ...(separable ? [[bouton(t('Pages mal séparées'), `sep:${id}`)]] : []),
  [bouton(t('Supprimer'), `sup:${id}`), bouton(t('Retour'), `ret:${id}`)],
];
/** Un bouton par espace, ceux qui sont choisis portent une coche. */
export const boutonsEspaces = (espaces: { id: number; nom: string }[], choisis: number[], prefixe: string) => espaces.map((e) => bouton(`${choisis.includes(e.id) ? '✓ ' : ''}${e.nom}`, `${prefixe}:${e.id}`));
export const parLignes = (b: Bouton[], n: number): Clavier => Array.from({ length: Math.ceil(b.length / n) }, (_, i) => b.slice(i * n, i * n + n));

/** Le premier doute d'un document, avec un bouton par réponse. */
export const question = (d: Doc): { texte: string; clavier: Clavier } | null => {
  const q = prochaineQuestion(d);
  if (!q) return null;
  const autre = bouton(t('Autre réponse'), `ecr:${d.id}`);
  const choix = q.choix.map((x) => bouton(x.libelle, q.sorte === 'date' ? `dat:${d.id}:${x.valeur}` : q.choix.length > 1 ? `cha:${d.id}:${q.champ}:${x.valeur}` : `cha:${d.id}:${q.champ}`));
  const clavier: Clavier = {
    classement: [[bouton(t('Réessayer'), `rec:${d.id}`), bouton(t('Laisser ainsi'), `ver:${d.id}`)], [autre]],
    date: [...parLignes(choix, 2), [autre, bouton(t('Sans date'), `dat:${d.id}:`)]],
    emetteur: [[bouton(t('Écrire son nom'), `ecr:${d.id}`), bouton(t('Je ne sais pas'), `emi:${d.id}`)]],
    champ: choix.length > 1 ? [...parLignes(choix, 2), [autre]] : [[...choix, autre]],
    libre: [[bouton(t('C’est bon'), `ver:${d.id}`), autre]],
  }[q.sorte];
  const sujet = [d.titre, d.emetteur].filter(Boolean).map((x) => couper(x!, 100)).join(', ');
  return { texte: `${gras(q.question)}\n${h(sujet)}${q.detail ? `\n${h(q.detail)}` : ''}`, clavier: [...clavier, [bouton(t('Voir le PDF'), `ouv:${d.id}`)]] };
};
