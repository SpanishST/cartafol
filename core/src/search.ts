export type Passage = { page: number; texte: string };

const TAILLE = 1600; // environ 400 tokens en français

/** Passages d'une même page, coupés entre deux lignes. La description forme un passage de plus, rattaché à la page 1. */
export const decouper = (titre: string, description: string, pages: string[]): Passage[] => {
  const passages: Passage[] = [{ page: 1, texte: `${titre}\n${description}`.trim() }];
  pages.forEach((contenu, i) => {
    let courant = '';
    const vider = () => { if (courant.trim()) passages.push({ page: i + 1, texte: courant.trim() }); courant = ''; };
    for (const ligne of contenu.split('\n')) {
      for (let j = 0; j < Math.max(1, ligne.length); j += TAILLE) {
        const bout = ligne.slice(j, j + TAILLE);
        if (courant.length + bout.length > TAILLE) vider();
        courant += bout + '\n';
      }
    }
    vider();
  });
  return passages;
};

/** Transforme une recherche libre en requête FTS5 sans risque de syntaxe. */
export const requeteFts = (q: string): string =>
  (q.match(/[\p{L}\p{N}]+/gu) ?? []).filter((m) => m.length > 2 || /\d/.test(m)).map((m) => `"${m}"`).join(' OR ');

/** Reciprocal rank fusion : chaque identifiant garde son meilleur rang dans chaque liste. */
export const fusionner = <T>(listes: T[][], k = 60): T[] => {
  const scores = new Map<T, number>();
  for (const l of listes) [...new Set(l)].forEach((d, i) => scores.set(d, (scores.get(d) ?? 0) + 1 / (k + i + 1)));
  return [...scores].sort((a, b) => b[1] - a[1]).map(([d]) => d);
};

/** Qwen3 Embedding attend une consigne devant les questions, pas devant les documents. */
export const question = (q: string) => `Instruct: Given a search query, retrieve the personal documents that answer it\nQuery: ${q}`;

export const octets = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

export const TABLES_INDEX = (dimensions: number) => `
  CREATE VIRTUAL TABLE IF NOT EXISTS mots USING fts5(texte, tokenize = 'unicode61 remove_diacritics 2');
  CREATE VIRTUAL TABLE IF NOT EXISTS sens USING vec0(id INTEGER PRIMARY KEY, v FLOAT[${dimensions}] distance_metric=cosine);`;
