import { DATE_IMPOSSIBLE, DATE_PEU_LISIBLE, EMETTEUR_INCONNU, ILLISIBLE } from '@cartafol/core/harness.ts';
import { CODES, LANGUES } from '@cartafol/core/shared/i18n.ts';
import { jour, majuscule, montant, raison as doute } from '@cartafol/core/shared/text.ts';
import { CLASSEMENT_IMPOSSIBLE } from './documents.ts';
import { t } from './i18n.ts';
import type { ChampLu, Operations } from './operations.ts';

export type Doc = ReturnType<Operations['document']>;
export const couper = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export const valeurLisible = (c: Pick<ChampLu, 'nature' | 'valeur' | 'citation'>) =>
  c.nature === 'date' && /^\d{4}-\d\d-\d\d$/.test(c.valeur) ? jour(c.valeur) : c.nature === 'montant' && Number.isFinite(Number(c.valeur)) ? montant(c.valeur, c.citation) : c.valeur;

/** Montants écrits dans une citation, au format 84.20. */
export const montantsDans = (citation: string): string[] => {
  const lus = (citation.match(/\d[\d\s.,]*\d|\d/g) ?? []).map((brut) => {
    const m = /^(.*?)(?:[.,](\d{1,2}))?$/s.exec(brut.replace(/\s/g, ''))!;
    return `${m[1]!.replace(/\D/g, '')}.${(m[2] ?? '').padEnd(2, '0')}`;
  });
  return [...new Set(lus)].filter((v) => /^\d{1,9}\.\d\d$/.test(v)).slice(0, 3);
};

/** Une année, ou un nom de mois dans une des langues connues : la ligne parle sans doute de la date. */
const PARLE_DE_DATE = (() => {
  const mois = CODES.flatMap((l) => (['short', 'long'] as const).flatMap((month) => Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i, 15)).toLocaleDateString(LANGUES[l].locale, { month, timeZone: 'UTC' }).replace(/\.$/, ''))));
  return new RegExp(`\\d{4}|(?<!\\p{L})(?:${[...new Set(mois)].map((m) => RegExp.escape(m)).join('|')})(?!\\p{L})`, 'iu');
})();

/** `sorte` dit quoi modifier avec la réponse : la date, l'émetteur, le champ numéro `champ`, ou relancer le classement. */
export type Question = { sorte: 'classement' | 'date' | 'emetteur' | 'champ' | 'libre'; question: string; detail: string; champ: number | null; choix: { libelle: string; valeur: string }[] };

/** Le premier doute d'un document, tourné en question précise avec des réponses proposées. */
export const prochaineQuestion = (d: Doc): Question | null => {
  const [raison] = d.raisons;
  if (d.etat !== 'a_verifier' || !raison) return null;
  const q = (sorte: Question['sorte'], question: string, detail = '', choix: Question['choix'] = [], champ: number | null = null): Question => ({ sorte, question, detail, champ, choix });

  if (raison.startsWith(CLASSEMENT_IMPOSSIBLE)) return q('classement', t('Je n’ai pas réussi à classer ce document.'), t('Son contenu est gardé et se retrouve par la recherche.'));
  if (raison === DATE_PEU_LISIBLE || raison === DATE_IMPOSSIBLE) {
    const [illisible] = d.contenu.flatMap((p) => p.contenu.split('\n')).filter((l) => ILLISIBLE.test(l) && PARLE_DE_DATE.test(l));
    return q('date', t('De quel jour date ce document ?'), illisible ? t('Il est écrit « {citation} »', { citation: couper(illisible.trim(), 150) }) : '', d.dates_possibles.map((x) => ({ libelle: jour(x), valeur: x })));
  }
  if (raison === EMETTEUR_INCONNU) return q('emetteur', t('Qui a envoyé ce document ?'));
  const c = d.champs.find((x) => x.probleme && raison === `${x.cle} : ${x.probleme}`);
  if (c) {
    const cite = c.citation ? t('Il est écrit « {citation} »', { citation: couper(c.citation, 150) }) : '';
    const lus = c.nature === 'montant' && c.probleme === 'montant absent de la citation' ? montantsDans(c.citation ?? '').filter((v) => v !== c.valeur) : [];
    if (lus.length) return q('champ', /^(montant|prix|total|amount|price)/i.test(c.cle) || / (amount|price|total)$/i.test(c.cle) ? t('Quel est le bon {champ} ?', { champ: c.cle }) : t('Quel est le bon montant pour « {champ} » ?', { champ: c.cle }), cite, [...lus, c.valeur].map((v) => ({ libelle: montant(v, c.citation), valeur: v })), c.id);
    return q('champ', t('{champ} : {valeur}. C’est juste ?', { champ: majuscule(couper(c.cle, 60)), valeur: couper(valeurLisible(c), 100) }), c.probleme === 'citation introuvable' ? t('Je ne retrouve pas ce passage dans le document.') : cite, [{ libelle: t('C’est juste'), valeur: c.valeur }], c.id);
  }
  return q('libre', t('Pouvez-vous vérifier ce document ?'), d.raisons.map(doute).join(', '));
};
