import fs from 'node:fs/promises';
import path from 'node:path';

/** Files stored under the data folder. The database only holds relative paths. */
export const createFileStore = (root: string) => {
  const absolute = (relative: string) => {
    const p = path.resolve(root, relative);
    if (!p.startsWith(path.resolve(root) + path.sep)) throw new Error('Path outside the data folder.');
    return p;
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
  return {
    absolute,
    read: (relative: string) => fs.readFile(absolute(relative)),
    /** Writes next to it, forces the write to disk, then renames: never a half-written file. */
    write: (relative: string, content: Buffer) => { const target = absolute(relative); return inTurn(target, async () => {
      const temporary = `${target}.${crypto.randomUUID()}.tmp`;
      await fs.mkdir(path.dirname(target), { recursive: true });
      const f = await fs.open(temporary, 'w');
      try {
        try { await f.writeFile(content); await f.sync(); } finally { await f.close(); }
        await rename(temporary, target);
      } catch (e) { await fs.rm(temporary, { force: true }).catch(() => {}); throw e; }
    }); },
    /** `onlyIf` is asked at the last moment: the file may have become useful again while waiting. */
    remove: (relative: string, onlyIf: () => boolean = () => true) => { const target = absolute(relative); return inTurn(target, async () => { if (onlyIf()) await fs.rm(target, { force: true }); }); },
  };
};
export type FileStore = ReturnType<typeof createFileStore>;
