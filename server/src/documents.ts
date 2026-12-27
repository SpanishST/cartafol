import { aplatir, type Classe } from '@cartafol/core/harness.ts';
import { decouper } from '@cartafol/core/search.ts';
import type { Base } from './database.ts';
import { t } from './i18n.ts';

export const maintenant = () => new Date().toISOString();

export const planifier = (b: Base, type: 'extraction' | 'classement' | 'indexation', cible: string | number) =>
  b.faire(`INSERT INTO tache (type, cible) VALUES (?, ?) ON CONFLICT (type, cible) DO UPDATE SET etat = 'a_faire', essais = 0, attentes = 0, prochaine = 0, erreur = NULL`, type, String(cible));

export const pagesDe = (b: Base, id: number) => b.tous<{ contenu: string }>('SELECT contenu FROM page WHERE document_id = ? ORDER BY rang', id).map((p) => p.contenu);

const retirerDeLIndex = (b: Base, id: number) => {
  b.faire('DELETE FROM mots WHERE rowid IN (SELECT id FROM passage WHERE document_id = ?)', id);
  b.faire('DELETE FROM sens WHERE id IN (SELECT id FROM passage WHERE document_id = ?)', id);
  b.faire('DELETE FROM passage WHERE document_id = ?', id);
};

/** Refait les passages. La recherche par mots marche tout de suite, celle par le sens après la tâche d'indexation. */
export const reindexer = (b: Base, id: number) => {
  const d = b.un<{ titre: string; description: string }>('SELECT titre, description FROM document WHERE id = ?', id)!;
  retirerDeLIndex(b, id);
  for (const p of decouper(d.titre, d.description, pagesDe(b, id))) {
    const { lastInsertRowid } = b.faire('INSERT INTO passage (document_id, page, texte) VALUES (?, ?, ?)', id, p.page, p.texte);
    b.faire('INSERT INTO mots (rowid, texte) VALUES (?, ?)', lastInsertRowid, p.texte);
  }
  planifier(b, 'indexation', id);
};

/** « EDF S.A. » et « edf » désignent le même émetteur. */
export const cleEmetteur = (nom: string) =>
  aplatir(nom).normalize('NFD').replace(/\p{M}/gu, '').replace(/\./g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(sa|sas|sarl|sasu|eurl|sci)\b/g, '').replace(/\s+/g, ' ').trim();

export const trouverEmetteur = (b: Base, nom: string): number | null => {
  const cle = cleEmetteur(nom);
  if (!cle) return null;
  b.faire('INSERT OR IGNORE INTO emetteur (nom, cle) VALUES (?, ?)', nom.trim(), cle);
  return b.un<{ id: number }>('SELECT id FROM emetteur WHERE cle = ?', cle)!.id;
};

/** Émetteurs déjà connus dont le nom apparaît dans le texte, pour éviter les variantes. */
export const emetteursProbables = (b: Base, pages: string[]) => {
  const texte = ` ${cleEmetteur(pages.join(' '))} `;
  return b.tous<{ nom: string; cle: string }>('SELECT nom, cle FROM emetteur').filter((e) => texte.includes(` ${e.cle} `)).slice(0, 30).map((e) => e.nom);
};

export const domaineParNom = (b: Base, nom: string) => b.un<{ id: number; protege: number }>('SELECT id, protege FROM domaine WHERE nom = ?', nom);

/** L'espace choisi, sinon celui par défaut. Un espace supprimé entre-temps ne doit pas faire perdre un envoi. */
export const espaceOuDefaut = (b: Base, id: number | null | undefined) => b.un<{ id: number }>('SELECT id FROM espace WHERE id = ? OR protege = 1 ORDER BY protege LIMIT 1', id ?? null)!.id;
export const espaces = (b: Base) => b.tous<{ id: number; nom: string; protege: number }>('SELECT id, nom, protege FROM espace ORDER BY protege DESC, id');
/** Avec leur nombre de documents. */
export const listerEspaces = (b: Base) => { const n = new Map(b.tous<{ id: number; n: number }>("SELECT espace_id id, count(*) n FROM document WHERE etat <> 'en_cours' GROUP BY espace_id").map((x) => [x.id, x.n])); return espaces(b).map((e) => ({ ...e, documents: n.get(e.id) ?? 0 })); };
/** Le nombre de documents ne compte que ces espaces, en JSON ; null pour tous. */
export const listerDomaines = (b: Base, dans: string | null = null) => b.tous<{ id: number; nom: string; description: string; protege: number; documents: number }>("SELECT o.id, o.nom, o.description, o.protege, (SELECT count(*) FROM document WHERE domaine_id = o.id AND etat <> 'en_cours' AND (?1 IS NULL OR espace_id IN (SELECT value FROM json_each(?1)))) documents FROM domaine o ORDER BY o.ordre, o.id", dans);

/** Le domaine de ce qui n'entre nulle part ailleurs. Son nom dépend de la langue, pas sa protection. */
const domaineParDefaut = (b: Base) => b.un<{ id: number }>('SELECT id FROM domaine WHERE protege = 1')!.id;

export const enregistrerClassement = (b: Base, id: number, c: Classe) => {
  const domaine = domaineParNom(b, c.domaine)?.id ?? domaineParDefaut(b);
  b.faire(`UPDATE document SET titre = ?, description = ?, type = ?, emetteur_id = ?, date = ?, dates_possibles = ?, etat = ?, raisons = ?, domaine_id = CASE WHEN domaine_manuel THEN domaine_id ELSE ? END WHERE id = ?`,
    c.titre.trim() || t('Document sans titre'), c.description, c.type, trouverEmetteur(b, c.emetteur), c.date, JSON.stringify(c.dates_possibles), c.raisons.length ? 'a_verifier' : 'classe', JSON.stringify(c.raisons), domaine, id);
  b.faire('DELETE FROM champ WHERE document_id = ?', id);
  for (const x of c.champs) b.faire('INSERT INTO champ (document_id, cle, nature, valeur, page, citation, probleme) VALUES (?, ?, ?, ?, ?, ?, ?)', id, x.cle, x.nature, x.valeur, x.page, x.citation, x.probleme);
  reindexer(b, id);
};

export const CLASSEMENT_IMPOSSIBLE = 'classement impossible';
/** Le modèle n'a pas su classer : le document reste lisible et trouvable par ses mots. */
export const classementImpossible = (b: Base, id: number, raison: string) => {
  b.faire(`UPDATE document SET titre = ?, etat = 'a_verifier', raisons = ?, domaine_id = coalesce(domaine_id, ?) WHERE id = ?`, t('Document sans titre'), JSON.stringify([`${CLASSEMENT_IMPOSSIBLE} : ${raison}`]), domaineParDefaut(b), id);
  reindexer(b, id);
};

/** Crée les documents à partir des pages lues qui n'en ont pas encore. `espaces` : l'espace des pages qui en avaient déjà un. */
export const assembler = (b: Base, envoi: string, espaces = new Map<number, number>()) => {
  const e = b.un<{ coupes: string | null; espace_id: number }>('SELECT coupes, espace_id FROM envoi WHERE id = ?', envoi);
  if (!e) return;
  const coupes = e.coupes === null ? null : new Set(JSON.parse(e.coupes) as number[]);
  let document = 0, rang = 0;
  for (const p of b.tous<{ id: number; numero: number; debut: number }>('SELECT id, numero, debut FROM page WHERE envoi_id = ? AND document_id IS NULL ORDER BY numero', envoi)) {
    if (!document || (coupes ? coupes.has(p.numero) : p.debut)) {
      document = Number(b.faire('INSERT INTO document (envoi_id, cree_le, espace_id) VALUES (?, ?, ?)', envoi, maintenant(), espaces.get(p.id) ?? e.espace_id).lastInsertRowid);
      rang = 0;
      planifier(b, 'classement', document);
    }
    b.faire('UPDATE page SET document_id = ?, rang = ? WHERE id = ?', document, ++rang, p.id);
  }
};

const oublier = (b: Base, id: number) => {
  retirerDeLIndex(b, id);
  b.faire("DELETE FROM tache WHERE type IN ('classement', 'indexation') AND cible = ?", String(id));
  b.faire('DELETE FROM document WHERE id = ?', id);
};

/** Refait les documents d'un envoi sans relire les pages. `coupes` : positions des pages qui commencent un document. */
export const recouper = (b: Base, envoi: string, coupes: number[]) => {
  const numeros = b.tous<{ numero: number }>('SELECT numero FROM page WHERE envoi_id = ? ORDER BY numero', envoi).map((p) => p.numero);
  const anciens = b.tous<{ id: number }>('SELECT id FROM document WHERE envoi_id = ?', envoi);
  // Un document déplacé reste dans son nouvel espace.
  const espaces = new Map(b.tous<{ id: number; espace_id: number }>('SELECT p.id, d.espace_id FROM page p JOIN document d ON d.id = p.document_id WHERE p.envoi_id = ?', envoi).map((p) => [p.id, p.espace_id]));
  b.faire('UPDATE page SET document_id = NULL, rang = NULL WHERE envoi_id = ?', envoi);
  for (const d of anciens) oublier(b, d.id);
  b.faire('UPDATE envoi SET coupes = ? WHERE id = ?', JSON.stringify(coupes.map((c) => numeros[c - 1])), envoi);
  assembler(b, envoi, espaces);
};

/** Supprime le document et rend les chemins des fichiers devenus inutiles. */
export const supprimerDocument = (b: Base, id: number): string[] => {
  const pages = b.tous<{ image: string; photo: string | null; fichier_id: number; envoi_id: string }>('SELECT image, photo, fichier_id, envoi_id FROM page WHERE document_id = ?', id);
  const chemins = pages.flatMap((p) => [p.image, ...(p.photo ? [p.photo] : [])]);
  oublier(b, id);
  for (const f of new Set(pages.map((p) => p.fichier_id))) {
    // Un même PDF peut contenir plusieurs documents.
    if (b.un('SELECT 1 FROM page WHERE fichier_id = ?', f)) continue;
    chemins.push(b.un<{ chemin: string }>('SELECT chemin FROM fichier WHERE id = ?', f)!.chemin);
    b.faire('DELETE FROM fichier WHERE id = ?', f);
  }
  for (const e of new Set(pages.map((p) => p.envoi_id))) if (!b.un('SELECT 1 FROM fichier WHERE envoi_id = ?', e)) b.faire('DELETE FROM envoi WHERE id = ?', e);
  return chemins;
};

/** Pour un envoi en échec, qui n'a donc aucun document. */
export const supprimerEnvoi = (b: Base, id: string): string[] => {
  const chemins = b.tous<{ c: string }>('SELECT chemin c FROM fichier WHERE envoi_id = ?1 UNION ALL SELECT image FROM page WHERE envoi_id = ?1 UNION ALL SELECT photo FROM page WHERE envoi_id = ?1 AND photo IS NOT NULL', id).map((l) => l.c);
  b.faire('DELETE FROM envoi WHERE id = ?', id);
  return chemins;
};
