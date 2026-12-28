import { formatDay, capitalize } from '@cartafol/core/shared/text.ts';
import { t } from './i18n.ts';
import { cut, nextQuestion, readableValue, type Doc } from './questions.ts';

export { cut, formatDay };
export type Button = { text: string; callback_data: string };
export type Keyboard = Button[][];
export const button = (text: string, callback_data: string): Button => ({ text, callback_data });

/** Messages are sent as HTML: everything that comes from a document must go through here. */
export const h = (x: string) => x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const bold = (x: string) => `<b>${h(x)}</b>`;
export const pageCount = (n: number) => t('{n} page|{n} pages', { n });
export const documentCount = (n: number) => t('{n} document|{n} documents', { n });

/** The space is only named when there are several. */
export const filedIn = (category: string, space: string | null) => (space === null ? t('Filed in {category}', { category }) : t('Filed in {category}, space {space}', { category, space }));

export const card = (d: Doc): string => [
  bold(cut(d.title, 120)),
  h([cut(d.sender ?? '', 80), d.date ? formatDay(d.date) : '', pageCount(d.pages)].filter(Boolean).join(', ')),
  ...d.fields.filter((c) => !c.problem && (c.kind === 'amount' || (c.kind === 'date' && c.value !== d.date))).slice(0, 3).map((c) => h(t('{field}: {value}', { field: capitalize(cut(c.key, 40)), value: readableValue(c) }))),
  filedIn(bold(d.category ?? ''), d.space === null ? null : bold(d.space)),
].join('\n');

export const documentKeyboard = ({ id, space }: Pick<Doc, 'id' | 'space'>, { pdf = true } = {}): Keyboard => [
  [...(pdf ? [button(t('View PDF'), `open:${id}`)] : []), button(t('Correct'), `correct:${id}`)],
  [button(t('Change category'), `category:${id}`), ...(space === null ? [] : [button(t('Change space'), `space:${id}`)])],
];
export const correctKeyboard = (id: number, splittable: boolean): Keyboard => [
  [button(t('Write the correction'), `write:${id}`)],
  ...(splittable ? [[button(t('Pages split wrongly'), `split:${id}`)]] : []),
  [button(t('Delete'), `delete:${id}`), button(t('Back'), `back:${id}`)],
];
/** One button per space, the chosen ones carry a tick. */
export const spaceButtons = (spaces: { id: number; name: string }[], chosen: number[], prefix: string) => spaces.map((e) => button(`${chosen.includes(e.id) ? '✓ ' : ''}${e.name}`, `${prefix}:${e.id}`));
export const inRows = (b: Button[], n: number): Keyboard => Array.from({ length: Math.ceil(b.length / n) }, (_, i) => b.slice(i * n, i * n + n));

/** The first doubt of a document, with one button per answer. */
export const question = (d: Doc): { text: string; keyboard: Keyboard } | null => {
  const q = nextQuestion(d);
  if (!q) return null;
  const other = button(t('Other answer'), `write:${d.id}`);
  const choices = q.choices.map((x) => button(x.label, q.kind === 'date' ? `date:${d.id}:${x.value}` : q.choices.length > 1 ? `field:${d.id}:${q.field}:${x.value}` : `field:${d.id}:${q.field}`));
  const keyboard: Keyboard = {
    classification: [[button(t('Try again'), `reclassify:${d.id}`), button(t('Leave as is'), `confirm:${d.id}`)], [other]],
    date: [...inRows(choices, 2), [other, button(t('No date'), `date:${d.id}:`)]],
    sender: [[button(t('Write the name'), `write:${d.id}`), button(t('I don’t know'), `sender:${d.id}`)]],
    field: choices.length > 1 ? [...inRows(choices, 2), [other]] : [[...choices, other]],
    free: [[button(t('It’s fine'), `confirm:${d.id}`), other]],
  }[q.kind];
  const subject = [d.title, d.sender].filter(Boolean).map((x) => cut(x!, 100)).join(', ');
  return { text: `${bold(q.question)}\n${h(subject)}${q.detail ? `\n${h(q.detail)}` : ''}`, keyboard: [...keyboard, [button(t('View PDF'), `open:${d.id}`)]] };
};
