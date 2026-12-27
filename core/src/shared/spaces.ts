/**
 * Choix des espaces où chercher. Aucun choisi veut dire tous.
 * Avec deux espaces, toucher l'autre bascule vers lui : les deux ensemble reviendraient à tous.
 */
export const basculerEspace = (choisis: readonly number[], id: number, tous: readonly number[]): number[] => {
  if (choisis.includes(id)) return choisis.filter((x) => x !== id);
  if (tous.length === 2) return [id];
  const n = tous.filter((x) => x === id || choisis.includes(x));
  return n.length === tous.length ? [] : n;
};
/** Garde ceux qui existent encore, dans l'ordre d'affichage. */
export const espacesValides = (choisis: readonly number[], tous: readonly number[]) => tous.filter((x) => choisis.includes(x));
