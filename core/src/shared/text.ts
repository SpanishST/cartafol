import { creerT, locale, regles } from './i18n.ts';

export { typo } from './i18n.ts';
const t = creerT(true);
const nombre = (n: number, decimales: number) => n.toLocaleString(locale(), { minimumFractionDigits: decimales, maximumFractionDigits: Math.max(decimales, 2) });

export const jour = (iso: string) => {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', ...(iso.length === 10 ? { timeZone: 'UTC' } : {}) });
  return regles().jour?.(d) ?? d;
};
export const heure = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
/** Le signe des décimales : « , » ou « . ». */
export const decimale = () => (1.5).toLocaleString(locale()).replace(/\d/g, '');
export const dollars = (n: number) => { const d = n && n < 0.01 ? 4 : 2; return regles().montant(n.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }), '$'); };
/** « 84.20 » se montre « 84,20 € » ou « €84.20 ». Le signe n'apparaît que si le document parle d'euros. */
export const montant = (valeur: string, citation?: string | null) => { const n = nombre(Number(valeur), 2); return /€|\beur/i.test(citation ?? '') ? regles().montant(n, '€') : n; };
export const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** « 1 234,5 € » et « €1,234.50 » deviennent « 1234.5 » et « 1234.50 ». Rend null si ce n'est pas un montant. */
export const lireMontant = (t: string): string | null => {
  let v = t.replace(/[\s€$£'’]|eur(os?)?/gi, '');
  // Avec les deux signes, le dernier est celui des décimales. Un signe seul suivi de trois chiffres sépare les milliers, si la langue ne s'en sert pas pour les décimales.
  if (/,.*\./.test(v) || (decimale() === '.' && /^-?\d{1,3}(,\d{3})+$/.test(v))) v = v.replaceAll(',', '');
  else if (/\..*,/.test(v) || (decimale() === ',' && /^-?\d{1,3}(\.\d{3})+$/.test(v))) v = v.replaceAll('.', '');
  v = v.replace(',', '.');
  return /^-?\d+(\.\d{1,2})?$/.test(v) ? v : null;
};

/** Les doutes sont gardés en base sous ces noms fixes, et traduits ici. « prix : montant absent de la citation » se dit « Prix à confirmer » : la fiche pose la question précise. */
export const raison = (r: string) => {
  if (r === 'date peu lisible') return t('Date peu lisible');
  if (r === 'date du document impossible') return t('Date impossible');
  if (r === 'émetteur non reconnu') return t('Émetteur non reconnu');
  if (r.startsWith('classement impossible')) return t('Classement impossible');
  return r.includes(' : ') ? t('{champ} à confirmer', { champ: majuscule(r.split(' : ')[0]!) }) : majuscule(r);
};

const simple = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Découpe un texte en morceaux, en marquant les mots cherchés sans tenir compte des accents. */
export const marquer = (texte: string, q: string): { t: string; m: boolean }[] => {
  const mots = new Set((simple(q).match(/[\p{L}\p{N}]+/gu) ?? []).filter((m) => m.length > 2 || /\d/.test(m)));
  return texte.split(/([\p{L}\p{N}\p{M}]+)/u).map((t) => ({ t, m: mots.has(simple(t)) })).filter((x) => x.t);
};
