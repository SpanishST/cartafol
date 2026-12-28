import { createT, locale, rules } from './i18n.ts';

export { typeset } from './i18n.ts';
const t = createT(true);
const formatNumber = (n: number, decimals: number) => n.toLocaleString(locale(), { minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, 2) });

export const formatDay = (iso: string) => {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', ...(iso.length === 10 ? { timeZone: 'UTC' } : {}) });
  return rules().formatDay?.(d) ?? d;
};
export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
/** The decimal mark: "," or ".". */
export const decimalMark = () => (1.5).toLocaleString(locale()).replace(/\d/g, '');
export const dollars = (n: number) => { const d = n && n < 0.01 ? 4 : 2; return rules().formatAmount(n.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }), '$'); };
/** "84.20" is shown as "84,20 €" or "€84.20". The sign only appears if the document mentions euros. */
export const formatAmount = (value: string, quote?: string | null) => { const n = formatNumber(Number(value), 2); return /€|\beur/i.test(quote ?? '') ? rules().formatAmount(n, '€') : n; };
export const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** "1 234,5 €" and "€1,234.50" become "1234.5" and "1234.50". Returns null if it is not an amount. */
export const parseAmount = (t: string): string | null => {
  let v = t.replace(/[\s€$£'’]|eur(os?)?/gi, '');
  // With both marks, the last one is the decimal mark. A single mark followed by three digits separates thousands, unless the language uses it for decimals.
  if (/,.*\./.test(v) || (decimalMark() === '.' && /^-?\d{1,3}(,\d{3})+$/.test(v))) v = v.replaceAll(',', '');
  else if (/\..*,/.test(v) || (decimalMark() === ',' && /^-?\d{1,3}(\.\d{3})+$/.test(v))) v = v.replaceAll('.', '');
  v = v.replace(',', '.');
  return /^-?\d+(\.\d{1,2})?$/.test(v) ? v : null;
};

/** Doubts are kept in the database under these fixed names, and translated here. "price: amount missing from the quote" is shown as "Price to confirm": the document page asks the precise question. */
export const describeReason = (r: string) => {
  if (r === 'date hard to read') return t('Date hard to read');
  if (r === 'impossible document date') return t('Impossible date');
  if (r === 'sender not recognised') return t('Sender not recognised');
  if (r.startsWith('classification failed')) return t('Could not be filed');
  return r.includes(': ') ? t('{field} to confirm', { field: capitalize(r.slice(0, r.lastIndexOf(': '))) }) : capitalize(r);
};

const simple = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Whether a name contains what is typed, regardless of accents. */
export const nameContains = (name: string, typed: string) => simple(name).includes(simple(typed.trim()));
/** The chosen categories in a few words. Beyond three, their number is enough. */
export const namesOf = (categories: readonly string[]) => (categories.length > 3 ? t('{n} categories', { n: categories.length }) : categories.join(', '));
/** Cuts a text into pieces, marking the searched words regardless of accents. */
export const highlight = (text: string, q: string): { t: string; m: boolean }[] => {
  const words = new Set((simple(q).match(/[\p{L}\p{N}]+/gu) ?? []).filter((m) => m.length > 2 || /\d/.test(m)));
  return text.split(/([\p{L}\p{N}\p{M}]+)/u).map((t) => ({ t, m: words.has(simple(t)) })).filter((x) => x.t);
};
