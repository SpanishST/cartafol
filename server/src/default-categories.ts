import type { Database } from './database.ts';
import { CODES } from '@cartafol/core/shared/i18n.ts';
import { LOCALES } from '@cartafol/core/shared/translations.ts';
import type { Language } from './i18n.ts';

/** Recorded corrections mention the category by name: they follow, so that they can still be undone. */
export const renameCategory = (b: Database, id: number, name: string, description: string) => {
  const before = b.one<{ name: string }>('SELECT name FROM category WHERE id = ?', id)!.name;
  b.run('UPDATE category SET name = ?, description = ? WHERE id = ?', name, description, id);
  if (before !== name) for (const k of ['before', 'after']) b.run(`UPDATE correction SET ${k} = ? WHERE field = 'category' AND field_id IS NULL AND ${k} = ?`, name, before);
};

/** Moves to another language the starting categories and space that nobody has changed. The documents stay where they are. */
export const translateStart = (b: Database, to: Language) => b.transaction(() => {
  const { categories, space } = LOCALES[to].start, others = CODES.filter((l) => l !== to).map((l) => LOCALES[l].start);
  for (const other of others) other.categories.forEach(([name, description], i) => {
    const d = b.one<{ id: number }>('SELECT id FROM category WHERE name = ? AND description = ?', name, description), [fresh, text] = categories[i]!;
    if (d && !b.one('SELECT 1 FROM category WHERE name = ? AND id <> ?', fresh, d.id)) renameCategory(b, d.id, fresh, text);
  });
  if (!b.one('SELECT 1 FROM space WHERE name = ?', space)) b.run('UPDATE space SET name = ? WHERE built_in = 1 AND name IN (SELECT value FROM json_each(?))', space, JSON.stringify(others.map((d) => d.space)));
});
