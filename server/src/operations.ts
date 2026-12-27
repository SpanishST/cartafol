import { createHash } from 'node:crypto';
import { DATE_IMPOSSIBLE, DATE_PEU_LISIBLE, dateValide, EMETTEUR_INCONNU, montantValide } from '@cartafol/core/harness.ts';
import { reconnaitre } from '@cartafol/core/images.ts';
import { pdfDepuisImages } from '@cartafol/core/pdf.ts';
import { ErreurTraduisible, type Parametres } from '@cartafol/core/shared/i18n.ts';
import type { Base } from './database.ts';
import { domaineParNom, espaceOuDefaut, maintenant, planifier, recouper as recouperEnBase, reindexer, supprimerDocument, supprimerEnvoi, trouverEmetteur } from './documents.ts';
import { enClair, type Cle } from './i18n.ts';
import { valeurLisible } from './questions.ts';
import type { Stockage } from './storage.ts';
import type { File } from './tasks.ts';

/** Demande impossible, avec un message à montrer. Le code est un code HTTP. */
export class Refus extends ErreurTraduisible { statusCode: number; constructor(code: number, cle: Cle, p: Parametres = {}) { super({ m: cle, p }); this.statusCode = code; } }

export type Ligne = { id: number; titre: string; description: string; type: string; domaine: string | null; espace: string | null; espace_id: number; emetteur: string | null; date: string | null; dates_possibles: string; etat: 'en_cours' | 'classe' | 'a_verifier'; raisons: string; pages: number; ajoute_le: string; envoi: string; premiere_page: number; montant: string | null; montant_citation: string | null };
/** Le nom de l'espace n'est donné que s'il y en a plusieurs : sinon il n'y a rien à montrer. */
export const DOCUMENT = `SELECT d.id, d.titre, d.description, d.type, o.nom domaine, d.espace_id, CASE WHEN (SELECT count(*) FROM espace) > 1 THEN (SELECT nom FROM espace WHERE id = d.espace_id) END espace, e.nom emetteur, d.date, d.dates_possibles, d.etat, d.raisons, d.cree_le ajoute_le, d.envoi_id envoi,
  (SELECT count(*) FROM page WHERE document_id = d.id) pages, (SELECT id FROM page WHERE document_id = d.id ORDER BY rang LIMIT 1) premiere_page, m.valeur montant, m.citation montant_citation FROM document d
  LEFT JOIN champ m ON m.id = (SELECT id FROM champ WHERE document_id = d.id AND nature = 'montant' AND probleme IS NULL ORDER BY cle LIKE '%total%' OR cle LIKE '%payer%' OR cle LIKE '%net%' OR cle LIKE '%due%' DESC, id LIMIT 1) LEFT JOIN domaine o ON o.id = d.domaine_id LEFT JOIN emetteur e ON e.id = d.emetteur_id`;
/** Le montant devient lisible, par exemple « 84,20 € ». */
export const presenter = ({ montant_citation, ...l }: Ligne) => ({ ...l, montant: l.montant === null ? null : valeurLisible({ nature: 'montant', valeur: l.montant, citation: montant_citation }), raisons: JSON.parse(l.raisons) as string[], dates_possibles: JSON.parse(l.dates_possibles) as string[] });
export type ChampLu = { id: number; cle: string; nature: string; valeur: string; page: number | null; citation: string | null; probleme: string | null };
export type Modification = { titre?: string | undefined; description?: string | undefined; type?: string | undefined; domaine?: string | undefined; espace?: number | undefined; emetteur?: string | undefined; date?: string | null | undefined; champs?: { id: number; valeur: string }[] | undefined; verifie?: true | undefined };

/** Tout ce que l'API et Telegram savent faire sur les envois et les documents. */
export const creerOperations = (b: Base, stockage: Stockage, file: File) => {
  /** Originaux tenus par des réceptions en cours : l'échec de l'une ne doit pas effacer le fichier d'une autre. */
  const tenus = new Map<string, number>();
  const effacer = async (chemins: string[]) => { for (const f of chemins) await stockage.supprimer(f, () => !tenus.has(f) && !b.un('SELECT 1 FROM fichier WHERE chemin = ?', f)); };

  const etatEnvoi = (id: string) => {
    const e = b.un<{ id: string; recu_le: string; erreur: string | null }>('SELECT id, recu_le, erreur FROM envoi WHERE id = ?', id);
    if (!e) throw new Refus(404, 'Envoi inconnu.');
    const documents = b.tous<Ligne>(`${DOCUMENT} WHERE d.envoi_id = ? ORDER BY d.id`, id).map(presenter);
    const pages = b.un<{ n: number; lues: number }>('SELECT count(*) n, count(contenu) lues FROM page WHERE envoi_id = ?', id)!;
    const attente = b.un<{ erreur: string }>(`SELECT erreur FROM tache WHERE erreur IS NOT NULL AND ((type = 'extraction' AND cible = ?1) OR (type = 'classement' AND cible IN (SELECT id FROM document WHERE envoi_id = ?1)))`, id)?.erreur ?? null;
    const etat = e.erreur ? 'echec' : documents.length && documents.every((d) => d.etat !== 'en_cours') ? 'termine' : 'en_cours';
    return { ...e, erreur: e.erreur && enClair(e.erreur), etat: etat as 'echec' | 'termine' | 'en_cours', attente: attente && enClair(attente), pages: pages.n, pages_lues: pages.lues, documents };
  };

  const document = (id: number) => {
    const l = b.un<Ligne>(`${DOCUMENT} WHERE d.id = ?`, id);
    if (!l) throw new Refus(404, 'Document inconnu.');
    return { ...presenter(l),
      champs: b.tous<ChampLu>('SELECT id, cle, nature, valeur, page, citation, probleme FROM champ WHERE document_id = ? ORDER BY id', id),
      contenu: b.tous<{ id: number; page: number; contenu: string; fichier: number; recadree: number }>('SELECT p.id, p.rang page, p.contenu, p.fichier_id fichier, p.photo IS NOT NULL recadree FROM page p WHERE document_id = ? ORDER BY rang', id).map((p) => ({ ...p, recadree: !!p.recadree })) };
  };
  const pret = (id: number) => { const d = document(id); if (d.etat === 'en_cours') throw new Refus(409, 'Document en cours de lecture, réessayez dans un instant.'); return d; };
  const idDomaine = (nom: string | undefined) => { if (nom === undefined) return null; const d = domaineParNom(b, nom); if (!d) throw new Refus(404, 'Domaine inconnu : {nom}.', { nom }); return d.id; };

  /** Numéros d'espaces en JSON pour un filtre SQL, ou null pour tous. */
  const filtreEspaces = (ids: number[] | undefined) => { if (!ids?.length) return null; for (const id of ids) espaceExiste(id); return JSON.stringify(ids); };
  const espaceExiste = (id: number) => { if (!b.un('SELECT 1 FROM espace WHERE id = ?', id)) throw new Refus(404, 'Cet espace n’existe plus.'); };

  /** Reçoit des fichiers un par un, puis crée l'envoi. Toujours finir par `nettoyer`. */
  const recevoir = () => {
    const recus: { nom: string; sha256: string; chemin: string }[] = [];
    const doublons: { nom: string; envoi: string | null }[] = [];
    return {
      async ajouter(nom: string, contenu: Buffer) {
        const format = reconnaitre(contenu);
        if (!format) throw new Refus(415, '{nom} : format non pris en charge. Utilisez JPEG, PNG, WebP ou PDF.', { nom });
        const sha256 = createHash('sha256').update(contenu).digest('hex');
        const deja = b.un<{ envoi_id: string }>('SELECT envoi_id FROM fichier WHERE sha256 = ?', sha256);
        if (deja || recus.some((r) => r.sha256 === sha256)) { doublons.push({ nom, envoi: deja?.envoi_id ?? null }); return; }
        const chemin = `originals/${sha256.slice(0, 2)}/${sha256}.${format}`;
        recus.push({ nom, sha256, chemin });
        tenus.set(chemin, (tenus.get(chemin) ?? 0) + 1);
        await stockage.ecrire(chemin, contenu);
      },
      /** `coupes` : null pour laisser l'IA séparer, sinon les pages qui commencent un document. Sans espace, ou s'il n'existe plus : celui par défaut. */
      terminer(id: string, coupes: number[] | null, espace?: number | null): { envoi: string | null; nouveau: boolean; doublons: typeof doublons } {
        // Même envoi reçu deux fois après une coupure : on répond comme la première fois.
        if (b.un('SELECT 1 FROM envoi WHERE id = ?', id)) return { envoi: id, nouveau: false, doublons: [] };
        // Le même fichier a pu arriver par un autre envoi depuis `ajouter`.
        const neufs = recus.filter((r) => { const deja = b.un<{ envoi_id: string }>('SELECT envoi_id FROM fichier WHERE sha256 = ?', r.sha256); if (deja) doublons.push({ nom: r.nom, envoi: deja.envoi_id }); return !deja; });
        if (!neufs.length) {
          if (!doublons.length) throw new Refus(400, 'Aucun fichier reçu.');
          return { envoi: null, nouveau: false, doublons };
        }
        b.transaction(() => {
          b.faire('INSERT INTO envoi (id, recu_le, coupes, espace_id) VALUES (?, ?, ?, ?)', id, maintenant(), coupes && JSON.stringify(coupes), espaceOuDefaut(b, espace));
          neufs.forEach((r, i) => b.faire('INSERT INTO fichier (envoi_id, ordre, sha256, nom, chemin) VALUES (?, ?, ?, ?, ?)', id, i + 1, r.sha256, r.nom, r.chemin));
          planifier(b, 'extraction', id);
        });
        file.reveiller();
        return { envoi: id, nouveau: true, doublons };
      },
      /** Envoi refusé ou déjà connu : ne laisser aucun fichier orphelin. */
      async nettoyer() {
        for (const { chemin } of recus) { const n = tenus.get(chemin)! - 1; if (n) tenus.set(chemin, n); else tenus.delete(chemin); }
        await effacer(recus.map((r) => r.chemin));
      },
    };
  };

  /** Applique une modification et rend les numéros des corrections notées, pour pouvoir annuler. */
  const corriger = (id: number, p: Modification): number[] => {
    const avant = pret(id), domaine = idDomaine(p.domaine), notees: number[] = [];
    if (p.espace !== undefined) espaceExiste(p.espace);
    b.transaction(() => {
      let raisons = p.verifie ? [] : avant.raisons;
      const sans = (...r: string[]) => { raisons = raisons.filter((x) => !r.includes(x)); };
      const noter = (champ: string, a: string | null, n: string | null, c: ChampLu | null = null) => { if (a !== n) notees.push(Number(b.faire('INSERT INTO correction (document_id, emetteur_id, champ, avant, apres, faite_le, champ_id, probleme, raisons) SELECT id, emetteur_id, ?, ?, ?, ?, ?, ?, ? FROM document WHERE id = ?', champ, a, n, maintenant(), c?.id ?? null, c?.probleme ?? null, JSON.stringify(avant.raisons), id).lastInsertRowid)); };
      for (const k of ['titre', 'description', 'type'] as const) { const v = p[k]; if (v !== undefined) { noter(k, avant[k], v); b.faire(`UPDATE document SET ${k} = ? WHERE id = ?`, v, id); } }
      if (domaine !== null) { noter('domaine', avant.domaine, b.un<{ nom: string }>('SELECT nom FROM domaine WHERE id = ?', domaine)!.nom); b.faire('UPDATE document SET domaine_id = ?, domaine_manuel = 1 WHERE id = ?', domaine, id); }
      if (p.espace !== undefined) { noter('espace', String(avant.espace_id), String(p.espace)); b.faire('UPDATE document SET espace_id = ? WHERE id = ?', p.espace, id); }
      if (p.date !== undefined) { noter('date', avant.date, p.date); b.faire('UPDATE document SET date = ? WHERE id = ?', p.date, id); sans(DATE_IMPOSSIBLE, DATE_PEU_LISIBLE); }
      if (p.emetteur !== undefined) { noter('emetteur', avant.emetteur, p.emetteur.trim() || null); b.faire('UPDATE document SET emetteur_id = ? WHERE id = ?', trouverEmetteur(b, p.emetteur), id); sans(EMETTEUR_INCONNU); }
      for (const { id: n, valeur } of p.champs ?? []) {
        const ch = avant.champs.find((c) => c.id === n);
        if (!ch) throw new Refus(404, 'Champ {id} inconnu dans ce document.', { id: String(n) });
        if (valeur !== ch.valeur && ch.nature === 'date' && !dateValide(valeur)) throw new Refus(400, '{champ} : écrire une date AAAA-MM-JJ.', { champ: ch.cle });
        if (valeur !== ch.valeur && ch.nature === 'montant' && !montantValide(valeur)) throw new Refus(400, '{champ} : écrire un montant comme 84.20.', { champ: ch.cle });
        noter(ch.cle, ch.valeur, valeur, ch);
        b.faire('UPDATE champ SET valeur = ?, probleme = NULL WHERE id = ?', valeur, n);
        const i = raisons.indexOf(`${ch.cle} : ${ch.probleme}`);
        if (i >= 0) raisons = raisons.toSpliced(i, 1);
      }
      b.faire('UPDATE document SET raisons = ?, etat = ? WHERE id = ?', JSON.stringify(raisons), raisons.length ? 'a_verifier' : 'classe', id);
      if (p.titre !== undefined || p.description !== undefined) reindexer(b, id);
    });
    file.reveiller();
    return notees;
  };

  /** Annule la dernière correction d'un document, et l'oublie : elle ne servira pas d'exemple. */
  const annuler = (correction: number): number => {
    const c = b.un<{ document_id: number | null; champ: string; champ_id: number | null; avant: string | null; probleme: string | null; raisons: string | null }>('SELECT * FROM correction WHERE id = ?', correction);
    if (!c?.document_id) throw new Refus(409, 'Cette correction est déjà annulée.');
    const id = c.document_id;
    pret(id);
    if (b.un('SELECT 1 FROM correction WHERE document_id = ? AND id > ?', id, correction)) throw new Refus(409, 'Une autre correction a suivi, celle-ci ne peut plus être annulée.');
    b.transaction(() => {
      if (c.champ_id !== null) b.faire('UPDATE champ SET valeur = ?, probleme = ? WHERE id = ?', c.avant, c.probleme, c.champ_id);
      else if (c.champ === 'domaine') b.faire('UPDATE document SET domaine_id = coalesce((SELECT id FROM domaine WHERE nom = ?), domaine_id) WHERE id = ?', c.avant, id);
      else if (c.champ === 'espace') b.faire('UPDATE document SET espace_id = coalesce((SELECT id FROM espace WHERE id = ?), espace_id) WHERE id = ?', Number(c.avant), id);
      else if (c.champ === 'emetteur') b.faire('UPDATE document SET emetteur_id = ? WHERE id = ?', trouverEmetteur(b, c.avant ?? ''), id);
      else if (['titre', 'description', 'type', 'date'].includes(c.champ)) b.faire(`UPDATE document SET ${c.champ} = ? WHERE id = ?`, c.avant, id);
      const raisons = c.raisons ?? '[]';
      b.faire('UPDATE document SET raisons = ?, etat = ? WHERE id = ?', raisons, raisons === '[]' ? 'classe' : 'a_verifier', id);
      b.faire('DELETE FROM correction WHERE id = ?', correction);
      if (c.champ === 'titre' || c.champ === 'description') reindexer(b, id);
    });
    file.reveiller();
    return id;
  };

  return {
    etatEnvoi, document, idDomaine, filtreEspaces, recevoir, corriger, annuler,
    /** Du plus récent au plus ancien. Sans état demandé : tout ce qui est lu. `du` et `au` visent la date du document, ou celle de son ajout s'il n'en a pas. */
    lister(f: { domaine: number | null; espaces: string | null; etat: Ligne['etat'] | null; du?: string | null; au?: string | null; limite: number; depuis: number }) {
      const jour = 'coalesce(d.date, substr(d.cree_le, 1, 10))';
      const filtre = `(?1 IS NULL OR d.domaine_id = ?1) AND CASE WHEN ?2 IS NULL THEN d.etat <> 'en_cours' ELSE d.etat = ?2 END AND (?3 IS NULL OR d.espace_id IN (SELECT value FROM json_each(?3))) AND (?4 IS NULL OR ${jour} >= ?4) AND (?5 IS NULL OR ${jour} <= ?5)`;
      const p = [f.domaine, f.etat, f.espaces, f.du ?? null, f.au ?? null];
      return { total: b.un<{ n: number }>(`SELECT count(*) n FROM document d WHERE ${filtre}`, ...p)!.n, documents: b.tous<Ligne>(`${DOCUMENT} WHERE ${filtre} ORDER BY ${jour} DESC, d.id DESC LIMIT ?6 OFFSET ?7`, ...p, f.limite, f.depuis).map(presenter) };
    },
    /** Envois à suivre : en lecture, ou en échec. Les plus récents d'abord. */
    envoisActifs() {
      return b.tous<{ id: string }>(`SELECT id FROM envoi e WHERE erreur IS NOT NULL OR NOT EXISTS (SELECT 1 FROM document WHERE envoi_id = e.id) OR EXISTS (SELECT 1 FROM document WHERE envoi_id = e.id AND etat = 'en_cours') ORDER BY recu_le DESC LIMIT 50`)
        .map(({ id }) => ({ ...etatEnvoi(id), noms: b.tous<{ nom: string }>('SELECT nom FROM fichier WHERE envoi_id = ? ORDER BY ordre', id).map((f) => f.nom) }));
    },
    pagesEnvoi(id: string) {
      etatEnvoi(id);
      return b.tous<{ id: number; document: number | null }>('SELECT id, document_id document FROM page WHERE envoi_id = ? ORDER BY numero', id);
    },
    async supprimer(id: number) { document(id); await effacer(b.transaction(() => supprimerDocument(b, id))); },
    relancerEnvoi(id: string) {
      if (etatEnvoi(id).etat !== 'echec') throw new Refus(409, 'Cet envoi n’est pas en échec.');
      b.transaction(() => { b.faire('UPDATE envoi SET erreur = NULL WHERE id = ?', id); planifier(b, 'extraction', id); });
      file.reveiller();
    },
    async supprimerEnvoi(id: string) {
      if (etatEnvoi(id).etat !== 'echec') throw new Refus(409, 'Seul un envoi en échec se supprime ainsi. Sinon, supprimez ses documents.');
      await effacer(b.transaction(() => supprimerEnvoi(b, id)));
    },
    reclasser(id: number) {
      pret(id);
      b.transaction(() => { b.faire("UPDATE document SET etat = 'en_cours' WHERE id = ?", id); planifier(b, 'classement', id); });
      file.reveiller();
    },
    /** `coupes` : positions, à partir de 1, des pages qui commencent un document. */
    recouper(id: string, coupes: number[]) {
      const e = etatEnvoi(id);
      if (e.etat !== 'termine') throw new Refus(409, 'Envoi en cours de lecture, réessayez dans un instant.');
      if (coupes.some((c) => c > e.pages)) throw new Refus(400, 'Cet envoi n’a que {n} page.|Cet envoi n’a que {n} pages.', { n: e.pages });
      b.transaction(() => recouperEnBase(b, id, coupes));
      file.reveiller();
    },
    /** Remet la photo entière à la place de son recadrage. */
    async annulerRecadrage(page: number) {
      const p = b.un<{ image: string; photo: string | null; document_id: number }>('SELECT image, photo, document_id FROM page WHERE id = ?', page);
      if (!p?.photo) throw new Refus(404, 'Cette page n’est pas recadrée.');
      b.faire('UPDATE page SET image = photo, photo = NULL WHERE id = ?', page);
      await effacer([p.image]);
      return p.document_id;
    },
    /** Le PDF d'origine s'il correspond exactement au document, sinon un PDF fait avec ses pages. */
    async pdf(id: number): Promise<{ nom: string; contenu: Buffer }> {
      const d = document(id);
      const nom = `${d.titre.replace(/[\\/:;*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Document'}.pdf`;
      const pages = b.tous<{ image: string; chemin: string; total: number | null }>('SELECT p.image, f.chemin, f.pages total FROM page p JOIN fichier f ON f.id = p.fichier_id WHERE p.document_id = ? ORDER BY p.rang', id);
      const seul = new Set(pages.map((p) => p.chemin)).size === 1 ? pages[0]! : null;
      if (seul?.chemin.endsWith('.pdf') && seul.total === pages.length) return { nom, contenu: await stockage.lire(seul.chemin) };
      return { nom, contenu: await pdfDepuisImages(await Promise.all(pages.map((p) => stockage.lire(p.image)))) };
    },
  };
};
export type Operations = ReturnType<typeof creerOperations>;
