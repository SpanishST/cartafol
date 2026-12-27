export type * from '../../core/src/shared/contract.ts';
import type { Envoi } from '../../core/src/shared/contract.ts';
import { langue, t } from './i18n.tsx';

export class Erreur extends Error { code: number; constructor(code: number, message: string) { super(message); this.code = code; } }
/** Appelée quand la session a expiré, pour revenir à l'écran de connexion. */
export const surExpiration = { faire: () => {} };

export const appeler = async <T>(method: string, url: string, corps?: unknown): Promise<T> => {
  const r = await fetch(url, { method, headers: { 'Accept-Language': langue, ...(corps === undefined || corps instanceof FormData ? {} : { 'Content-Type': 'application/json' }) }, ...(corps === undefined ? {} : { body: corps instanceof FormData ? corps : JSON.stringify(corps) }) })
    .catch(() => { throw new Erreur(0, t('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.')); });
  if (r.status === 204) return undefined as T;
  const lu = await r.json().catch(() => null) as (T & { erreur?: string }) | null;
  if (r.ok && lu !== null) return lu;
  if (r.status === 401 && !url.startsWith('/api/session') && !url.startsWith('/api/compte')) surExpiration.faire();
  throw new Erreur(r.status, lu?.erreur ?? (r.status === 413 ? t('Fichier trop lourd.') : t('Le serveur a répondu par une erreur {code}.', { code: r.status })));
};
export const lire = <T>(url: string) => () => appeler<T>('GET', url);

const IMAGE = /\.(jpe?g|png|webp|heic|heif)$/i;
/** Les images partent ensemble, l'IA sépare les documents. Chaque PDF part seul : s'il est illisible, les autres passent. */
export const envoyer = async (fichiers: File[], espace: number | null): Promise<{ recus: number; doublons: string[]; erreurs: string[] }> => {
  const tries = [...fichiers].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
  const estImage = (f: File) => f.type.startsWith('image/') || IMAGE.test(f.name);
  const images = tries.filter(estImage), lots = [...(images.length ? [images] : []), ...tries.filter((f) => !estImage(f)).map((f) => [f])];
  const bilan = { recus: 0, doublons: [] as string[], erreurs: [] as string[] };
  for (const lot of lots) {
    const corps = new FormData();
    corps.append('id', idUnique());
    if (espace !== null) corps.append('espace', String(espace));
    for (const f of lot) corps.append('fichiers', f);
    try {
      const e = await appeler<Envoi>('POST', '/api/envois', corps);
      bilan.doublons.push(...(e.doublons ?? []).map((d) => d.nom));
      bilan.recus += lot.length - (e.doublons?.length ?? 0);
    } catch (e) { bilan.erreurs.push(e instanceof Error ? e.message : String(e)); }
  }
  return bilan;
};
/** crypto.randomUUID n'existe pas en HTTP simple, fréquent à la maison. */
const idUnique = () => {
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6]! & 0x0f) | 0x40; o[8] = (o[8]! & 0x3f) | 0x80;
  return [...o].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
};
