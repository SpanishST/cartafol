import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { call, read, type Upload, type Summary } from './api.ts';
import { Notice, AddButton, spacesIn, SpaceFilter, Icon, messageOf, useToast, usePage, Thumbnail } from './common.tsx';
import { useCategories } from './categories.tsx';
import { rich, t } from './i18n.tsx';
import { formatDay, highlight, describeReason, typeset } from '../../core/src/shared/text.ts';

const BATCH = 50;

/** The filters of an address, without the empty ones. */
const filters = (category: string | null, spaces: string) => ({ ...(category ? { category } : {}), ...(spaces ? { spaces } : {}) });

const SearchBar = ({ start = '', category = null, spaces, withAdd = true }: { start?: string; category?: string | null; spaces: string; withAdd?: boolean }) => {
  const [q, setQ] = useState(start), [, go] = useLocation();
  const search = (e: FormEvent) => { e.preventDefault(); if (q.trim()) go(`/search?${new URLSearchParams({ q: q.trim(), ...filters(category, spaces) })}`); };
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

export const Documents = () => {
  const address = useSearch(), category = new URLSearchParams(address).get('category'), chosen = spacesIn(address), spaces = chosen.join(), [, go] = useLocation();
  usePage(category ?? t('Documents'));
  const toSpaces = (n: number[]) => { const p = new URLSearchParams(filters(category, n.join())).toString(); go(p ? `/?${p}` : '/', { replace: true }); };
  // The list stays on screen when the space changes, not when the category changes.
  const list = useInfiniteQuery({ queryKey: ['documents', 'list', category, spaces], initialPageParam: 0, queryFn: ({ pageParam }) => call<{ total: number; documents: Summary[] }>('GET', `/api/documents?${new URLSearchParams({ limit: String(BATCH), offset: String(pageParam), ...filters(category, spaces) })}`), getNextPageParam: (d, p) => (p.length * BATCH < d.total ? p.length * BATCH : undefined), placeholderData: (d, q) => (q?.queryKey[2] === category ? d : undefined) });
  const doubts = useQuery({ queryKey: ['documents', 'doubts', spaces], queryFn: read<{ total: number; documents: Summary[] }>(`/api/documents?${new URLSearchParams({ status: 'to_review', limit: '4', ...filters(null, spaces) })}`), enabled: !category });
  const status = useQuery({ queryKey: ['status'], queryFn: read<{ key_present: boolean }>('/api/status') });
  const uploads = useQuery({ queryKey: ['uploads'], queryFn: read<Upload[]>('/api/uploads') });
  const documents = list.data?.pages.flatMap((p) => p.documents), total = list.data?.pages[0]?.total ?? 0;
  return <>
    <SearchBar key={category} category={category} spaces={spaces} />
    <SpaceFilter chosen={chosen} change={toSpaces} />
    {status.data?.key_present === false && <Notice tone="info"><span>{rich(t('The key for the model that will read your documents is missing. <a>Enter it now</a>'), { a: (x) => <Link href="/engine">{x}</Link> })}</span></Notice>}
    <InProgress />
    {!category && !!doubts.data?.total && <section aria-labelledby="t-doubts"><div className="row between"><h2 id="t-doubts">{t('One document to review|{n} documents to review', { n: doubts.data.total })}</h2>{doubts.data.total > 4 && <Link href="/review">{t('Review all')}</Link>}</div>
      <div className="doubts">{doubts.data.documents.map((d) => <Link key={d.id} href={`/documents/${d.id}?check`} className="card item"><Thumbnail page={d.first_page} /><span className="stack tight"><strong>{d.title}</strong><span><mark>{describeReason(d.reasons[0] ?? '')}</mark></span></span></Link>)}</div></section>}
    <section aria-labelledby="t-all"><h1 id="t-all" className="medium">{category ?? t('All documents')}</h1>
      {list.error && <Notice>{messageOf(list.error)}</Notice>}
      {documents && !documents.length && (category || spaces || !uploads.data?.length) && <div className="card empty"><p>{spaces ? t('No documents here yet.') : category ? t('No documents in this category yet.') : t('No documents yet. Add a photo or a PDF, or drop your files anywhere on this page.')}</p>{category || spaces ? <Link href="/">{t('See all documents')}</Link> : <AddButton className="filled" />}</div>}
      {!!documents?.length && <div className="table"><table className="docs"><thead><tr><th scope="col">{t('Document')}</th><th scope="col">{t('Sender')}</th><th scope="col">{t('Category')}</th><th scope="col">{t('Date')}</th><th scope="col" className="right">{t('Amount')}</th></tr></thead>
        <tbody>{documents.map((d) => <tr key={d.id} onClick={(e) => { if (!(e.target as HTMLElement).closest('a') && !getSelection()?.toString()) go(`/documents/${d.id}`); }}>
          <th scope="row"><Link href={`/documents/${d.id}`}>{d.title}</Link></th><td data-empty={!d.sender || undefined}>{d.sender}</td><td>{[d.category, d.space].filter(Boolean).join(', ')}</td><td data-empty={!d.date || undefined}>{d.date && formatDay(d.date)}</td><td className="right" data-empty={!d.amount || undefined}>{d.amount}</td></tr>)}</tbody></table></div>}
      {list.hasNextPage && <button type="button" className="button outline more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('See more ({n} document)|See more ({n} documents)', { n: total - documents!.length })}</button>}
    </section></>;
};

export const Search = () => {
  const address = useSearch(), chosen = spacesIn(address), spaces = chosen.join(), [, go] = useLocation();
  const p = new URLSearchParams(address), q = p.get('q') ?? '', category = p.get('category');
  usePage(q || t('Search##title'));
  const r = useQuery({ queryKey: ['search', q, category, spaces], enabled: !!q, placeholderData: keepPreviousData, queryFn: read<{ by_meaning: boolean; results: { page: number; excerpt: string; document: Summary }[] }>(`/api/search?${new URLSearchParams({ q, limit: '20', ...filters(category, spaces) })}`) });
  const categories = useCategories(spaces);
  const link = (d: string | null, e = spaces) => `/search?${new URLSearchParams({ q, ...filters(d, e) })}`;
  const n = r.data?.results.length ?? 0;
  return <>
    <SearchBar key={q} start={q} category={category} spaces={spaces} withAdd={false} />
    <SpaceFilter chosen={chosen} change={(n) => go(link(category, n.join()), { replace: true })} />
    <nav aria-label={t('Filter by category')} className="filters"><Link href={link(null)} replace aria-current={!category ? 'true' : undefined}>{t('All categories')}</Link>{categories.data?.filter((d) => d.documents || d.name === category).map((d) => <Link key={d.id} replace href={link(d.name)} aria-current={category === d.name ? 'true' : undefined}>{d.name}</Link>)}</nav>
    <h1 className="medium" aria-live="polite">{!q ? t('What are you looking for?') : r.error ? t('The search failed') : !r.data ? t('Searching…') : n ? (category ? t('{n} document in {category}|{n} documents in {category}', { n, category }) : t('{n} document|{n} documents', { n })) : t('No documents found')}</h1>
    {r.error && <Notice>{messageOf(r.error)}</Notice>}
    {r.data && !r.data.by_meaning && <Notice tone="info">{t('Exact word search only: the search model is not answering.')}</Notice>}
    {r.data && !n && <p>{spaces ? rich(t('Try other words, or <a>search everywhere</a>.'), { a: (x) => <Link href={link(null, '')}>{x}</Link> }) : category ? rich(t('Try other words, or <a>search in all categories</a>.'), { a: (x) => <Link href={link(null)}>{x}</Link> }) : t('Try other words.')}</p>}
    <ul className={`results ${r.isPlaceholderData ? 'stale' : ''}`}>{r.data?.results.map(({ document: d, page, excerpt }) => <li key={d.id}><Link href={`/documents/${d.id}?page=${page}`} className="card item"><Thumbnail page={d.first_page} size="medium" /><span className="stack tight"><strong className="big">{d.title}</strong><span className="muted">{[d.sender, d.category, d.space, d.date && formatDay(d.date)].filter(Boolean).join(', ')}</span><span className="excerpt">{rich(t('Page {page}: “<e>excerpt</e>”', { page }), { e: () => highlight(excerpt, q).map((x, i) => (x.m ? <mark key={i}>{x.t}</mark> : x.t)) })}</span></span></Link></li>)}</ul></>;
};
