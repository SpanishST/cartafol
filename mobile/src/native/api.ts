import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import type { Fiche } from '../../../core/src/shared/contract.ts';
import { langue } from '../../../core/src/shared/i18n.ts';
import { t } from '../logic/i18n.ts';
import { liaison } from './link.ts';

export class Erreur extends Error { code: number; constructor(code: number, message: string) { super(message); this.code = code; } }
export const messageDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const entetes = (): Record<string, string> => { const l = liaison.lire(); return { 'Accept-Language': langue(), ...(l ? { Authorization: `Bearer ${l.jeton}` } : {}) }; };
export const adresse = (chemin: string) => `${liaison.lire()?.serveur ?? ''}${chemin}`;
export const image = (page: number, largeur?: 160 | 480) => { const uri = adresse(`/api/pages/${page}/image${largeur ? `?largeur=${largeur}` : ''}`); return { uri, headers: entetes(), cacheKey: uri }; };

export const demander = async (methode: string, url: string, corps?: unknown, delai = 20_000): Promise<{ code: number; corps: any }> => {
  const arret = new AbortController(), minuteur = setTimeout(() => arret.abort(), delai);
  try {
    const r = await fetch(url, { method: methode, signal: arret.signal, headers: { ...entetes(), ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) });
    const texte = await r.text();
    let lu: unknown = null;
    try { lu = texte ? JSON.parse(texte) : null; } catch { /* page d'un proxy, pas une réponse de Cartafol */ }
    return { code: r.status, corps: lu };
  } catch { throw new Erreur(0, t('Le serveur ne répond pas. Vérifiez votre connexion.')); } finally { clearTimeout(minuteur); }
};
export const appeler = async <T>(methode: string, chemin: string, corps?: unknown, delai?: number): Promise<T> => {
  const l = liaison.lire(), r = await demander(methode, adresse(chemin), corps, delai);
  if (r.code < 300) return r.corps as T;
  // Retiré depuis l'interface web : les copies sont effacées et l'écran de liaison revient.
  if (r.code === 401 && l && liaison.lire()?.jeton === l.jeton) { toutOublier(); liaison.poser(null); }
  throw new Erreur(r.code, r.corps?.erreur ?? t('Le serveur a répondu par une erreur {code}.', { code: r.code }));
};

// --- Gardé pour la lecture hors ligne
const GARDEES = 100;
const dossier = () => { const d = new Directory(Paths.document, 'gardes'); if (!d.exists) d.create({ intermediates: true }); return d; };
/** Lit sur le serveur et garde une copie. Hors ligne, rend la copie. */
export const lireOuGarde = async <T>(nom: string, chemin: string): Promise<T & { horsLigne?: true }> => {
  const f = new File(dossier(), `${nom}.json`);
  try {
    const v = await appeler<T>('GET', chemin, undefined, f.exists ? 6000 : undefined);
    f.writeSync(JSON.stringify(v));
    return v as T & { horsLigne?: true };
  } catch (e) {
    if (e instanceof Erreur && e.code === 404 && f.exists) f.delete();
    if (!(e instanceof Erreur) || e.code !== 0 || !f.exists) throw e;
    return { ...(JSON.parse(f.textSync()) as T), horsLigne: true };
  }
};
/** La copie seule, tout de suite. */
export const lireCopie = <T>(nom: string): T | null => { try { return JSON.parse(new File(dossier(), `${nom}.json`).textSync()) as T; } catch { return null; } };
/** Le dernier espace choisi pour un envoi, proposé la fois suivante. Oublié avec le reste quand le téléphone change de serveur. */
export const dernierEspace = () => lireCopie<number>('dernier-espace');
export const retenirEspace = (id: number) => { new File(dossier(), 'dernier-espace.json').writeSync(JSON.stringify(id)); };
export const garder = (d: Fiche) => { new File(dossier(), `document-${d.id}.json`).writeSync(JSON.stringify(d)); };
export const oublierDocument = (id: number) => { const f = new File(dossier(), `document-${id}.json`); if (f.exists) f.delete(); };
export const rangerGardes = () => {
  const l = dossier().list().filter((f): f is File => f instanceof File && f.name.startsWith('document-')).sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
  for (const f of l.slice(GARDEES)) f.delete();
};
/** Efface les documents, images et PDF gardés ici. Les pages pas encore envoyées restent. */
export const toutOublier = () => {
  for (const d of [dossier(), new Directory(Paths.cache, 'partage')]) if (d.exists) d.delete();
  void Image.clearMemoryCache(); void Image.clearDiskCache();
};

/** Télécharge le PDF dans un dossier temporaire et rend son adresse, pour le partager. */
export const telechargerPdf = async (d: { id: number; titre: string }): Promise<string> => {
  const dest = new Directory(Paths.cache, 'partage');
  if (dest.exists) dest.delete();
  dest.create({ intermediates: true });
  const nom = d.titre.replace(/[^\p{L}\p{N}' ’-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || t('Document');
  try { return (await File.downloadFileAsync(adresse(`/api/documents/${d.id}/pdf`), new File(dest, `${nom}.pdf`), { headers: entetes() })).uri; } catch { throw new Erreur(0, t('Le PDF n’a pas pu être téléchargé. Vérifiez votre connexion.')); }
};
