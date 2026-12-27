import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { ErreurTraduisible } from '@cartafol/core/shared/i18n.ts';
import { TABLES_INDEX } from '@cartafol/core/search.ts';
import * as sqliteVec from 'sqlite-vec';

const MIGRATIONS = [`
CREATE TABLE domaine (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE COLLATE NOCASE, description TEXT NOT NULL, ordre INTEGER NOT NULL, protege INTEGER NOT NULL DEFAULT 0);
CREATE TABLE emetteur (id INTEGER PRIMARY KEY, nom TEXT NOT NULL, cle TEXT NOT NULL UNIQUE);
-- coupes : NULL = séparation automatique, sinon liste JSON des pages qui commencent un nouveau document
CREATE TABLE envoi (id TEXT PRIMARY KEY, recu_le TEXT NOT NULL, coupes TEXT, erreur TEXT);
CREATE TABLE fichier (id INTEGER PRIMARY KEY, envoi_id TEXT NOT NULL REFERENCES envoi ON DELETE CASCADE, ordre INTEGER NOT NULL, sha256 TEXT NOT NULL UNIQUE, nom TEXT NOT NULL, chemin TEXT NOT NULL, prepare INTEGER NOT NULL DEFAULT 0);
CREATE TABLE document (id INTEGER PRIMARY KEY AUTOINCREMENT, envoi_id TEXT NOT NULL REFERENCES envoi, cree_le TEXT NOT NULL,
  titre TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '',
  domaine_id INTEGER REFERENCES domaine, domaine_manuel INTEGER NOT NULL DEFAULT 0, emetteur_id INTEGER REFERENCES emetteur, date TEXT,
  etat TEXT NOT NULL DEFAULT 'en_cours' CHECK (etat IN ('en_cours', 'classe', 'a_verifier')), raisons TEXT NOT NULL DEFAULT '[]');
CREATE INDEX document_domaine ON document (domaine_id);
CREATE TABLE page (id INTEGER PRIMARY KEY, envoi_id TEXT NOT NULL REFERENCES envoi ON DELETE CASCADE, fichier_id INTEGER NOT NULL REFERENCES fichier ON DELETE CASCADE,
  numero INTEGER NOT NULL, image TEXT NOT NULL, contenu TEXT, debut INTEGER, document_id INTEGER REFERENCES document ON DELETE CASCADE, rang INTEGER, UNIQUE (envoi_id, numero));
CREATE INDEX page_document ON page (document_id);
CREATE TABLE champ (id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES document ON DELETE CASCADE, cle TEXT NOT NULL, nature TEXT NOT NULL, valeur TEXT NOT NULL, page INTEGER, citation TEXT, probleme TEXT);
CREATE INDEX champ_document ON champ (document_id);
CREATE TABLE correction (id INTEGER PRIMARY KEY, document_id INTEGER REFERENCES document ON DELETE SET NULL, emetteur_id INTEGER, champ TEXT NOT NULL, avant TEXT, apres TEXT, faite_le TEXT NOT NULL);
-- AUTOINCREMENT : un numéro de passage n'est jamais réutilisé, donc un vecteur ne peut pas viser le mauvais texte
CREATE TABLE passage (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL REFERENCES document ON DELETE CASCADE, page INTEGER NOT NULL, texte TEXT NOT NULL, indexe INTEGER NOT NULL DEFAULT 0);
CREATE INDEX passage_document ON passage (document_id);
CREATE TABLE tache (id INTEGER PRIMARY KEY, type TEXT NOT NULL, cible TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'a_faire' CHECK (etat IN ('a_faire', 'en_cours')),
  essais INTEGER NOT NULL DEFAULT 0, attentes INTEGER NOT NULL DEFAULT 0, prochaine INTEGER NOT NULL DEFAULT 0, erreur TEXT, UNIQUE (type, cible));
CREATE TABLE appel (id INTEGER PRIMARY KEY, fait_le TEXT NOT NULL, route TEXT NOT NULL, modele TEXT NOT NULL, cout REAL NOT NULL, entree INTEGER NOT NULL, sortie INTEGER NOT NULL, ms INTEGER NOT NULL, erreur TEXT);
CREATE INDEX appel_date ON appel (fait_le);
CREATE TABLE reglage (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
INSERT INTO domaine (nom, description, ordre, protege) VALUES
  ('Logement', 'Bail, énergie, eau, assurance habitation', 1, 0), ('Santé', 'Ordonnances, remboursements, analyses', 2, 0),
  ('Véhicule', 'Entretien, assurance auto, carte grise', 3, 0), ('Banque', 'Relevés, crédits, épargne', 4, 0),
  ('Impôts', 'Avis, déclarations, taxes', 5, 0), ('Travail', 'Contrats, bulletins de paie', 6, 0),
  ('Famille', 'État civil, école, garde', 7, 0), ('Achats', 'Factures d''achat, garanties, notices', 8, 0),
  ('Autre', 'Ce qui n''entre nulle part ailleurs', 1000, 1);
`, `
ALTER TABLE fichier ADD COLUMN pages INTEGER;
ALTER TABLE document ADD COLUMN dates_possibles TEXT NOT NULL DEFAULT '[]';
-- De quoi annuler une correction : le champ visé et les doutes d'avant
ALTER TABLE correction ADD COLUMN champ_id INTEGER;
ALTER TABLE correction ADD COLUMN probleme TEXT;
ALTER TABLE correction ADD COLUMN raisons TEXT;
CREATE TABLE telegram_compte (chat_id INTEGER PRIMARY KEY, nom TEXT NOT NULL, relie_le TEXT NOT NULL);
-- Pages reçues, pas encore envoyées à la lecture. mode : auto = des photos attendent « Terminé », des PDF seuls partent aussitôt ; dossier = attend toujours « Terminé »
CREATE TABLE telegram_lot (chat_id INTEGER PRIMARY KEY REFERENCES telegram_compte ON DELETE CASCADE, envoi_id TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('auto', 'dossier')), statut INTEGER);
CREATE TABLE telegram_page (chat_id INTEGER NOT NULL REFERENCES telegram_lot ON DELETE CASCADE, message_id INTEGER NOT NULL, nom TEXT NOT NULL, chemin TEXT NOT NULL, compressee INTEGER NOT NULL, PRIMARY KEY (chat_id, message_id));
-- Envois dont le résultat est à annoncer dans une conversation
CREATE TABLE telegram_envoi (envoi_id TEXT PRIMARY KEY REFERENCES envoi ON DELETE CASCADE, chat_id INTEGER NOT NULL REFERENCES telegram_compte ON DELETE CASCADE, messages TEXT NOT NULL DEFAULT '[]', compressee INTEGER NOT NULL DEFAULT 0, statut INTEGER, attente TEXT, annonce INTEGER NOT NULL DEFAULT 0);
-- À quoi se rapporte un message du bot, pour comprendre une réponse
CREATE TABLE telegram_message (chat_id INTEGER NOT NULL REFERENCES telegram_compte ON DELETE CASCADE, message_id INTEGER NOT NULL, role TEXT NOT NULL, cible TEXT NOT NULL, PRIMARY KEY (chat_id, message_id));
`, `
CREATE TABLE session (empreinte TEXT PRIMARY KEY, vue_le TEXT NOT NULL);
`, `
CREATE TABLE appareil (id INTEGER PRIMARY KEY, nom TEXT NOT NULL, empreinte TEXT NOT NULL UNIQUE, relie_le TEXT NOT NULL, vu_le TEXT NOT NULL);
`, `
-- Langue du bot pour ce compte : celle de son Telegram, puis celle qu'il choisit
ALTER TABLE telegram_compte ADD COLUMN langue TEXT;
`, `
-- La photo entière, quand « image » en est le recadrage
ALTER TABLE page ADD COLUMN photo TEXT;
`, `
-- Un numéro d'espace ne resservira jamais : un téléphone hors ligne peut encore en envoyer un ancien
CREATE TABLE espace (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL UNIQUE COLLATE NOCASE, protege INTEGER NOT NULL DEFAULT 0);
INSERT INTO espace (nom, protege) VALUES ('Par défaut', 1);
ALTER TABLE envoi ADD COLUMN espace_id INTEGER REFERENCES espace;
ALTER TABLE document ADD COLUMN espace_id INTEGER REFERENCES espace;
UPDATE envoi SET espace_id = 1;
UPDATE document SET espace_id = 1;
CREATE INDEX document_espace ON document (espace_id);
-- L'espace où partent les photos de ce compte : le dernier choisi, vide pour celui par défaut
ALTER TABLE telegram_compte ADD COLUMN espace_id INTEGER REFERENCES espace;
`, `
-- Agents IA reliés par MCP. modifier : 0 = lecture seule ; vu_le : vide tant qu'il ne s'est pas connecté
CREATE TABLE agent (id INTEGER PRIMARY KEY AUTOINCREMENT, nom TEXT NOT NULL, empreinte TEXT NOT NULL UNIQUE, modifier INTEGER NOT NULL, cree_le TEXT NOT NULL, vu_le TEXT);
`];

export type Base = ReturnType<typeof ouvrirBase>;

/** Appeler `accorder` juste après l'ouverture : c'est ce qui crée l'index de recherche. */
export const ouvrirBase = (dossier: string) => {
  fs.mkdirSync(dossier, { recursive: true });
  const db = new DatabaseSync(path.join(dossier, 'cartafol.db'), { allowExtension: true });
  sqliteVec.load(db);
  db.enableLoadExtension(false);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

  const un = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as T | undefined;
  const tous = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as T[];
  const faire = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p);
  /** Tout ou rien. Ne jamais y attendre une promesse. */
  const transaction = <T>(f: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const version = un<{ user_version: number }>('PRAGMA user_version')!.user_version;
  if (version > MIGRATIONS.length) { db.close(); throw new ErreurTraduisible('Cette base vient d’une version plus récente de Cartafol.'); }
  MIGRATIONS.slice(version).forEach((m, i) => transaction(() => { db.exec(m); db.exec(`PRAGMA user_version = ${version + i + 1}`); }));

  // Des vecteurs de deux modèles différents ne se comparent pas : on reconstruit l'index.
  const signature = () => un<{ valeur: string }>("SELECT valeur FROM reglage WHERE cle = 'embeddings'")?.valeur;
  const accorder = (e: { id: string; dimensions: number }, forcer = false) => transaction(() => {
    if (forcer || signature() !== JSON.stringify(e)) {
      db.exec('DROP TABLE IF EXISTS sens; UPDATE passage SET indexe = 0;');
      faire("INSERT INTO reglage VALUES ('embeddings', ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur", JSON.stringify(e));
      // Une indexation en cours repart de zéro : son résultat vient de l'ancien modèle.
      faire("INSERT INTO tache (type, cible) SELECT DISTINCT 'indexation', document_id FROM passage WHERE true ON CONFLICT (type, cible) DO UPDATE SET etat = 'a_faire', essais = 0, prochaine = 0, erreur = NULL");
    }
    db.exec(TABLES_INDEX(e.dimensions));
  });
  return { un, tous, faire, transaction, signature, accorder, fermer: () => db.close() };
};
