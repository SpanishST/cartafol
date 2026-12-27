import { setTimeout as attendre } from 'node:timers/promises';
import type { Moteur } from '@cartafol/core/engine.ts';
import { fusionner, octets, question, requeteFts } from '@cartafol/core/search.ts';
import type { Base } from './database.ts';
import { couper } from './questions.ts';

export type Trouve = { document: number; page: number; extrait: string };

/** Documents dont un passage ressemble au texte, du plus proche au moins proche. */
export const chercherParSens = async (b: Base, moteur: Moteur, texte: string, limite: number): Promise<number[]> => {
  const { vecteurs: [v] } = await moteur.vectoriser([texte]);
  const l = v ? b.tous<{ d: number }>("SELECT p.document_id d FROM (SELECT id, distance FROM sens WHERE v MATCH ? AND k = 100) s JOIN passage p ON p.id = s.id JOIN document o ON o.id = p.document_id WHERE o.etat <> 'en_cours' ORDER BY s.distance", octets(v)) : [];
  return [...new Set(l.map((x) => x.d))].slice(0, limite);
};

/** Au-delà, deux documents n'ont en général rien à voir. À ajuster à l'usage. */
const DISTANCE_PROCHE = 0.45;
/** Documents du même espace dont le titre et la description ressemblent à ceux de `id`. */
export const proches = (b: Base, id: number, limite = 3): number[] => {
  // Le premier passage d'un document porte son titre et sa description.
  const v = b.un<{ v: Uint8Array }>('SELECT v FROM sens WHERE id = (SELECT min(id) FROM passage WHERE document_id = ?)', id)?.v;
  if (!v) return []; // pas encore indexé
  return b.tous<{ d: number }>('SELECT p.document_id d FROM (SELECT id, distance FROM sens WHERE v MATCH ?1 AND k = ?2 AND id IN (SELECT min(p.id) FROM passage p JOIN document d ON d.id = p.document_id WHERE d.id <> ?3 AND d.espace_id = (SELECT espace_id FROM document WHERE id = ?3) GROUP BY d.id)) s JOIN passage p ON p.id = s.id WHERE s.distance < ?4 ORDER BY s.distance', v, limite, id, DISTANCE_PROCHE).map((x) => x.d);
};

/** Mots exacts et sens, fusionnés. Si le moteur ne répond pas vite, la recherche par mots suffit. `espaces` : numéros en JSON, null pour tous. */
export const chercher = async (b: Base, moteur: Moteur, q: string, { domaine = null as number | null, espaces = null as string | null, limite = 10, delaiMs = 4000 } = {}): Promise<{ sens: boolean; resultats: Trouve[] }> => {
  const filtre = 'SELECT p.id FROM passage p JOIN document d ON d.id = p.document_id WHERE d.etat <> \'en_cours\' AND (?1 IS NULL OR d.domaine_id = ?1) AND (?3 IS NULL OR d.espace_id IN (SELECT value FROM json_each(?3)))';
  const fts = requeteFts(q);
  const parMots = fts ? b.tous<{ id: number }>(`SELECT rowid id FROM mots WHERE mots MATCH ?2 AND rowid IN (${filtre}) ORDER BY bm25(mots) LIMIT 50`, domaine, fts, espaces).map((l) => l.id) : [];

  const vecteur = await Promise.race([moteur.vectoriser([question(q)]).then((r) => r.vecteurs[0] ?? null, () => null), attendre(delaiMs, null, { ref: false })]);
  const parSens = vecteur ? b.tous<{ id: number }>(`SELECT id FROM sens WHERE v MATCH ?2 AND k = 50 AND id IN (${filtre}) ORDER BY distance`, domaine, octets(vecteur), espaces).map((l) => l.id) : [];

  // Un seul résultat par document, avec son meilleur passage.
  const resultats = new Map<number, Trouve>();
  for (const id of fusionner([parMots, parSens])) {
    if (resultats.size >= limite) break;
    const p = b.un<Trouve>('SELECT document_id document, page, texte extrait FROM passage WHERE id = ?', id);
    if (p && !resultats.has(p.document)) resultats.set(p.document, p);
  }
  return { sens: vecteur !== null, resultats: [...resultats.values()] };
};

/** La ligne du passage qui ressemble le plus à la recherche. */
export const extrait = (passage: string, q: string): string => {
  const simple = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const mots = (simple(q).match(/[\p{L}\p{N}]+/gu) ?? []).filter((m) => m.length > 2 || /\d/.test(m));
  const lignes = passage.split('\n').map((l) => l.replace(/[*_#|`]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));
  const note = (l: string) => mots.filter((m) => simple(l).includes(m)).length;
  const ligne = lignes.reduce((a, l) => (note(l) > note(a) ? l : a), lignes[0] ?? '');
  const debut = Math.max(0, Math.min(...mots.map((m) => simple(ligne).indexOf(m)).filter((i) => i >= 0), Infinity) - 40);
  return couper(Number.isFinite(debut) && debut > 0 ? `…${ligne.slice(debut)}` : ligne, 140);
};
