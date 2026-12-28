import type { Space } from '../../../core/src/shared/contract.ts';

/** The space to suggest: the first candidate that still exists, otherwise the default one. Null if there is nothing to choose. */
export const chosenSpace = (spaces: readonly Space[], ...candidates: (number | null | undefined)[]): number | null => {
  if (spaces.length < 2) return null;
  return candidates.find((c) => spaces.some((e) => e.id === c)) ?? spaces.find((e) => e.built_in)?.id ?? null;
};
