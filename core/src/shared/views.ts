/** The ways to show the documents: names only, a small image with the description, or large images side by side. */
export const VIEWS = ['list', 'preview', 'grid'] as const;
export type ListView = (typeof VIEWS)[number];
export const isView = (v: unknown): v is ListView => VIEWS.some((x) => x === v);

/** The documents arrive by this many as the reader goes down the list. */
export const BATCH = 50;
type Batch<T> = { total: number; documents: T[] };
/** Where the next batch starts, or undefined when everything is there. */
export const nextOffset = (last: Batch<unknown>, all: readonly Batch<unknown>[]) => (all.length * BATCH < last.total ? all.length * BATCH : undefined);
/** The batches as a single list. A document added meanwhile pushes the others down: one of them can then come twice. */
export const gather = <T extends { id: number }>(all: readonly Batch<T>[]): T[] => [...new Map(all.flatMap((b) => b.documents).map((d) => [d.id, d])).values()];
