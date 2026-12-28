import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { call, read, type Upload, type Summary } from './api.ts';
import { Notice, AddButton, spacesIn, SpaceFilter, Icon, messageOf, useToast, usePage, Thumbnail } from './common.tsx';
import { useCategories } from './categories.tsx';
import { rich, t } from './i18n.tsx';
import { DocumentList, useView, ViewChoice } from './views.tsx';
import { formatDay, highlight, describeReason, nameContains, namesOf, typeset } from '../../core/src/shared/text.ts';
import { BATCH, gather, nextOffset } from '../../core/src/shared/views.ts';

/** The parameters of an address with its filters: one "category" for each chosen category, and "spaces" if some are chosen. */
const params = (base: Record<string, string>, categories: string[], spaces: string) => new URLSearchParams([...Object.entries(base), ...categories.map((c) => ['category', c]), ...(spaces ? [['spaces', spaces]] : [])]).toString();

/** From this many categories, a field finds one by its name. */
const MANY = 8;
/** One button that opens the list to tick: there can be thirty categories. Those without any document stay out. */
const CategoryFilter = ({ chosen, spaces, change }: { chosen: string[]; spaces: number[]; change: (c: string[]) => void }) => {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(''), box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const all = useCategories(spaces.join()).data?.filter((d) => d.documents || chosen.includes(d.name)) ?? [], shown = all.filter((d) => nameContains(d.name, typed));
  useEffect(() => {
    if (!open) return;
    const leave = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, on = ['pointerdown', 'focusin'];
    for (const x of on) document.addEventListener(x, leave);
    return () => { for (const x of on) document.removeEventListener(x, leave); };
  }, [open]);
  if (!all.length) return null;
  return <div ref={box} role="group" aria-label={t('Filter by category')} className="picker" onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); button.current?.focus(); } }}>
    <button ref={button} type="button" className={chosen.length ? 'chosen' : ''} aria-expanded={open} onClick={() => { setTyped(''); setOpen(!open); }}><span>{namesOf(chosen) || t('All categories')}</span><Icon name="next" size={16} /></button>
    {open && <div className="options">
      {all.length >= MANY && <input type="search" aria-label={t('Find a category')} placeholder={t('Find a category')} value={typed} onChange={(e) => setTyped(e.target.value)} />}
      <ul>{!typed.trim() && <li><label><input type="checkbox" checked={!chosen.length} onChange={() => change([])} /><span>{t('All categories')}</span></label></li>}
        {shown.map((d) => <li key={d.id}><label><input type="checkbox" checked={chosen.includes(d.name)} onChange={() => change(chosen.includes(d.name) ? chosen.filter((c) => c !== d.name) : [...chosen, d.name])} /><span>{d.name}</span><span className="muted">{d.documents}</span></label></li>)}</ul>
      {!shown.length && <p className="muted">{t('No category has this name.')}</p>}</div>}</div>;
};
/** The spaces and the categories to look in, several of each if needed. */
const Filters = ({ categories, spaces, change }: { categories: string[]; spaces: number[]; change: (categories: string[], spaces: number[]) => void }) =>
  <div className="filter-bar"><SpaceFilter chosen={spaces} change={(n) => change(categories, n)} /><CategoryFilter chosen={categories} spaces={spaces} change={(c) => change(c, spaces)} /></div>;

const SearchBar = ({ start = '', categories, spaces, withAdd = true }: { start?: string; categories: string[]; spaces: string; withAdd?: boolean }) => {
  const [q, setQ] = useState(start), [, go] = useLocation();
  const search = (e: FormEvent) => { e.preventDefault(); if (q.trim()) go(`/search?${params({ q: q.trim() }, categories, spaces)}`); };
  return <div className="search"><form role="search" onSubmit={search}>
    <div className="search-box"><Icon name="search" size={22} /><input type="search" aria-label={t('Search')} placeholder={t('Describe what you are looking for, or type an exact word')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <button className="button filled top">{t('Search')}</button></form>{withAdd && <AddButton />}</div>;
};

const InProgress = () => {
  const client = useQueryClient(), toast = useToast(), { data } = useQuery({ queryKey: ['uploads'], queryFn: read<Upload[]>('/api/uploads') });
  if (!data?.length) return null;
  const act = async (method: string, url: string) => { try { await call(method, url); } catch (e) { toast({ text: messageOf(e), error: true }); } void client.invalidateQueries({ queryKey: ['uploads'] }); };
  return <section aria-labelledby="t-reading"><h2 id="t-reading">{t('Being read')}</h2><ul className="uploads">{data.map((e) => {
    const name = e.names.length > 1 ? t('{name} and {n} more|{name} and {n} more', { name: e.names[0]!, n: e.names.length - 1 }) : e.names[0], done = e.pages ? e.pages_read / e.pages : 0;
    return <li key={e.id} className="card"><div className="grow"><strong>{name}</strong>
      {e.status === 'failed' ? <span className="error">{typeset(e.error ?? '')}</span> : e.waiting_reason ? <span>{t('Received. Reading is on hold and will resume by itself: {reason}', { reason: e.waiting_reason })}</span>
        : <span className="muted">{!e.pages ? t('Preparing the pages') : done < 1 ? t('Reading, {n} page out of {total}|Reading, {n} pages out of {total}', { n: e.pages_read, total: e.pages }) : t('Filing')}</span>}
      {e.status !== 'failed' && !e.waiting_reason && <progress max={1} value={e.pages && done === 1 ? 0.95 : done * 0.9} aria-label={t('Reading {name}', { name: name ?? '' })} />}</div>
      {e.status === 'failed' && <div className="row"><button type="button" className="button outline" onClick={() => void act('POST', `/api/uploads/${e.id}/retry`)}>{t('Try again')}</button><button type="button" className="button plain" onClick={() => void act('DELETE', `/api/uploads/${e.id}`)}>{t('Delete')}</button></div>}
    </li>; })}</ul></section>;
};

/** Loads what follows a little before the reader gets there. The button stays for the keyboard, and to try again after a failure. */
const More = ({ n, busy, ready, load }: { n: number; busy: boolean; ready: boolean; load: () => void }) => {
  const button = useRef<HTMLButtonElement>(null), next = useRef(load);
  next.current = load;
  // Watched again after each batch: on a tall screen, one may not be enough.
  useEffect(() => {
    if (!ready) return;
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) next.current(); }, { rootMargin: '800px 0px' });
    o.observe(button.current!);
    return () => o.disconnect();
  }, [n, ready]);
  return <button ref={button} type="button" className="button outline more" disabled={busy} onClick={load}>{t('See more ({n} document)|See more ({n} documents)', { n })}</button>;
};

export const Documents = () => {
  const address = useSearch(), categories = new URLSearchParams(address).getAll('category'), category = namesOf(categories), chosen = spacesIn(address), spaces = chosen.join(), [, go] = useLocation();
  usePage(category || t('Documents'));
  const [view, setView] = useView();
  const filter = (c: string[], n: number[]) => { const p = params({}, c, n.join()); go(p ? `/?${p}` : '/', { replace: true }); };
  // The list stays on screen when the space changes, not when the category changes.
  const list = useInfiniteQuery({ queryKey: ['documents', 'list', categories.join('\n'), spaces], initialPageParam: 0, queryFn: ({ pageParam }) => call<{ total: number; documents: Summary[] }>('GET', `/api/documents?${params({ limit: String(BATCH), offset: String(pageParam) }, categories, spaces)}`), getNextPageParam: nextOffset, placeholderData: (d, q) => (q?.queryKey[2] === categories.join('\n') ? d : undefined) });
  const doubts = useQuery({ queryKey: ['documents', 'doubts', spaces], queryFn: read<{ total: number; documents: Summary[] }>(`/api/documents?${params({ status: 'to_review', limit: '4' }, [], spaces)}`), enabled: !category });
  const status = useQuery({ queryKey: ['status'], queryFn: read<{ key_present: boolean }>('/api/status') });
  const uploads = useQuery({ queryKey: ['uploads'], queryFn: read<Upload[]>('/api/uploads') });
  const documents = list.data && gather(list.data.pages), total = list.data?.pages.at(-1)?.total ?? 0, cut = list.isFetchNextPageError;
  return <>
    <SearchBar categories={categories} spaces={spaces} />
    <Filters categories={categories} spaces={chosen} change={filter} />
    {status.data?.key_present === false && <Notice tone="info"><span>{rich(t('The key for the model that will read your documents is missing. <a>Enter it now</a>'), { a: (x) => <Link href="/engine">{x}</Link> })}</span></Notice>}
    <InProgress />
    {!category && !!doubts.data?.total && <section aria-labelledby="t-doubts"><div className="row between"><h2 id="t-doubts">{t('One document to review|{n} documents to review', { n: doubts.data.total })}</h2>{doubts.data.total > 4 && <Link href="/review">{t('Review all')}</Link>}</div>
      <div className="doubts">{doubts.data.documents.map((d) => <Link key={d.id} href={`/documents/${d.id}?check`} className="card item"><Thumbnail page={d.first_page} /><span className="stack tight"><strong>{d.title}</strong><span><mark>{describeReason(d.reasons[0] ?? '')}</mark></span></span></Link>)}</div></section>}
    <section aria-labelledby="t-all"><div className="row between"><h1 id="t-all" className="medium">{category || t('All documents')}</h1>{!!documents?.length && <ViewChoice view={view} change={setView} />}</div>
      {list.error && !cut && <Notice>{messageOf(list.error)}</Notice>}
      {documents && !documents.length && (category || spaces || !uploads.data?.length) && <div className="card empty"><p>{spaces || categories.length > 1 ? t('No documents here yet.') : category ? t('No documents in this category yet.') : t('No documents yet. Add a photo or a PDF, or drop your files anywhere on this page.')}</p>{category || spaces ? <Link href="/">{t('See all documents')}</Link> : <AddButton className="filled" />}</div>}
      {!!documents?.length && <DocumentList documents={documents} view={view} />}
      {cut && <Notice>{messageOf(list.error)}</Notice>}
      {list.hasNextPage && <More n={total - documents!.length} busy={list.isFetchingNextPage} ready={!list.isFetching && !list.isPlaceholderData && !cut} load={() => void list.fetchNextPage()} />}
    </section></>;
};

export const Search = () => {
  const address = useSearch(), chosen = spacesIn(address), spaces = chosen.join(), [, go] = useLocation();
  const p = new URLSearchParams(address), q = p.get('q') ?? '', categories = p.getAll('category'), category = namesOf(categories);
  usePage(q || t('Search##title'));
  const r = useQuery({ queryKey: ['search', q, categories, spaces], enabled: !!q, placeholderData: keepPreviousData, queryFn: read<{ by_meaning: boolean; results: { page: number; excerpt: string; document: Summary }[] }>(`/api/search?${params({ q, limit: '20' }, categories, spaces)}`) });
  const link = (c: string[], e = spaces) => `/search?${params({ q }, c, e)}`;
  const n = r.data?.results.length ?? 0;
  return <>
    <SearchBar key={q} start={q} categories={categories} spaces={spaces} withAdd={false} />
    <Filters categories={categories} spaces={chosen} change={(c, n) => go(link(c, n.join()), { replace: true })} />
    <h1 className="medium" aria-live="polite">{!q ? t('What are you looking for?') : r.error ? t('The search failed') : !r.data ? t('Searching…') : n ? (category ? t('{n} document in {category}|{n} documents in {category}', { n, category }) : t('{n} document|{n} documents', { n })) : t('No documents found')}</h1>
    {r.error && <Notice>{messageOf(r.error)}</Notice>}
    {r.data && !r.data.by_meaning && <Notice tone="info">{t('Exact word search only: the search model is not answering.')}</Notice>}
    {r.data && !n && <p>{spaces ? rich(t('Try other words, or <a>search everywhere</a>.'), { a: (x) => <Link href={link([], '')}>{x}</Link> }) : category ? rich(t('Try other words, or <a>search in all categories</a>.'), { a: (x) => <Link href={link([])}>{x}</Link> }) : t('Try other words.')}</p>}
    <ul className={`results ${r.isPlaceholderData ? 'stale' : ''}`}>{r.data?.results.map(({ document: d, page, excerpt }) => <li key={d.id}><Link href={`/documents/${d.id}?page=${page}`} className="card item"><Thumbnail page={d.first_page} size="medium" /><span className="stack tight"><strong className="big">{d.title}</strong><span className="muted">{[d.sender, d.category, d.space, d.date && formatDay(d.date)].filter(Boolean).join(', ')}</span><span className="excerpt">{rich(t('Page {page}: “<e>excerpt</e>”', { page }), { e: () => highlight(excerpt, q).map((x, i) => (x.m ? <mark key={i}>{x.t}</mark> : x.t)) })}</span></span></Link></li>)}</ul></>;
};
