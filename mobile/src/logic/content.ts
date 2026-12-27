import type { PhrasingContent, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

export type Segment = { t: string; gras?: true; italique?: true; barre?: true; marque?: true };
/** Le Markdown d'une page, mis à plat : des lignes simples à afficher avec des composants natifs. */
export type Bloc =
  | { sorte: 'titre'; niveau: number; segments: Segment[] }
  | { sorte: 'texte'; segments: Segment[]; puce?: string; retrait: number }
  | { sorte: 'tableau'; lignes: Segment[][][] }
  | { sorte: 'trait' };

const aplatir = (noeuds: PhrasingContent[], style: Omit<Segment, 't'> = {}): Segment[] => noeuds.flatMap((n): Segment[] => {
  switch (n.type) {
    case 'text': case 'inlineCode': case 'html': return [{ t: n.value.replace(/<br\s*\/?>/gi, '\n'), ...style }];
    case 'break': return [{ t: '\n', ...style }];
    case 'strong': return aplatir(n.children, { ...style, gras: true });
    case 'emphasis': return aplatir(n.children, { ...style, italique: true });
    case 'delete': return aplatir(n.children, { ...style, barre: true });
    case 'link': case 'linkReference': return aplatir(n.children, style);
    case 'image': case 'imageReference': return n.alt ? [{ t: n.alt, ...style }] : [];
    default: return [];
  }
});
const lire = (noeuds: RootContent[], retrait = 0, puce?: string): Bloc[] => noeuds.flatMap((n, i): Bloc[] => {
  const p = i === 0 && puce ? { puce } : {};
  switch (n.type) {
    case 'heading': return [{ sorte: 'titre', niveau: n.depth, segments: aplatir(n.children) }];
    case 'paragraph': return [{ sorte: 'texte', retrait, ...p, segments: aplatir(n.children) }];
    case 'code': case 'html': return [{ sorte: 'texte', retrait, ...p, segments: [{ t: n.value }] }];
    case 'blockquote': return lire(n.children, retrait + 1);
    case 'list': return n.children.flatMap((e, j) => lire(e.children, retrait + 1, n.ordered ? `${(n.start ?? 1) + j}.` : e.checked === true ? '☑' : e.checked === false ? '☐' : '•'));
    case 'table': return [{ sorte: 'tableau', lignes: n.children.map((l) => l.children.map((c) => aplatir(c.children))) }];
    case 'thematicBreak': return [{ sorte: 'trait' }];
    default: return [];
  }
});

const compact = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[\s*_#|\\]/g, '');
/** Marque la citation dans une suite de segments, sans tenir compte des espaces ni du gras. Rend null si elle n'y est pas. */
const marquer = (segments: Segment[], cherche: string): Segment[] | null => {
  let tout = '';
  const places: [number, number][] = [];
  segments.forEach((s, i) => { for (let j = 0; j < s.t.length; j++) for (const c of compact(s.t[j]!)) { tout += c; places.push([i, j]); } });
  const debut = cherche ? tout.indexOf(cherche) : -1;
  if (debut < 0) return null;
  const [a, ai] = places[debut]!, [z, zi] = places[debut + cherche.length - 1]!;
  return segments.flatMap((s, i): Segment[] => {
    if (i < a || i > z) return [s];
    const de = i === a ? ai : 0, jusqua = i === z ? zi + 1 : s.t.length;
    return [{ ...s, t: s.t.slice(0, de) }, { ...s, t: s.t.slice(de, jusqua), marque: true as const }, { ...s, t: s.t.slice(jusqua) }].filter((x) => x.t);
  });
};

/** Rend les blocs, et le rang du premier qui contient la citation (-1 si aucun). */
export const lireContenu = (markdown: string, citation?: string | null): { blocs: Bloc[]; vise: number } => {
  let blocs: Bloc[];
  try { blocs = lire(fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children); } catch { blocs = [{ sorte: 'texte', retrait: 0, segments: [{ t: markdown }] }]; }
  const cherche = compact(citation ?? ''), remplacer = (i: number, neuf: Bloc) => blocs.map((b, j) => (j === i ? neuf : b));
  if (!cherche) return { blocs, vise: -1 };
  for (const [i, b] of blocs.entries()) {
    if (b.sorte === 'trait') continue;
    if (b.sorte === 'tableau') {
      const l = b.lignes.findIndex((x) => compact(x.flat().map((s) => s.t).join('')).includes(cherche));
      if (l < 0) continue;
      const lignes = b.lignes.map((x, j) => (j === l ? x.map((c) => marquer(c, cherche) ?? (x.some((d) => marquer(d, cherche)) ? c : c.map((s) => ({ ...s, marque: true as const })))) : x));
      return { blocs: remplacer(i, { ...b, lignes }), vise: i };
    }
    const segments = marquer(b.segments, cherche);
    if (segments) return { blocs: remplacer(i, { ...b, segments }), vise: i };
  }
  return { blocs, vise: -1 };
};
