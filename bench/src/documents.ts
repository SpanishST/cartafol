import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { prepare } from '@cartafol/core/images.ts';
import { config } from './config.ts';

export type Variant = 'scan' | 'telegram';
export type Entry = { id: string; variant: Variant; files: string[] };

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

const filesIn = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => path.join(dir, e.name)).sort(byName);

/** One document = one file, or one folder of pages. A `telegram` subfolder holds the same pages as received through Telegram. */
export const listDocuments = (): Entry[] => {
  const root = path.join(config.data, 'documents');
  if (!fs.existsSync(root)) return [];
  const entries: Entry[] = [];
  const seen = new Set<string>();
  for (const e of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => byName(a.name, b.name))) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(root, e.name);
    const id = e.isDirectory() ? e.name : path.parse(e.name).name;
    if (seen.has(id)) throw new Error(`Two documents are called "${id}". Rename one of them.`);
    seen.add(id);
    if (e.isFile()) { entries.push({ id, variant: 'scan', files: [full] }); continue; }
    const scan = filesIn(full);
    if (scan.length) entries.push({ id, variant: 'scan', files: scan });
    const tg = path.join(full, 'telegram');
    if (fs.existsSync(tg)) { const f = filesIn(tg); if (f.length) entries.push({ id, variant: 'telegram', files: f }); }
  }
  return entries;
};

export const hash = (e: Entry): string => {
  const h = createHash('sha256');
  for (const f of e.files) h.update(fs.readFileSync(f));
  return h.digest('hex').slice(0, 16);
};

export const preparePages = async (e: Entry): Promise<Buffer[]> => {
  const pages: Buffer[] = [];
  for (const f of e.files) {
    try { pages.push(...(await prepare(fs.readFileSync(f)))); } catch (err) { throw new Error(`${path.basename(f)}: ${err instanceof Error ? err.message : err}`); }
  }
  return pages;
};
