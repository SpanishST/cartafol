const compact = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[\s*_#|\\]/g, '');

/** Retrouve des citations dans un contenu affiché, sans tenir compte des espaces ni de la mise en forme. */
export const reperer = (racine: HTMLElement, citations: string[]): Range[] => {
  const nœuds = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT), places: { n: Text; i: number }[] = [];
  let tout = '';
  for (let n = nœuds.nextNode() as Text | null; n; n = nœuds.nextNode() as Text | null) for (let i = 0; i < n.data.length; i++) for (const c of compact(n.data[i]!)) { tout += c; places.push({ n, i }); }
  return citations.flatMap((c) => {
    const cherche = compact(c), debut = cherche ? tout.indexOf(cherche) : -1;
    if (debut < 0) return [];
    const a = places[debut]!, z = places[debut + cherche.length - 1]!, r = document.createRange();
    r.setStart(a.n, a.i); r.setEnd(z.n, z.i + 1);
    return [r];
  });
};
/** Colorie sans toucher au contenu. Sans effet dans un navigateur trop ancien. */
export const surligner = (nom: string, plages: Range[]) => { if (typeof Highlight === 'undefined') return; if (plages.length) CSS.highlights.set(nom, new Highlight(...plages)); else CSS.highlights.delete(nom); };
