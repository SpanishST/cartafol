const compact = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[\s*_#|\\]/g, '');

/** Finds quotes in displayed content, regardless of spaces and formatting. */
export const locate = (root: HTMLElement, quotes: string[]): Range[] => {
  const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), places: { n: Text; i: number }[] = [];
  let whole = '';
  for (let n = nodes.nextNode() as Text | null; n; n = nodes.nextNode() as Text | null) for (let i = 0; i < n.data.length; i++) for (const c of compact(n.data[i]!)) { whole += c; places.push({ n, i }); }
  return quotes.flatMap((c) => {
    const wanted = compact(c), start = wanted ? whole.indexOf(wanted) : -1;
    if (start < 0) return [];
    const a = places[start]!, z = places[start + wanted.length - 1]!, r = document.createRange();
    r.setStart(a.n, a.i); r.setEnd(z.n, z.i + 1);
    return [r];
  });
};
/** Colours without touching the content. No effect in a browser that is too old. */
export const paint = (name: string, ranges: Range[]) => { if (typeof Highlight === 'undefined') return; if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges)); else CSS.highlights.delete(name); };
