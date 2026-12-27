import { uuid } from 'expo';
import * as BackgroundTask from 'expo-background-task';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import * as Network from 'expo-network';
import * as TaskManager from 'expo-task-manager';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ecrireMessage } from '../../../core/src/shared/i18n.ts';
import { msg, t } from '../logic/i18n.ts';
import { creerFile, type Lot } from '../logic/queue.ts';
import { adresse, demander, entetes } from './api.ts';
import { liaison } from './link.ts';

const TACHE = 'cartafol-envois', PAGES_MAX = 200;
const racine = () => { const d = new Directory(Paths.document, 'lots'); if (!d.exists) d.create({ intermediates: true }); return d; };
const dossier = (id: string) => new Directory(racine(), id);
/** Chemin relatif : le dossier de l'app change d'adresse à chaque mise à jour sur iPhone. */
export const cheminPage = (fichier: string) => new File(racine(), ...fichier.split('/')).uri;

export const file = creerFile({
  async lister() {
    return racine().list().flatMap((d): Lot[] => { if (!(d instanceof Directory)) return []; try { return [JSON.parse(new File(d, 'lot.json').textSync()) as Lot]; } catch { return []; } });
  },
  async ecrire(l) {
    const d = dossier(l.id);
    if (!d.exists) d.create({ intermediates: true });
    // Écrit à côté puis remplace : une app tuée au mauvais moment ne laisse pas un fichier à moitié écrit.
    const neuf = new File(d, 'lot.neuf');
    neuf.writeSync(JSON.stringify(l));
    neuf.moveSync(new File(d, 'lot.json'), { overwrite: true });
  },
  async effacerPages(l) { for (const p of l.pages) { const f = new File(cheminPage(p.fichier)); if (f.exists) f.delete(); } },
  async supprimer(l) { const d = dossier(l.id); if (d.exists) d.delete(); },
}, () => (liaison.lire() ? {
  async page(id, n, fichier) {
    const f = new File(cheminPage(fichier));
    if (!f.exists) return { code: 400, corps: { erreur: ecrireMessage(msg('La page {page} n’est plus sur ce téléphone.', { page: n })) } };
    const r = await f.upload(adresse(`/api/envois/${id}/pages/${n}`), { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, mimeType: 'application/octet-stream', headers: { ...entetes(), 'Content-Type': 'application/octet-stream' } });
    let corps: unknown = null;
    try { corps = JSON.parse(r.body); } catch { /* réponse vide */ }
    return { code: r.status, corps };
  },
  terminer: (id, corps) => demander('POST', adresse(`/api/envois/${id}/terminer`), corps, 120_000),
} : null));

const pret = file.charger();
export const useLots = () => useSyncExternalStore(file.ecouter, file.lots);

/** Copie des images dans le dossier de l'app : le scanner et la galerie n'en donnent qu'une version temporaire. */
const recopier = async (id: string, uris: string[], depuis: number, noms?: string[]) => {
  const d = dossier(id), pages: Lot['pages'] = [];
  if (!d.exists) d.create({ intermediates: true });
  for (const [i, uri] of uris.entries()) {
    const source = new File(uri), ext = /\.(jpe?g|png|webp|pdf)$/i.exec(noms?.[i] ?? uri)?.[0].toLowerCase() ?? '.jpg', nom = `${identifiant()}${ext}`;
    await source.copy(new File(d, nom));
    pages.push({ fichier: `${id}/${nom}`, nom: noms?.[i] ?? `page ${String(depuis + i + 1).padStart(3, '0')}${ext}`, envoyee: false });
  }
  return pages;
};
const identifiant = () => uuid.v4();

export const brouillon = (lots: Lot[]) => lots.find((l) => l.etat === 'brouillon');
/** Ajoute des pages au brouillon, ou en ouvre un. Il est gardé sur le disque : fermer l'app ne perd rien. */
export const ajouterPages = async (uris: string[]) => {
  await pret;
  const b = brouillon(file.lots()), id = b?.id ?? identifiant();
  if ((b?.pages.length ?? 0) + uris.length > PAGES_MAX) throw new Error(t('Un envoi contient {max} pages au plus.', { max: PAGES_MAX }));
  const pages = await recopier(id, uris, b?.pages.length ?? 0), actuel = file.lots().find((l) => l.id === id);
  await file.garder(actuel ? { ...actuel, pages: [...actuel.pages, ...pages] } : { id, cree_le: new Date().toISOString(), pages, coupes: null, etat: 'brouillon', erreur: null, doublons: [], suivi: true });
};
export const retirerPage = async (l: Lot, i: number) => {
  if (l.pages.length === 1) { await file.supprimer(l.id); return; }
  const f = new File(cheminPage(l.pages[i]!.fichier));
  // Les coupes suivent leurs pages.
  await file.garder({ ...l, pages: l.pages.filter((_, j) => j !== i), coupes: l.coupes && [...new Set(l.coupes.map((c) => (c > i + 1 ? c - 1 : c)).filter((c) => c > 1 && c < l.pages.length))] });
  if (f.exists) f.delete();
};
export const envoyer = async (l: Lot) => { await file.garder({ ...l, etat: 'attente', erreur: null, pages: l.pages.map((p, i) => ({ ...p, nom: `page ${String(i + 1).padStart(3, '0')}${/\.\w+$/.exec(p.nom)?.[0] ?? '.jpg'}` })) }); lancer(); };
/** Chaque PDF part seul et tout de suite : il n'y a rien à préparer. */
export const envoyerPdf = async (fichiers: { uri: string; nom: string }[], espace: number | null): Promise<string[]> => {
  await pret;
  const ids: string[] = [];
  for (const f of fichiers) {
    const id = identifiant();
    await file.garder({ id, cree_le: new Date().toISOString(), pages: await recopier(id, [f.uri], 0, [f.nom]), coupes: null, espace, etat: 'attente', erreur: null, doublons: [], suivi: true });
    ids.push(id);
  }
  lancer();
  return ids;
};

// --- Quand envoyer
TaskManager.defineTask(TACHE, async () => {
  await pret;
  await file.pousser();
  if (!file.enAttente()) await BackgroundTask.unregisterTaskAsync(TACHE).catch(() => {});
  return BackgroundTask.BackgroundTaskResult.Success;
});
/** Essaie maintenant, et demande au système de réessayer plus tard s'il reste quelque chose. */
export const lancer = () => {
  void (async () => {
    await pret;
    if (file.enAttente()) await BackgroundTask.registerTaskAsync(TACHE, { minimumInterval: 15 }).catch(() => {});
    await file.pousser();
    if (!file.enAttente() && await TaskManager.isTaskRegisteredAsync(TACHE)) await BackgroundTask.unregisterTaskAsync(TACHE).catch(() => {});
  })();
};
/** À appeler une fois l'interface ouverte. */
export const surveiller = () => {
  lancer();
  const a = AppState.addEventListener('change', (e) => { if (e === 'active') lancer(); });
  const n = Network.addNetworkStateListener((e) => { if (e.isConnected) lancer(); });
  const minuteur = setInterval(() => { if (file.enAttente()) lancer(); }, 20_000);
  return () => { a.remove(); n.remove(); clearInterval(minuteur); };
};
