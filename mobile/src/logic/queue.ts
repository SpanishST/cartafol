import { serializeMessage, TranslatableError, parseMessage, errorMessage } from '../../../core/src/shared/i18n.ts';
import { msg } from './i18n.ts';

/**
 * Upload queue: each page is sent on its own and is only erased from the phone once the server has accepted the upload.
 * Pure TypeScript, no Android or iOS: the disk and the network are provided by the caller.
 */
export type Page = { file: string; name: string; sent: boolean };
export type Batch = {
  id: string; created_at: string; pages: Page[];
  /** null: the server splits the documents. Otherwise, positions of the pages that start a new one. */
  splits: number[] | null;
  /** The chosen space. Absent: the server's default one. */
  space?: number | null;
  /** draft: not sent by the user yet. refused: the server does not want it, trying again is pointless. */
  status: 'draft' | 'waiting' | 'received' | 'refused';
  /** Written by serializeMessage, shown with toText: the language can change in the meantime. */
  error: string | null;
  /** Files the server already had. */
  duplicates: string[];
  /** False if everything was already saved: there is then no upload to follow. */
  tracked: boolean;
};
export type Reply = { code: number; body: any };
export type Disk = { list(): Promise<Batch[]>; write(l: Batch): Promise<void>; erasePages(l: Batch): Promise<void>; remove(l: Batch): Promise<void> };
/** Rejects if the server cannot be reached. */
export type Network = { page(id: string, n: number, file: string): Promise<Reply>; finish(id: string, body: { names: string[]; splits: number[] | null; space?: number }): Promise<Reply> };

const KEEP_MS = 86_400_000, ROUNDS = 4;
const UNREACHABLE = msg('Server unreachable. Sending will resume by itself.');
class Waiting extends TranslatableError {}
class Rejected extends TranslatableError {}

export const createQueue = (disk: Disk, network: () => Network | null, clock = () => Date.now()) => {
  let batches: Batch[] = [], running: Promise<void> | null = null, again = false;
  const listeners = new Set<() => void>();
  const notify = () => { batches = [...batches]; for (const f of listeners) f(); };
  const keep = async (l: Batch) => { batches = batches.some((x) => x.id === l.id) ? batches.map((x) => (x.id === l.id ? l : x)) : [...batches, l]; await disk.write(l); notify(); return l; };
  const find = (id: string) => batches.find((l) => l.id === id);

  const check = ({ code, body }: Reply) => {
    if (code < 300) return;
    const text = typeof body?.error === 'string' ? parseMessage(body.error) : msg('The server answered with error {code}.', { code });
    if ([400, 413, 415, 422].includes(code)) throw new Rejected(code === 413 ? msg('A page is too large for the server.') : text);
    throw new Waiting(code === 401 ? msg('This phone is no longer linked to the server.') : code >= 500 ? UNREACHABLE : text);
  };
  const send = async (id: string, r: Network) => {
    for (let round = 0; round < ROUNDS; round++) {
      for (let i = 0; ; i++) {
        const l = find(id);
        if (!l) return; // deleted during the upload
        const p = l.pages[i];
        if (!p) break;
        if (p.sent) continue;
        check(await r.page(id, i + 1, p.file));
        const after = find(id);
        if (!after) return;
        await keep({ ...after, error: null, pages: after.pages.map((x, j) => (j === i ? { ...x, sent: true } : x)) });
      }
      const l = find(id)!, rep = await r.finish(id, { names: l.pages.map((p) => p.name), splits: l.splits, ...(l.space ? { space: l.space } : {}) });
      if (rep.code === 409 && Array.isArray(rep.body?.missing)) {
        // The server has lost pages, after a restore for example: send them again from here.
        const missing = new Set<number>(rep.body.missing);
        await keep({ ...l, pages: l.pages.map((p, i) => (missing.has(i + 1) ? { ...p, sent: false } : p)) });
        continue;
      }
      check(rep);
      const end = await keep({ ...l, status: 'received', error: null, tracked: rep.body.id !== null, duplicates: (rep.body.duplicates ?? []).map((d: { name: string }) => d.name) });
      await disk.erasePages(end);
      return;
    }
    throw new Waiting(msg('The server is not keeping the pages it receives. Check its disk space.'));
  };
  const run = async () => {
    do {
      again = false;
      for (const { id } of batches.filter((l) => l.status === 'waiting')) {
        const r = network();
        if (!r) return;
        try { await send(id, r); } catch (e) {
          const l = find(id);
          if (l) await keep({ ...l, status: e instanceof Rejected ? 'refused' : 'waiting', error: serializeMessage(e instanceof TranslatableError ? errorMessage(e) : UNREACHABLE) });
          // Server unreachable: no point in trying the others now.
          if (!(e instanceof Rejected)) return;
        }
      }
    } while (again);
  };

  return {
    batches: () => batches,
    listen(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    async load() {
      batches = (await disk.list()).sort((a, b) => a.created_at.localeCompare(b.created_at));
      for (const l of batches.filter((x) => x.status === 'received' && clock() - Date.parse(x.created_at) > KEEP_MS)) { batches = batches.filter((x) => x !== l); await disk.remove(l); }
      notify();
    },
    keep,
    async remove(id: string) { const l = find(id); if (!l) return; batches = batches.filter((x) => x.id !== id); notify(); await disk.remove(l); },
    /** Sends everything that is waiting. One run at a time: a call during a run adds another one. */
    push(): Promise<void> { if (running) { again = true; return running; } return (running = run().finally(() => { running = null; })); },
    pending: () => batches.filter((l) => l.status === 'waiting').length,
  };
};
export type Queue = ReturnType<typeof createQueue>;
