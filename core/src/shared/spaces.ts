/**
 * Choice of the spaces to search. None chosen means all.
 * With two spaces, tapping the other one switches to it: both together would mean all.
 */
export const toggleSpace = (chosen: readonly number[], id: number, all: readonly number[]): number[] => {
  if (chosen.includes(id)) return chosen.filter((x) => x !== id);
  if (all.length === 2) return [id];
  const n = all.filter((x) => x === id || chosen.includes(x));
  return n.length === all.length ? [] : n;
};
/** Keeps those that still exist, in display order. */
export const validSpaces = (chosen: readonly number[], all: readonly number[]) => all.filter((x) => chosen.includes(x));
