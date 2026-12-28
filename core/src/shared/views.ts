/** The ways to show the documents: names only, a small image with the description, or large images side by side. */
export const VIEWS = ['list', 'preview', 'grid'] as const;
export type ListView = (typeof VIEWS)[number];
export const isView = (v: unknown): v is ListView => VIEWS.some((x) => x === v);
