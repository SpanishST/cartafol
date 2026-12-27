import { classer, extraire, PAGES_PAR_APPEL, type Domaine } from '@cartafol/core/harness.ts';
import { recadrer, type Point } from '@cartafol/core/crop.ts';
import { FormatRefuse, preparer } from '@cartafol/core/images.ts';
import { MoteurIndisponible, type Moteur } from '@cartafol/core/engine.ts';
import { octets } from '@cartafol/core/search.ts';
import { ecrireMessage, langue, messageDErreur, type Message } from '@cartafol/core/shared/i18n.ts';
import type { Base } from './database.ts';
import { assembler, classementImpossible, emetteursProbables, enregistrerClassement, pagesDe } from './documents.ts';
import { enLangue, type Cle, type Langue } from './i18n.ts';
import type { Stockage } from './storage.ts';

type Tache = { id: number; type: 'extraction' | 'classement' | 'indexation'; cible: string; essais: number; attentes: number };
export type Journal = { info(o: object, m: Cle): void; warn(o: object, m: Cle): void };
const ESSAIS_MAX = 3;

/** `langueFiches` : la langue dans laquelle l'IA écrit titres et descriptions. */
export const creerFile = (b: Base, stockage: Stockage, moteur: Moteur, journal: Journal, { ouvriers = 2, delaiMs = 15_000, langueFiches = (): Langue => 'fr' } = {}) => {
  /** Range la feuille découpée à côté de la photo. Au moindre souci, la photo reste telle quelle. */
  const recadrage = async (p: { image: string; chemin: string }, coins: Point[] = []) => {
    if (p.chemin.endsWith('.pdf') || !coins.length) return null;
    try {
      const feuille = await recadrer(await stockage.lire(p.chemin), coins), image = p.image.replace(/\.jpg$/, '-cropped.jpg');
      if (feuille) await stockage.ecrire(image, feuille);
      return feuille && image;
    } catch (e) { journal.warn({ raison: String(e) }, 'photo non recadrée'); return null; }
  };
  const extraction = async (envoi: string) => {
    for (const f of b.tous<{ id: number; chemin: string; sha256: string }>('SELECT id, chemin, sha256 FROM fichier WHERE envoi_id = ? AND prepare = 0 ORDER BY ordre', envoi)) {
      const images = await preparer(await stockage.lire(f.chemin));
      const chemins = images.map((_, i) => `pages/${f.sha256.slice(0, 2)}/${f.sha256}-${i + 1}.jpg`);
      for (const [i, c] of chemins.entries()) await stockage.ecrire(c, images[i]!);
      b.transaction(() => {
        const dernier = b.un<{ n: number }>('SELECT coalesce(max(numero), 0) n FROM page WHERE envoi_id = ?', envoi)!.n;
        chemins.forEach((c, i) => b.faire('INSERT INTO page (envoi_id, fichier_id, numero, image) VALUES (?, ?, ?, ?)', envoi, f.id, dernier + i + 1, c));
        b.faire('UPDATE fichier SET prepare = 1, pages = ? WHERE id = ?', chemins.length, f.id);
      });
    }
    // Chaque lot lu est enregistré aussitôt : un redémarrage ne le repaie pas.
    for (;;) {
      const lot = b.tous<{ id: number; numero: number; image: string; chemin: string }>('SELECT p.id, p.numero, p.image, f.chemin FROM page p JOIN fichier f ON f.id = p.fichier_id WHERE p.envoi_id = ? AND p.contenu IS NULL ORDER BY p.numero LIMIT ?', envoi, PAGES_PAR_APPEL);
      if (!lot.length) break;
      const precedente = b.un<{ contenu: string }>('SELECT contenu FROM page WHERE envoi_id = ? AND numero = ?', envoi, lot[0]!.numero - 1)?.contenu ?? null;
      const { pages } = await extraire(moteur, await Promise.all(lot.map((p) => stockage.lire(p.image))), precedente, langue());
      const feuilles: (string | null)[] = [];
      for (const [i, p] of lot.entries()) feuilles.push(await recadrage(p, pages[i]!.coins));
      b.transaction(() => lot.forEach((p, i) => b.faire('UPDATE page SET contenu = ?1, debut = ?2, photo = CASE WHEN ?3 IS NULL THEN photo ELSE image END, image = coalesce(?3, image) WHERE id = ?4', pages[i]!.contenu, Number(pages[i]!.debut_document), feuilles[i]!, p.id)));
    }
    return () => assembler(b, envoi);
  };

  const classement = async (id: number) => {
    const pages = pagesDe(b, id);
    if (!pages.length) return () => {}; // document supprimé entre-temps
    const domaines = b.tous<Domaine>('SELECT nom, description FROM domaine ORDER BY ordre, id');
    const { valeur } = await classer(moteur, pages, domaines, emetteursProbables(b, pages), langue());
    return () => { if (b.un('SELECT 1 FROM document WHERE id = ?', id)) enregistrerClassement(b, id, valeur); };
  };

  const indexation = async (id: number) => {
    const passages = b.tous<{ id: number; texte: string }>('SELECT id, texte FROM passage WHERE document_id = ? AND indexe = 0 ORDER BY id', id);
    if (!passages.length) return () => {};
    const signature = b.signature();
    const { vecteurs } = await moteur.vectoriser(passages.map((p) => p.texte));
    return () => passages.forEach((p, i) => {
      if (b.signature() !== signature) return; // le modèle de recherche a changé entre-temps
      // Le passage a pu être refait pendant le calcul.
      if (b.faire('UPDATE passage SET indexe = 1 WHERE id = ? AND indexe = 0', p.id).changes) b.faire('INSERT INTO sens (id, v) VALUES (?, ?)', BigInt(p.id), octets(vecteurs[i]!));
    });
  };

  const abandonner = (t: Tache, raison: string, message: Message) => {
    if (t.type === 'extraction') b.faire('UPDATE envoi SET erreur = ? WHERE id = ?', ecrireMessage(message), t.cible);
    if (t.type === 'classement' && b.un('SELECT 1 FROM document WHERE id = ?', Number(t.cible))) classementImpossible(b, Number(t.cible), raison);
    b.faire("DELETE FROM tache WHERE id = ? AND etat = 'en_cours'", t.id);
  };

  const traiter = async (t: Tache) => {
    try {
      const finir = await (t.type === 'extraction' ? extraction(t.cible) : t.type === 'classement' ? classement(Number(t.cible)) : indexation(Number(t.cible)));
      if (arrete) return;
      // Le résultat et la fin de la tâche sont enregistrés ensemble. Si la tâche a été replanifiée entre-temps, elle reste.
      b.transaction(() => { finir(); b.faire("DELETE FROM tache WHERE id = ? AND etat = 'en_cours'", t.id); });
      journal.info({ tache: t.type, cible: t.cible }, 'tâche terminée');
    } catch (e) {
      if (arrete) return;
      const raison = e instanceof Error ? e.message : String(e), message = messageDErreur(e);
      journal.warn({ tache: t.type, cible: t.cible, raison: ecrireMessage(message) }, 'tâche en erreur');
      const indisponible = e instanceof MoteurIndisponible;
      if (!indisponible && (e instanceof FormatRefuse || t.essais + 1 >= ESSAIS_MAX)) { b.transaction(() => abandonner(t, raison, message)); return; }
      const delai = Math.min(delaiMs * 2 ** (indisponible ? t.attentes : t.essais), 15 * 60_000);
      b.faire(`UPDATE tache SET etat = 'a_faire', essais = essais + ?, attentes = attentes + ?, prochaine = ?, erreur = ? WHERE id = ? AND etat = 'en_cours'`, Number(!indisponible), Number(indisponible), Date.now() + delai, ecrireMessage(message), t.id);
    }
  };

  let arrete = false, minuterie: NodeJS.Timeout | undefined, signaler = () => {};
  const actifs = new Set<Promise<void>>();
  const avancer = () => {
    clearTimeout(minuterie);
    while (!arrete && actifs.size < ouvriers) {
      const t = b.un<Tache>(`UPDATE tache SET etat = 'en_cours' WHERE id = (SELECT id FROM tache WHERE etat = 'a_faire' AND prochaine <= ? ORDER BY prochaine, id LIMIT 1) RETURNING id, type, cible, essais, attentes`, Date.now());
      if (!t) break;
      const p: Promise<void> = enLangue(langueFiches(), () => traiter(t)).catch((e) => journal.warn({ raison: String(e) }, 'erreur interne')).finally(() => { actifs.delete(p); if (!arrete) { avancer(); signaler(); } });
      actifs.add(p);
    }
    if (arrete) return;
    const suivante = b.un<{ p: number | null }>("SELECT min(prochaine) p FROM tache WHERE etat = 'a_faire'")!.p;
    if (suivante !== null && actifs.size < ouvriers) minuterie = setTimeout(avancer, Math.max(50, suivante - Date.now()));
  };

  /** Reprend aussi les indexations abandonnées après trop d'erreurs. */
  const replanifierIndex = () => b.faire("INSERT OR IGNORE INTO tache (type, cible) SELECT DISTINCT 'indexation', document_id FROM passage WHERE indexe = 0");

  return {
    demarrer() {
      b.faire("UPDATE tache SET etat = 'a_faire' WHERE etat = 'en_cours'");
      replanifierIndex();
      avancer();
    },
    /** `f` est appelée à la fin de chaque tâche, réussie ou non. */
    ecouter(f: () => void) { signaler = f; },
    /** Les tâches qui attendaient un moteur repartent tout de suite, par exemple après la saisie d'une clé. */
    reprendre() { b.faire("UPDATE tache SET prochaine = 0, attentes = 0, erreur = NULL WHERE etat = 'a_faire' AND attentes > 0"); replanifierIndex(); avancer(); },
    /** À appeler après avoir planifié une tâche. */
    reveiller: avancer,
    /** Les tâches en cours reprendront au prochain démarrage. */
    arreter() { arrete = true; clearTimeout(minuterie); },
  };
};
export type File = ReturnType<typeof creerFile>;
