import { ecrireMessage, ErreurTraduisible, lireMessage, messageDErreur } from '../../../core/src/shared/i18n.ts';
import { msg } from './i18n.ts';

/**
 * File d'envoi : chaque page part seule et n'est effacée du téléphone qu'une fois l'envoi accepté par le serveur.
 * TypeScript pur, sans Android ni iOS : le disque et le réseau sont fournis par l'appelant.
 */
export type Page = { fichier: string; nom: string; envoyee: boolean };
export type Lot = {
  id: string; cree_le: string; pages: Page[];
  /** null : le serveur sépare les documents. Sinon, positions des pages qui en commencent un nouveau. */
  coupes: number[] | null;
  /** L'espace choisi. Absent : celui par défaut du serveur. */
  espace?: number | null;
  /** brouillon : pas encore envoyé par l'utilisateur. refuse : le serveur n'en veut pas, réessayer ne sert à rien. */
  etat: 'brouillon' | 'attente' | 'recu' | 'refuse';
  /** Écrit par ecrireMessage, à montrer avec enClair : la langue peut changer entre-temps. */
  erreur: string | null;
  /** Fichiers que le serveur avait déjà. */
  doublons: string[];
  /** Faux si tout était déjà enregistré : il n'y a alors aucun envoi à suivre. */
  suivi: boolean;
};
export type Reponse = { code: number; corps: any };
export type Disque = { lister(): Promise<Lot[]>; ecrire(l: Lot): Promise<void>; effacerPages(l: Lot): Promise<void>; supprimer(l: Lot): Promise<void> };
/** Rejette si le serveur est injoignable. */
export type Reseau = { page(id: string, n: number, fichier: string): Promise<Reponse>; terminer(id: string, corps: { noms: string[]; coupes: number[] | null; espace?: number }): Promise<Reponse> };

const GARDE_MS = 86_400_000, TOURS = 4;
const INJOIGNABLE = msg('Serveur injoignable. L’envoi reprendra tout seul.');
class Attendre extends ErreurTraduisible {}
class Refuser extends ErreurTraduisible {}

export const creerFile = (disque: Disque, reseau: () => Reseau | null, horloge = () => Date.now()) => {
  let lots: Lot[] = [], enCours: Promise<void> | null = null, encore = false;
  const ecouteurs = new Set<() => void>();
  const dire = () => { lots = [...lots]; for (const f of ecouteurs) f(); };
  const garder = async (l: Lot) => { lots = lots.some((x) => x.id === l.id) ? lots.map((x) => (x.id === l.id ? l : x)) : [...lots, l]; await disque.ecrire(l); dire(); return l; };
  const trouver = (id: string) => lots.find((l) => l.id === id);

  const verifier = ({ code, corps }: Reponse) => {
    if (code < 300) return;
    const texte = typeof corps?.erreur === 'string' ? lireMessage(corps.erreur) : msg('Le serveur a répondu par une erreur {code}.', { code });
    if ([400, 413, 415, 422].includes(code)) throw new Refuser(code === 413 ? msg('Une page est trop lourde pour le serveur.') : texte);
    throw new Attendre(code === 401 ? msg('Ce téléphone n’est plus relié au serveur.') : code >= 500 ? INJOIGNABLE : texte);
  };
  const envoyer = async (id: string, r: Reseau) => {
    for (let tour = 0; tour < TOURS; tour++) {
      for (let i = 0; ; i++) {
        const l = trouver(id);
        if (!l) return; // supprimé pendant l'envoi
        const p = l.pages[i];
        if (!p) break;
        if (p.envoyee) continue;
        verifier(await r.page(id, i + 1, p.fichier));
        const apres = trouver(id);
        if (!apres) return;
        await garder({ ...apres, erreur: null, pages: apres.pages.map((x, j) => (j === i ? { ...x, envoyee: true } : x)) });
      }
      const l = trouver(id)!, rep = await r.terminer(id, { noms: l.pages.map((p) => p.nom), coupes: l.coupes, ...(l.espace ? { espace: l.espace } : {}) });
      if (rep.code === 409 && Array.isArray(rep.corps?.manquantes)) {
        // Le serveur a perdu des pages, par exemple après une restauration : elles repartent d'ici.
        const manque = new Set<number>(rep.corps.manquantes);
        await garder({ ...l, pages: l.pages.map((p, i) => (manque.has(i + 1) ? { ...p, envoyee: false } : p)) });
        continue;
      }
      verifier(rep);
      const fin = await garder({ ...l, etat: 'recu', erreur: null, suivi: rep.corps.id !== null, doublons: (rep.corps.doublons ?? []).map((d: { nom: string }) => d.nom) });
      await disque.effacerPages(fin);
      return;
    }
    throw new Attendre(msg('Le serveur ne garde pas les pages reçues. Vérifiez son espace disque.'));
  };
  const tourner = async () => {
    do {
      encore = false;
      for (const { id } of lots.filter((l) => l.etat === 'attente')) {
        const r = reseau();
        if (!r) return;
        try { await envoyer(id, r); } catch (e) {
          const l = trouver(id);
          if (l) await garder({ ...l, etat: e instanceof Refuser ? 'refuse' : 'attente', erreur: ecrireMessage(e instanceof ErreurTraduisible ? messageDErreur(e) : INJOIGNABLE) });
          // Serveur injoignable : inutile d'essayer les autres maintenant.
          if (!(e instanceof Refuser)) return;
        }
      }
    } while (encore);
  };

  return {
    lots: () => lots,
    ecouter(f: () => void) { ecouteurs.add(f); return () => { ecouteurs.delete(f); }; },
    async charger() {
      lots = (await disque.lister()).sort((a, b) => a.cree_le.localeCompare(b.cree_le));
      for (const l of lots.filter((x) => x.etat === 'recu' && horloge() - Date.parse(x.cree_le) > GARDE_MS)) { lots = lots.filter((x) => x !== l); await disque.supprimer(l); }
      dire();
    },
    garder,
    async supprimer(id: string) { const l = trouver(id); if (!l) return; lots = lots.filter((x) => x.id !== id); dire(); await disque.supprimer(l); },
    /** Envoie tout ce qui attend. Un seul passage à la fois : un appel pendant un passage en ajoute un. */
    pousser(): Promise<void> { if (enCours) { encore = true; return enCours; } return (enCours = tourner().finally(() => { enCours = null; })); },
    enAttente: () => lots.filter((l) => l.etat === 'attente').length,
  };
};
export type File = ReturnType<typeof creerFile>;
