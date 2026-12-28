import { uuid } from 'expo';
import * as BackgroundTask from 'expo-background-task';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import * as Network from 'expo-network';
import * as TaskManager from 'expo-task-manager';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { serializeMessage } from '../../../core/src/shared/i18n.ts';
import { msg, t } from '../logic/i18n.ts';
import { createQueue, type Batch } from '../logic/queue.ts';
import { address, ask, headers } from './api.ts';
import { serverLink } from './link.ts';

const TASK = 'cartafol-uploads', MAX_PAGES = 200;
const root = () => { const d = new Directory(Paths.document, 'batches'); if (!d.exists) d.create({ intermediates: true }); return d; };
const dir = (id: string) => new Directory(root(), id);
/** Relative path: on iPhone, the app folder changes address with every update. */
export const pagePath = (file: string) => new File(root(), ...file.split('/')).uri;

export const queue = createQueue({
  async list() {
    return root().list().flatMap((d): Batch[] => { if (!(d instanceof Directory)) return []; try { return [JSON.parse(new File(d, 'batch.json').textSync()) as Batch]; } catch { return []; } });
  },
  async write(l) {
    const d = dir(l.id);
    if (!d.exists) d.create({ intermediates: true });
    // Written next to it, then moved into place: an app killed at the wrong moment does not leave a half-written file.
    const fresh = new File(d, 'batch.tmp');
    fresh.writeSync(JSON.stringify(l));
    fresh.moveSync(new File(d, 'batch.json'), { overwrite: true });
  },
  async erasePages(l) { for (const p of l.pages) { const f = new File(pagePath(p.file)); if (f.exists) f.delete(); } },
  async remove(l) { const d = dir(l.id); if (d.exists) d.delete(); },
}, () => (serverLink.read() ? {
  async page(id, n, file) {
    const f = new File(pagePath(file));
    if (!f.exists) return { code: 400, body: { error: serializeMessage(msg('Page {page} is no longer on this phone.', { page: n })) } };
    const r = await f.upload(address(`/api/uploads/${id}/pages/${n}`), { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, mimeType: 'application/octet-stream', headers: { ...headers(), 'Content-Type': 'application/octet-stream' } });
    let body: unknown = null;
    try { body = JSON.parse(r.body); } catch { /* empty answer */ }
    return { code: r.status, body };
  },
  finish: (id, body) => ask('POST', address(`/api/uploads/${id}/finish`), body, 120_000),
} : null));

const ready = queue.load();
export const useBatches = () => useSyncExternalStore(queue.listen, queue.batches);

/** Copies images into the app folder: the scanner and the gallery only give a temporary version. */
const copyInto = async (id: string, uris: string[], offset: number, names?: string[]) => {
  const d = dir(id), pages: Batch['pages'] = [];
  if (!d.exists) d.create({ intermediates: true });
  for (const [i, uri] of uris.entries()) {
    const source = new File(uri), ext = /\.(jpe?g|png|webp|pdf)$/i.exec(names?.[i] ?? uri)?.[0].toLowerCase() ?? '.jpg', name = `${newId()}${ext}`;
    await source.copy(new File(d, name));
    pages.push({ file: `${id}/${name}`, name: names?.[i] ?? `page ${String(offset + i + 1).padStart(3, '0')}${ext}`, sent: false });
  }
  return pages;
};
const newId = () => uuid.v4();

export const draft = (batches: Batch[]) => batches.find((l) => l.status === 'draft');
/** Adds pages to the draft, or starts one. It is kept on disk: closing the app loses nothing. */
export const addPages = async (uris: string[]) => {
  await ready;
  const b = draft(queue.batches()), id = b?.id ?? newId();
  if ((b?.pages.length ?? 0) + uris.length > MAX_PAGES) throw new Error(t('An upload holds {max} pages at most.', { max: MAX_PAGES }));
  const pages = await copyInto(id, uris, b?.pages.length ?? 0), current = queue.batches().find((l) => l.id === id);
  await queue.keep(current ? { ...current, pages: [...current.pages, ...pages] } : { id, created_at: new Date().toISOString(), pages, splits: null, status: 'draft', error: null, duplicates: [], tracked: true });
};
export const removePage = async (l: Batch, i: number) => {
  if (l.pages.length === 1) { await queue.remove(l.id); return; }
  const f = new File(pagePath(l.pages[i]!.file));
  // The splits follow their pages.
  await queue.keep({ ...l, pages: l.pages.filter((_, j) => j !== i), splits: l.splits && [...new Set(l.splits.map((c) => (c > i + 1 ? c - 1 : c)).filter((c) => c > 1 && c < l.pages.length))] });
  if (f.exists) f.delete();
};
export const send = async (l: Batch) => { await queue.keep({ ...l, status: 'waiting', error: null, pages: l.pages.map((p, i) => ({ ...p, name: `page ${String(i + 1).padStart(3, '0')}${/\.\w+$/.exec(p.name)?.[0] ?? '.jpg'}` })) }); launch(); };
/** Each PDF is sent on its own and right away: there is nothing to prepare. */
export const sendPdf = async (files: { uri: string; name: string }[], space: number | null): Promise<string[]> => {
  await ready;
  const ids: string[] = [];
  for (const f of files) {
    const id = newId();
    await queue.keep({ id, created_at: new Date().toISOString(), pages: await copyInto(id, [f.uri], 0, [f.name]), splits: null, space, status: 'waiting', error: null, duplicates: [], tracked: true });
    ids.push(id);
  }
  launch();
  return ids;
};

// --- When to send
TaskManager.defineTask(TASK, async () => {
  await ready;
  await queue.push();
  if (!queue.pending()) await BackgroundTask.unregisterTaskAsync(TASK).catch(() => {});
  return BackgroundTask.BackgroundTaskResult.Success;
});
/** Tries now, and asks the system to try again later if something is left. */
export const launch = () => {
  void (async () => {
    await ready;
    if (queue.pending()) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 }).catch(() => {});
    await queue.push();
    if (!queue.pending() && await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK).catch(() => {});
  })();
};
/** Call it once the interface is open. */
export const watch = () => {
  launch();
  const a = AppState.addEventListener('change', (e) => { if (e === 'active') launch(); });
  const n = Network.addNetworkStateListener((e) => { if (e.isConnected) launch(); });
  const timer = setInterval(() => { if (queue.pending()) launch(); }, 20_000);
  return () => { a.remove(); n.remove(); clearInterval(timer); };
};
