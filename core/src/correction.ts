import { z } from 'zod';
import { isValidDate, isValidAmount, type Category } from './harness.ts';
import type { Engine } from './engine.ts';

export type Correctable = { title: string; description: string; type: string; category: string | null; sender: string | null; date: string | null; fields: { id: number; key: string; kind: string; value: string }[] };
export type Correction = { title?: string; description?: string; type?: string; category?: string; sender?: string; date?: string; fields?: { id: number; value: string }[] };

const TEXT_FIELDS = ['title', 'description', 'type', 'sender', 'date'] as const;

/** Turns a sentence into a single change, or null. The model suggests, the code checks. */
export const understandCorrection = async (m: Engine, d: Correctable, sentence: string, categories: Category[]): Promise<Correction | null> => {
  const targets = [...TEXT_FIELDS, 'category', ...d.fields.map((c) => `field_${c.id}`), 'none'] as [string, ...string[]];
  const { value: r } = await m.ask({
    name: 'correction',
    schema: z.strictObject({ target: z.enum(targets), value: z.string() }),
    prompt: `The user wants to correct one piece of information about a document that is already filed. Turn their sentence into a single change.
- target: the information to change, or "none" if the sentence does not clearly ask for a correction.
- value: the complete new value. Write a date as YYYY-MM-DD and an amount as 84.20, without currency. For the category, use exactly a name from the list.
Do not invent any value that the sentence does not give. A date without a year keeps the year of the old value, otherwise the most recent one already past. Today is ${new Date().toISOString().slice(0, 10)}.`,
    text: JSON.stringify({ document: { ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, d[k]])), category: d.category, ...Object.fromEntries(d.fields.map((c) => [`field_${c.id}`, { key: c.key, kind: c.kind, value: c.value }])) }, categories: categories.map((x) => x.name), sentence }),
  });
  const value = r.value.trim();
  if (r.target === 'none' || !value) return null;
  if (r.target === 'category') { const name = categories.find((x) => x.name.toLowerCase() === value.toLowerCase())?.name; return name ? { category: name } : null; }
  if (r.target === 'date') return isValidDate(value) ? { date: value } : null;
  const field = d.fields.find((c) => r.target === `field_${c.id}`);
  if (!field) return { [r.target]: value };
  if ((field.kind === 'date' && !isValidDate(value)) || (field.kind === 'amount' && !isValidAmount(value))) return null;
  return { fields: [{ id: field.id, value }] };
};
