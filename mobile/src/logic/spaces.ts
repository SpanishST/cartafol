import type { Espace } from '../../../core/src/shared/contract.ts';

/** L'espace à proposer : le premier candidat qui existe encore, sinon celui par défaut. Null s'il n'y a rien à choisir. */
export const espaceChoisi = (espaces: readonly Espace[], ...candidats: (number | null | undefined)[]): number | null => {
  if (espaces.length < 2) return null;
  return candidats.find((c) => espaces.some((e) => e.id === c)) ?? espaces.find((e) => e.protege)?.id ?? null;
};
