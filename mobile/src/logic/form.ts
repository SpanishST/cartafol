import type { Field, Details, Change } from '../../../core/src/shared/contract.ts';
import { rules } from '../../../core/src/shared/i18n.ts';
import { decimalMark, parseAmount } from '../../../core/src/shared/text.ts';
import { t } from './i18n.ts';

/**
 * "18/03/2026", "18.3.26" or "2026-03-18" becomes 2026-03-18. Returns null if it is not a date.
 * If the language has no `dateSeparator`, only 2026-03-18.
 */
export const parseDate = (input: string): string | null => {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input.trim()), dmy = rules().dateSeparator ? /^(\d{1,2})[\s/.-](\d{1,2})[\s/.-](\d{4}|\d{2})$/.exec(input.trim()) : null;
  if (!iso && !dmy) return null;
  const [y, m, d] = (iso ? [iso[1], iso[2], iso[3]] : [dmy![3]!.length === 2 ? `20${dmy![3]}` : dmy![3], dmy![2], dmy![1]]).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
};
export const showDate = (iso: string | null) => { const s = rules().dateSeparator; return iso && s && /^\d{4}-\d\d-\d\d$/.test(iso) ? iso.split('-').reverse().join(s) : iso ?? ''; };
export const showField = (c: Field) => (c.kind === 'date' ? showDate(c.value) : c.kind === 'amount' ? c.value.replace('.', decimalMark()) : c.value);

export type Form = { title: string; category: string; space: number; sender: string; date: string; fields: Record<number, string> };
export const fill = (d: Details): Form => ({ title: d.title, category: d.category ?? '', space: d.space_id, sender: d.sender ?? '', date: showDate(d.date), fields: Object.fromEntries(d.fields.map((c) => [c.id, showField(c)])) });

/** Compares the form with the document: only what changed, or the errors to show. */
export const compare = (d: Details, f: Form): { change: Change | null; errors: Record<string, string> } => {
  const before = fill(d), m: Change = {}, errors: Record<string, string> = {};
  if (f.title.trim() !== before.title) { if (f.title.trim()) m.title = f.title.trim(); else errors.title = t('Give it a title.'); }
  if (f.category !== before.category) m.category = f.category;
  if (f.space !== before.space) m.space = f.space;
  if (f.sender.trim() !== before.sender) m.sender = f.sender.trim();
  if (f.date.trim() !== before.date) { const v = f.date.trim() ? parseDate(f.date) : null; if (f.date.trim() && !v) errors.date = t('Write the date like 2026-03-18.'); else m.date = v; }
  const fields: { id: number; value: string }[] = [];
  for (const c of d.fields) {
    const typed = (f.fields[c.id] ?? '').trim();
    if (typed === before.fields[c.id]) continue;
    const v = c.kind === 'date' ? parseDate(typed) : c.kind === 'amount' ? parseAmount(typed) : typed;
    if (!v) errors[c.id] = c.kind === 'date' ? t('Write the date like 2026-03-18.') : c.kind === 'amount' ? t('Write an amount, for example 84.20.') : t('Write a value.');
    else fields.push({ id: c.id, value: v });
  }
  if (fields.length) m.fields = fields;
  return { change: Object.keys(m).length ? m : null, errors };
};
