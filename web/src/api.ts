export type * from '../../core/src/shared/contract.ts';
import type { Upload } from '../../core/src/shared/contract.ts';
import { language, t } from './i18n.tsx';

export class ApiError extends Error { code: number; constructor(code: number, message: string) { super(message); this.code = code; } }
/** Called when the session has expired, to go back to the sign-in screen. */
export const onExpired = { run: () => {} };

export const call = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
  const r = await fetch(url, { method, headers: { 'Accept-Language': language, ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) })
    .catch(() => { throw new ApiError(0, t('The server is not answering. Check your connection, then try again.')); });
  if (r.status === 204) return undefined as T;
  const parsed = await r.json().catch(() => null) as (T & { error?: string }) | null;
  if (r.ok && parsed !== null) return parsed;
  if (r.status === 401 && !url.startsWith('/api/session') && !url.startsWith('/api/account')) onExpired.run();
  throw new ApiError(r.status, parsed?.error ?? (r.status === 413 ? t('File too large.') : t('The server answered with error {code}.', { code: r.status })));
};
export const read = <T>(url: string) => () => call<T>('GET', url);

const IMAGE = /\.(jpe?g|png|webp|heic|heif)$/i;
/** Images are sent together, the AI splits the documents. Each PDF is sent on its own: if one cannot be read, the others go through. */
export const send = async (files: File[], space: number | null): Promise<{ received: number; duplicates: string[]; errors: string[] }> => {
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, language, { numeric: true }));
  const isImage = (f: File) => f.type.startsWith('image/') || IMAGE.test(f.name);
  const images = sorted.filter(isImage), batches = [...(images.length ? [images] : []), ...sorted.filter((f) => !isImage(f)).map((f) => [f])];
  const tally = { received: 0, duplicates: [] as string[], errors: [] as string[] };
  for (const batch of batches) {
    const body = new FormData();
    body.append('id', uniqueId());
    if (space !== null) body.append('space', String(space));
    for (const f of batch) body.append('files', f);
    try {
      const e = await call<Upload>('POST', '/api/uploads', body);
      tally.duplicates.push(...(e.duplicates ?? []).map((d) => d.name));
      tally.received += batch.length - (e.duplicates?.length ?? 0);
    } catch (e) { tally.errors.push(e instanceof Error ? e.message : String(e)); }
  }
  return tally;
};
/** crypto.randomUUID does not exist over plain HTTP, which is common at home. */
const uniqueId = () => {
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6]! & 0x0f) | 0x40; o[8] = (o[8]! & 0x3f) | 0x80;
  return [...o].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
};
