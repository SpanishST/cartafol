import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import type { Details } from '../../../core/src/shared/contract.ts';
import { language } from '../../../core/src/shared/i18n.ts';
import { t } from '../logic/i18n.ts';
import { serverLink } from './link.ts';

export class ApiError extends Error { code: number; constructor(code: number, message: string) { super(message); this.code = code; } }
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const headers = (): Record<string, string> => { const l = serverLink.read(); return { 'Accept-Language': language(), ...(l ? { Authorization: `Bearer ${l.token}` } : {}) }; };
export const address = (path: string) => `${serverLink.read()?.server ?? ''}${path}`;
export const image = (page: number, width?: 160 | 480) => { const uri = address(`/api/pages/${page}/image${width ? `?width=${width}` : ''}`); return { uri, headers: headers(), cacheKey: uri }; };

export const ask = async (method: string, url: string, body?: unknown, timeout = 20_000): Promise<{ code: number; body: any }> => {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
  try {
    const r = await fetch(url, { method: method, signal: stop.signal, headers: { ...headers(), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text();
    let parsed: unknown = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* a proxy page, not an answer from Cartafol */ }
    return { code: r.status, body: parsed };
  } catch { throw new ApiError(0, t('The server is not answering. Check your connection.')); } finally { clearTimeout(timer); }
};
export const call = async <T>(method: string, path: string, body?: unknown, timeout?: number): Promise<T> => {
  const l = serverLink.read(), r = await ask(method, address(path), body, timeout);
  if (r.code < 300) return r.body as T;
  // Removed from the web interface: the copies are erased and the linking screen comes back.
  if (r.code === 401 && l && serverLink.read()?.token === l.token) { forgetAll(); serverLink.set(null); }
  throw new ApiError(r.code, r.body?.error ?? t('The server answered with error {code}.', { code: r.code }));
};

// --- Kept for offline reading
const MAX_KEPT = 100;
const dir = () => { const d = new Directory(Paths.document, 'kept'); if (!d.exists) d.create({ intermediates: true }); return d; };
/** Reads from the server and keeps a copy. Offline, returns the copy. */
export const readOrKept = async <T>(name: string, path: string): Promise<T & { offline?: true }> => {
  const f = new File(dir(), `${name}.json`);
  try {
    const v = await call<T>('GET', path, undefined, f.exists ? 6000 : undefined);
    f.writeSync(JSON.stringify(v));
    return v as T & { offline?: true };
  } catch (e) {
    if (e instanceof ApiError && e.code === 404 && f.exists) f.delete();
    if (!(e instanceof ApiError) || e.code !== 0 || !f.exists) throw e;
    return { ...(JSON.parse(f.textSync()) as T), offline: true };
  }
};
/** Only the copy, right away. */
export const readCopy = <T>(name: string): T | null => { try { return JSON.parse(new File(dir(), `${name}.json`).textSync()) as T; } catch { return null; } };
/** The last space chosen for an upload, suggested the next time. Forgotten with the rest when the phone changes server. */
export const lastSpace = () => readCopy<number>('last-space');
export const rememberSpace = (id: number) => { new File(dir(), 'last-space.json').writeSync(JSON.stringify(id)); };
export const keep = (d: Details) => { new File(dir(), `document-${d.id}.json`).writeSync(JSON.stringify(d)); };
export const forgetDocument = (id: number) => { const f = new File(dir(), `document-${id}.json`); if (f.exists) f.delete(); };
export const tidyKept = () => {
  const l = dir().list().filter((f): f is File => f instanceof File && f.name.startsWith('document-')).sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
  for (const f of l.slice(MAX_KEPT)) f.delete();
};
/** Erases the documents, images and PDFs kept here. Pages not sent yet stay. */
export const forgetAll = () => {
  for (const d of [dir(), new Directory(Paths.cache, 'shared')]) if (d.exists) d.delete();
  void Image.clearMemoryCache(); void Image.clearDiskCache();
};

/** Downloads the PDF to a temporary folder and returns its address, to share it. */
export const downloadPdf = async (d: { id: number; title: string }): Promise<string> => {
  const dest = new Directory(Paths.cache, 'shared');
  if (dest.exists) dest.delete();
  dest.create({ intermediates: true });
  const name = d.title.replace(/[^\p{L}\p{N}' ’-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || t('Document');
  try { return (await File.downloadFileAsync(address(`/api/documents/${d.id}/pdf`), new File(dest, `${name}.pdf`), { headers: headers() })).uri; } catch { throw new ApiError(0, t('The PDF could not be downloaded. Check your connection.')); }
};
