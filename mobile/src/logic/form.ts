import type { Champ, Fiche, Modification } from '../../../core/src/shared/contract.ts';
import { regles } from '../../../core/src/shared/i18n.ts';
import { decimale, lireMontant } from '../../../core/src/shared/text.ts';
import { t } from './i18n.ts';

/**
 * « 18/03/2026 », « 18.3.26 » ou « 2026-03-18 » devient 2026-03-18. Rend null si ce n'est pas une date.
 * Si la langue n'a pas de `separateurDate`, seulement 2026-03-18.
 */
export const lireDate = (saisie: string): string | null => {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(saisie.trim()), jma = regles().separateurDate ? /^(\d{1,2})[\s/.-](\d{1,2})[\s/.-](\d{4}|\d{2})$/.exec(saisie.trim()) : null;
  if (!iso && !jma) return null;
  const [a, m, j] = (iso ? [iso[1], iso[2], iso[3]] : [jma![3]!.length === 2 ? `20${jma![3]}` : jma![3], jma![2], jma![1]]).map(Number) as [number, number, number];
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? d.toISOString().slice(0, 10) : null;
};
export const montrerDate = (iso: string | null) => { const s = regles().separateurDate; return iso && s && /^\d{4}-\d\d-\d\d$/.test(iso) ? iso.split('-').reverse().join(s) : iso ?? ''; };
export const montrerChamp = (c: Champ) => (c.nature === 'date' ? montrerDate(c.valeur) : c.nature === 'montant' ? c.valeur.replace('.', decimale()) : c.valeur);

export type Formulaire = { titre: string; domaine: string; espace: number; emetteur: string; date: string; champs: Record<number, string> };
export const remplir = (d: Fiche): Formulaire => ({ titre: d.titre, domaine: d.domaine ?? '', espace: d.espace_id, emetteur: d.emetteur ?? '', date: montrerDate(d.date), champs: Object.fromEntries(d.champs.map((c) => [c.id, montrerChamp(c)])) });

/** Compare le formulaire à la fiche : seulement ce qui a changé, ou les erreurs à montrer. */
export const comparer = (d: Fiche, f: Formulaire): { modification: Modification | null; erreurs: Record<string, string> } => {
  const avant = remplir(d), m: Modification = {}, erreurs: Record<string, string> = {};
  if (f.titre.trim() !== avant.titre) { if (f.titre.trim()) m.titre = f.titre.trim(); else erreurs.titre = t('Donnez un titre.'); }
  if (f.domaine !== avant.domaine) m.domaine = f.domaine;
  if (f.espace !== avant.espace) m.espace = f.espace;
  if (f.emetteur.trim() !== avant.emetteur) m.emetteur = f.emetteur.trim();
  if (f.date.trim() !== avant.date) { const v = f.date.trim() ? lireDate(f.date) : null; if (f.date.trim() && !v) erreurs.date = t('Écrivez la date comme 18/03/2026.'); else m.date = v; }
  const champs: { id: number; valeur: string }[] = [];
  for (const c of d.champs) {
    const saisi = (f.champs[c.id] ?? '').trim();
    if (saisi === avant.champs[c.id]) continue;
    const v = c.nature === 'date' ? lireDate(saisi) : c.nature === 'montant' ? lireMontant(saisi) : saisi;
    if (!v) erreurs[c.id] = c.nature === 'date' ? t('Écrivez la date comme 18/03/2026.') : c.nature === 'montant' ? t('Écrivez un montant, par exemple 84,20.') : t('Écrivez une valeur.');
    else champs.push({ id: c.id, valeur: v });
  }
  if (champs.length) m.champs = champs;
  return { modification: Object.keys(m).length ? m : null, erreurs };
};
