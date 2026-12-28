import { IMPOSSIBLE_DATE, UNCLEAR_DATE, UNKNOWN_SENDER, ILLEGIBLE } from '@cartafol/core/harness.ts';
import { CODES, LANGUAGES } from '@cartafol/core/shared/i18n.ts';
import { formatDay, capitalize, formatAmount, describeReason as doubt } from '@cartafol/core/shared/text.ts';
import { CLASSIFICATION_FAILED } from './documents.ts';
import { t } from './i18n.ts';
import type { StoredField, Operations } from './operations.ts';

export type Doc = ReturnType<Operations['document']>;
export const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export const readableValue = (c: Pick<StoredField, 'kind' | 'value' | 'quote'>) =>
  c.kind === 'date' && /^\d{4}-\d\d-\d\d$/.test(c.value) ? formatDay(c.value) : c.kind === 'amount' && Number.isFinite(Number(c.value)) ? formatAmount(c.value, c.quote) : c.value;

/** Amounts written in a quote, in the 84.20 format. */
export const amountsIn = (quote: string): string[] => {
  const found = (quote.match(/\d[\d\s.,]*\d|\d/g) ?? []).map((raw) => {
    const m = /^(.*?)(?:[.,](\d{1,2}))?$/s.exec(raw.replace(/\s/g, ''))!;
    return `${m[1]!.replace(/\D/g, '')}.${(m[2] ?? '').padEnd(2, '0')}`;
  });
  return [...new Set(found)].filter((v) => /^\d{1,9}\.\d\d$/.test(v)).slice(0, 3);
};

/** A year, or the name of a month in one of the known languages: the line is probably about the date. */
const MENTIONS_DATE = (() => {
  const months = CODES.flatMap((l) => (['short', 'long'] as const).flatMap((month) => Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i, 15)).toLocaleDateString(LANGUAGES[l].locale, { month, timeZone: 'UTC' }).replace(/\.$/, ''))));
  return new RegExp(`\\d{4}|(?<!\\p{L})(?:${[...new Set(months)].map((m) => RegExp.escape(m)).join('|')})(?!\\p{L})`, 'iu');
})();

/** `kind` says what to change with the answer: the date, the sender, the field with id `field`, or to classify again. */
export type Question = { kind: 'classification' | 'date' | 'sender' | 'field' | 'free'; question: string; detail: string; field: number | null; choices: { label: string; value: string }[] };

/** The first doubt of a document, turned into a precise question with suggested answers. */
export const nextQuestion = (d: Doc): Question | null => {
  const [reason] = d.reasons;
  if (d.status !== 'to_review' || !reason) return null;
  const q = (kind: Question['kind'], question: string, detail = '', choices: Question['choices'] = [], field: number | null = null): Question => ({ kind, question, detail, field, choices });

  if (reason.startsWith(CLASSIFICATION_FAILED)) return q('classification', t('I could not file this document.'), t('Its content is kept and can be found by searching.'));
  if (reason === UNCLEAR_DATE || reason === IMPOSSIBLE_DATE) {
    const [unreadable] = d.content.flatMap((p) => p.content.split('\n')).filter((l) => ILLEGIBLE.test(l) && MENTIONS_DATE.test(l));
    return q('date', t('What is the date of this document?'), unreadable ? t('It says “{quote}”', { quote: cut(unreadable.trim(), 150) }) : '', d.possible_dates.map((x) => ({ label: formatDay(x), value: x })));
  }
  if (reason === UNKNOWN_SENDER) return q('sender', t('Who sent this document?'));
  const c = d.fields.find((x) => x.problem && reason === `${x.key}: ${x.problem}`);
  if (c) {
    const quoted = c.quote ? t('It says “{quote}”', { quote: cut(c.quote, 150) }) : '';
    const found = c.kind === 'amount' && c.problem === 'amount missing from the quote' ? amountsIn(c.quote ?? '').filter((v) => v !== c.value) : [];
    if (found.length) return q('field', /^(montant|prix|total|amount|price)/i.test(c.key) || / (amount|price|total)$/i.test(c.key) ? t('What is the correct {field}?', { field: c.key }) : t('What is the correct amount for “{field}”?', { field: c.key }), quoted, [...found, c.value].map((v) => ({ label: formatAmount(v, c.quote), value: v })), c.id);
    return q('field', t('{field}: {value}. Is that right?', { field: capitalize(cut(c.key, 60)), value: cut(readableValue(c), 100) }), c.problem === 'quote not found' ? t('I cannot find this passage in the document.') : quoted, [{ label: t('That’s right'), value: c.value }], c.id);
  }
  return q('free', t('Can you check this document?'), d.reasons.map(doubt).join(', '));
};
