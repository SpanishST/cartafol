import fs from 'node:fs/promises';
import path from 'node:path';
import { msg } from '@cartafol/core/messages.ts';
import { TranslatableError, errorMessage } from '@cartafol/core/shared/i18n.ts';
import sharp from 'sharp';

/** Widths of the reduced images of a page. */
export const WIDTHS = [160, 480] as const;
/** A reduced image is kept next to the page. */
const reduced = (image: string, width: number) => image.replace(/\.jpg$/, `-${width}px.jpg`);

/** The disk or the network share does not answer: it can come back by itself, nothing must be given up. */
export class FilesUnavailable extends TranslatableError {}

/** Files stored under the documents folder. The database only holds relative paths. */
export const createFileStore = (root: string) => {
  const absolute = (relative: string) => {
    const p = path.resolve(root, relative);
    if (!p.startsWith(path.resolve(root) + path.sep)) throw new Error('Path outside the documents folder.');
    return p;
  };
  /** A missing file is a missing file. Any other failure, or a missing folder, comes from the disk. */
  const reach = async <T>(run: () => Promise<T>): Promise<T> => {
    try { return await run(); } catch (e) {
      const { code, syscall } = e as NodeJS.ErrnoException;
      if (syscall && code && (code !== 'ENOENT' || !(await fs.stat(root).catch(() => null)))) throw new FilesUnavailable(msg('The documents folder cannot be reached ({code}).', { code }));
      throw e;
    }
  };
  /** One operation at a time per file: two uploads of the same paper can arrive together. */
  const running = new Map<string, Promise<unknown>>();
  const inTurn = <T>(target: string, run: () => Promise<T>): Promise<T> => {
    const p = (running.get(target) ?? Promise.resolve()).then(run, run), done = () => { if (running.get(target) === p) running.delete(target); };
    running.set(target, p);
    p.then(done, done);
    return p;
  };
  /** For a moment, Windows refuses to replace a file that another program is reading, the antivirus for example. */
  const rename = async (from: string, to: string) => {
    for (let attempt = 1; ; attempt++) {
      try { return await fs.rename(from, to); }
      catch (e) { if (attempt === 6 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e; await new Promise((resolve) => setTimeout(resolve, 20 * attempt)); }
    }
  };
  /** Writes next to it, forces the write to disk, then renames: never a half-written file. */
  const replace = async (target: string, content: Buffer) => {
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    await fs.stat(root); // never created again here: an unplugged disk would be replaced by an empty folder
    await fs.mkdir(path.dirname(target), { recursive: true });
    const f = await fs.open(temporary, 'w');
    try {
      try { await f.writeFile(content); await f.sync(); } finally { await f.close(); }
      await rename(temporary, target);
    } catch (e) { await fs.rm(temporary, { force: true }).catch(() => {}); throw e; }
  };
  const removeReduced = async (target: string) => { if (target.endsWith('.jpg')) for (const w of WIDTHS) await fs.rm(reduced(target, w), { force: true }); };
  return {
    absolute,
    /** To call on start. `known`: a few files that must be there, unless the disk is missing or the folder is the wrong one. */
    async check(known: string[]) {
      try {
        await fs.mkdir(root, { recursive: true });
        const probe = path.join(root, `.${crypto.randomUUID()}.tmp`);
        await fs.writeFile(probe, ''); await fs.rm(probe);
      } catch (e) { throw new TranslatableError(msg('The documents folder {folder} cannot be used: {reason}', { folder: root, reason: errorMessage(e) })); }
      const found = await Promise.all(known.map((f) => fs.stat(absolute(f)).then(() => true, () => false)));
      if (known.length && !found.includes(true)) throw new TranslatableError(msg('The documents are not in {folder}. Is the disk or the network share connected? If you have just changed CARTAFOL_FILES, first move the folders “originals”, “pages” and “inbox” there.', { folder: root }));
    },
    read: (relative: string) => reach(() => fs.readFile(absolute(relative))),
    write: (relative: string, content: Buffer) => { const target = absolute(relative); return reach(() => inTurn(target, async () => { await replace(target, content); await removeReduced(target); })); },
    /** The image of a page, reduced on the first request, then read from the disk. It waits its turn behind the page: a page being erased leaves nothing behind. */
    thumbnail: async (relative: string, width: (typeof WIDTHS)[number]): Promise<Buffer> => {
      const target = absolute(relative), kept = reduced(target, width), read = () => fs.readFile(kept).catch(() => null);
      return await read() ?? reach(() => inTurn(target, async () => {
        const already = await read();
        if (already) return already;
        const image = await sharp(await fs.readFile(target)).resize({ width, withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
        await replace(kept, image);
        return image;
      }));
    },
    /** `onlyIf` is asked at the last moment: the file may have become useful again while waiting. */
    remove: (relative: string, onlyIf: () => boolean = () => true) => { const target = absolute(relative); return reach(() => inTurn(target, async () => { if (onlyIf()) { await fs.rm(target, { force: true }); await removeReduced(target); } })); },
  };
};
export type FileStore = ReturnType<typeof createFileStore>;
