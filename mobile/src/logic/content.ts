import type { PhrasingContent, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

export type Segment = { t: string; bold?: true; italic?: true; struck?: true; highlighted?: true };
/** The Markdown of a page, flattened: simple lines to show with native components. */
export type Block =
  | { kind: 'title'; level: number; segments: Segment[] }
  | { kind: 'text'; segments: Segment[]; bullet?: string; indent: number }
  | { kind: 'table'; rows: Segment[][][] }
  | { kind: 'rule' };

const flatten = (nodes: PhrasingContent[], style: Omit<Segment, 't'> = {}): Segment[] => nodes.flatMap((n): Segment[] => {
  switch (n.type) {
    case 'text': case 'inlineCode': case 'html': return [{ t: n.value.replace(/<br\s*\/?>/gi, '\n'), ...style }];
    case 'break': return [{ t: '\n', ...style }];
    case 'strong': return flatten(n.children, { ...style, bold: true });
    case 'emphasis': return flatten(n.children, { ...style, italic: true });
    case 'delete': return flatten(n.children, { ...style, struck: true });
    case 'link': case 'linkReference': return flatten(n.children, style);
    case 'image': case 'imageReference': return n.alt ? [{ t: n.alt, ...style }] : [];
    default: return [];
  }
});
const read = (nodes: RootContent[], indent = 0, bullet?: string): Block[] => nodes.flatMap((n, i): Block[] => {
  const p = i === 0 && bullet ? { bullet } : {};
  switch (n.type) {
    case 'heading': return [{ kind: 'title', level: n.depth, segments: flatten(n.children) }];
    case 'paragraph': return [{ kind: 'text', indent, ...p, segments: flatten(n.children) }];
    case 'code': case 'html': return [{ kind: 'text', indent, ...p, segments: [{ t: n.value }] }];
    case 'blockquote': return read(n.children, indent + 1);
    case 'list': return n.children.flatMap((e, j) => read(e.children, indent + 1, n.ordered ? `${(n.start ?? 1) + j}.` : e.checked === true ? '☑' : e.checked === false ? '☐' : '•'));
    case 'table': return [{ kind: 'table', rows: n.children.map((l) => l.children.map((c) => flatten(c.children))) }];
    case 'thematicBreak': return [{ kind: 'rule' }];
    default: return [];
  }
});

const compact = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/[\s*_#|\\]/g, '');
/** Marks the quote in a run of segments, regardless of spaces and bold text. Returns null if it is not there. */
const highlight = (segments: Segment[], wanted: string): Segment[] | null => {
  let whole = '';
  const places: [number, number][] = [];
  segments.forEach((s, i) => { for (let j = 0; j < s.t.length; j++) for (const c of compact(s.t[j]!)) { whole += c; places.push([i, j]); } });
  const start = wanted ? whole.indexOf(wanted) : -1;
  if (start < 0) return null;
  const [a, ai] = places[start]!, [z, zi] = places[start + wanted.length - 1]!;
  return segments.flatMap((s, i): Segment[] => {
    if (i < a || i > z) return [s];
    const from = i === a ? ai : 0, until = i === z ? zi + 1 : s.t.length;
    return [{ ...s, t: s.t.slice(0, from) }, { ...s, t: s.t.slice(from, until), highlighted: true as const }, { ...s, t: s.t.slice(until) }].filter((x) => x.t);
  });
};

/** Returns the blocks, and the index of the first one that contains the quote (-1 if none does). */
export const parseContent = (markdown: string, quote?: string | null): { blocks: Block[]; target: number } => {
  let blocks: Block[];
  try { blocks = read(fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children); } catch { blocks = [{ kind: 'text', indent: 0, segments: [{ t: markdown }] }]; }
  const wanted = compact(quote ?? ''), replace = (i: number, fresh: Block) => blocks.map((b, j) => (j === i ? fresh : b));
  if (!wanted) return { blocks, target: -1 };
  for (const [i, b] of blocks.entries()) {
    if (b.kind === 'rule') continue;
    if (b.kind === 'table') {
      const l = b.rows.findIndex((x) => compact(x.flat().map((s) => s.t).join('')).includes(wanted));
      if (l < 0) continue;
      const rows = b.rows.map((x, j) => (j === l ? x.map((c) => highlight(c, wanted) ?? (x.some((d) => highlight(d, wanted)) ? c : c.map((s) => ({ ...s, highlighted: true as const })))) : x));
      return { blocks: replace(i, { ...b, rows }), target: i };
    }
    const segments = highlight(b.segments, wanted);
    if (segments) return { blocks: replace(i, { ...b, segments }), target: i };
  }
  return { blocks, target: -1 };
};
