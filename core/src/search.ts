export type Passage = { page: number; text: string };

const SIZE = 1600; // about 400 tokens

/** Passages of a single page, cut between two lines. The description makes one more passage, attached to page 1. */
export const splitText = (title: string, description: string, pages: string[]): Passage[] => {
  const passages: Passage[] = [{ page: 1, text: `${title}\n${description}`.trim() }];
  pages.forEach((content, i) => {
    let current = '';
    const flush = () => { if (current.trim()) passages.push({ page: i + 1, text: current.trim() }); current = ''; };
    for (const line of content.split('\n')) {
      for (let j = 0; j < Math.max(1, line.length); j += SIZE) {
        const piece = line.slice(j, j + SIZE);
        if (current.length + piece.length > SIZE) flush();
        current += piece + '\n';
      }
    }
    flush();
  });
  return passages;
};

/** Turns free text into an FTS5 query with no risk of syntax errors. */
export const ftsQuery = (q: string): string =>
  (q.match(/[\p{L}\p{N}]+/gu) ?? []).filter((m) => m.length > 2 || /\d/.test(m)).map((m) => `"${m}"`).join(' OR ');

/** Reciprocal rank fusion: each id keeps its best rank in each list. */
export const fuse = <T>(lists: T[][], k = 60): T[] => {
  const scores = new Map<T, number>();
  for (const l of lists) [...new Set(l)].forEach((d, i) => scores.set(d, (scores.get(d) ?? 0) + 1 / (k + i + 1)));
  return [...scores].sort((a, b) => b[1] - a[1]).map(([d]) => d);
};

/** Qwen3 Embedding expects an instruction before questions, not before documents. */
export const instructQuery = (q: string) => `Instruct: Given a search query, retrieve the personal documents that answer it\nQuery: ${q}`;

export const toBytes = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

export const INDEX_TABLES = (dimensions: number) => `
  CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(text, tokenize = 'unicode61 remove_diacritics 2');
  CREATE VIRTUAL TABLE IF NOT EXISTS meaning USING vec0(id INTEGER PRIMARY KEY, v FLOAT[${dimensions}] distance_metric=cosine);`;
