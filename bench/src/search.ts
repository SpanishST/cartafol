import { DatabaseSync } from 'node:sqlite';
import { additionner, type Moteur, type Usage } from '@cartafol/core/engine.ts';
import { fusionner, octets, question, requeteFts, TABLES_INDEX, type Passage } from '@cartafol/core/search.ts';
import * as sqliteVec from 'sqlite-vec';
import { config, type Recherche } from './config.ts';

export type Resultat = Recherche & { rang: number | null; premiers: string[] };

export const evaluer = async (moteur: Moteur, passages: (Passage & { document: string })[], recherches: Recherche[]): Promise<{ resultats: Resultat[]; usage: Usage }> => {
  const db = new DatabaseSync(':memory:', { allowExtension: true });
  try {
    sqliteVec.load(db);
    db.exec(`CREATE TABLE passage (id INTEGER PRIMARY KEY, document TEXT NOT NULL); ${TABLES_INDEX(config.modeles.embeddings.dimensions)}`);
    const index = await moteur.vectoriser(passages.map((p) => p.texte));
    const questions = await moteur.vectoriser(recherches.map((r) => question(r.requete)));
    const p1 = db.prepare('INSERT INTO passage (id, document) VALUES (?, ?)');
    const p2 = db.prepare('INSERT INTO mots (rowid, texte) VALUES (?, ?)');
    const p3 = db.prepare('INSERT INTO sens (id, v) VALUES (?, ?)');
    passages.forEach((p, i) => { p1.run(i + 1, p.document); p2.run(i + 1, p.texte); p3.run(BigInt(i + 1), octets(index.vecteurs[i]!)); });
    const parMots = db.prepare('SELECT p.document FROM mots JOIN passage p ON p.id = mots.rowid WHERE mots MATCH ? ORDER BY bm25(mots) LIMIT 50');
    const parSens = db.prepare('SELECT p.document FROM (SELECT id, distance FROM sens WHERE v MATCH ? AND k = 50) s JOIN passage p ON p.id = s.id ORDER BY s.distance');
    const documents = (lignes: unknown[]) => (lignes as { document: string }[]).map((l) => l.document);
    const resultats = recherches.map((r, i) => {
      const fts = requeteFts(r.requete);
      const ordre = fusionner([fts ? documents(parMots.all(fts)) : [], documents(parSens.all(octets(questions.vecteurs[i]!)))]);
      const rang = ordre.indexOf(r.document);
      return { ...r, rang: rang < 0 ? null : rang + 1, premiers: ordre.slice(0, 3) };
    });
    return { resultats, usage: additionner(index.usage, questions.usage) };
  } finally { db.close(); }
};
