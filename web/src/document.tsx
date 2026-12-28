import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link, useLocation, useSearch } from 'wouter';
import { call, ApiError, read, type Field as StoredField, type Upload, type Details as Doc, type Change, type Question, type Summary } from './api.ts';
import { copyText, Notice, Dialog, Icon, messageOf, useToast, useSpaces, usePage, Thumbnail } from './common.tsx';
import { useCategories } from './categories.tsx';
import { locate, paint } from './highlight.ts';
import { t } from './i18n.tsx';
import { formatDay, parseAmount, capitalize, formatAmount, typeset } from '../../core/src/shared/text.ts';

type Correct = (m: Change, text?: string) => Promise<boolean>;

export const Details = ({ id }: { id: number }) => {
  const p = new URLSearchParams(useSearch()), check = p.has('check'), client = useQueryClient(), toast = useToast(), [, go] = useLocation();
  const { data: d, error } = useQuery({ queryKey: ['document', id], queryFn: read<Doc>(`/api/documents/${id}`), refetchInterval: (q) => (q.state.data?.status === 'reading' ? 1500 : false) });
  const categories = useCategories(), spaces = useSpaces();
  const rest = useQuery({ queryKey: ['documents', 'to_review'], queryFn: read<{ documents: Summary[] }>('/api/documents?status=to_review&limit=200') });
  const [page, setPage] = useState(Math.max(1, Number(p.get('page')) || 1)), [view, setView] = useState<'page' | 'content'>('page'), [target, setTarget] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'remove' | 'split' | null>(null);
  usePage(d?.title ?? t('Document'));
  if (error) return <div className="empty"><h1>{error instanceof ApiError && error.code === 404 ? t('This document no longer exists') : t('Document unavailable')}</h1><p>{typeset(messageOf(error))}</p><Link href="/" className="button outline">{t('See the documents')}</Link></div>;
  if (!d) return null;

  const refresh = (n: Doc) => { client.setQueryData(['document', id], n); for (const k of ['documents', 'categories', 'spaces', 'status', 'search', 'similar']) void client.invalidateQueries({ queryKey: [k], refetchType: 'all' }); };
  const correct: Correct = async (m, text = t('Corrected.')) => {
    try {
      const n = await call<Doc>('PATCH', `/api/documents/${id}`, m), last = n.corrections?.at(-1);
      refresh(n);
      if (n.corrections?.length === 1 && last) toast({ text, action: { label: t('Undo'), run: () => void call<Doc>('POST', `/api/corrections/${last}/undo`).then(refresh).catch((e) => toast({ text: messageOf(e), error: true })) } });
      return true;
    } catch (e) { toast({ text: messageOf(e), error: true }); return false; }
  };
  const show = (c: StoredField) => { if (c.page) setPage(Math.min(c.page, d.content.length)); setView('content'); setTarget(c.quote); };
  const others = rest.data?.documents.filter((x) => x.id !== id) ?? [], doubtful = rest.data && d.status === 'to_review';
  return <>
    <div className="row between"><Link href="/" className="back"><Icon name="back" />{t('All documents')}</Link>{check && doubtful && <span className="muted">{others.length ? t('{n} left to review', { n: others.length + 1 }) : t('Last one to review')}</span>}</div>
    <div className="details">
      <Viewer d={d} refresh={refresh} page={Math.min(page, d.content.length)} setPage={(n) => { setPage(n); setTarget(null); }} view={view} setView={setView} target={target} />
      <section aria-label={t('Information read')} className="facts">
        {d.status === 'reading' ? <><h1>{t('Filing in progress…')}</h1><p className="muted">{t('This page updates by itself.')}</p></> : <>
          <Heading title={d.title} correct={correct} />
          <div className="filing"><label htmlFor="category">{t('Filed in')}</label><select id="category" value={d.category ?? ''} onChange={(e) => void correct({ category: e.target.value }, t('Filed in {category}.', { category: e.target.value }))}>{categories.data?.map((x) => <option key={x.id}>{x.name}</option>) ?? <option>{d.category}</option>}</select>{d.space !== null && <span className="pair"><label htmlFor="space">{t('Space')}</label><select id="space" value={d.space_id} onChange={(e) => void correct({ space: Number(e.target.value) }, t('Moved to the space {space}.', { space: e.target.selectedOptions[0]!.text }))}>{spaces.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>) ?? <option value={d.space_id}>{d.space}</option>}</select></span>}</div>
          {d.description && <p>{typeset(d.description)}</p>}
          {d.question ? <Doubt key={`${d.question.kind}${d.question.field}`} q={d.question} id={id} correct={correct} refresh={refresh} /> : check && <div className="finished" role="status"><strong><Icon name="check" />{t('Document reviewed')}</strong>{others.length ? <Link href={`/documents/${others[0]!.id}?check`} className="button filled">{t('Next document')}</Link> : <Link href="/">{t('That was the last one, back to the documents')}</Link>}</div>}
          <div className="values">
            <Value label={t('Sender')} value={d.sender ?? ''} empty={t('Unknown')} save={(v) => correct({ sender: v })} />
            <Value label={t('Document date')} type="date" value={d.date ?? ''} empty={t('No date')} save={(v) => correct({ date: v || null })} />
            {d.fields.map((c) => <Value key={c.id} label={capitalize(c.key)} type={c.kind === 'date' ? 'date' : c.kind === 'amount' ? 'amount' : 'text'} quote={c.quote} value={c.value} doubt={!!c.problem} save={(v) => correct({ fields: [{ id: c.id, value: v }] })}
              source={c.quote && (c.problem === 'quote not found' ? <span>{t('Passage not found in the document')}</span> : <button type="button" className="source" onClick={() => show(c)} title={t('See this passage in the text')}>{t('Read on page {page}: “{quote}”', { page: c.page ?? '', quote: c.quote })}</button>)} />)}
          </div>
          <p className="muted">{t('Click a value to correct it.')}</p>
          <div className="row actions"><a className="button outline" href={`/api/documents/${id}/pdf`} target="_blank" rel="noreferrer">{t('Open the PDF')}</a><button type="button" className="button plain" onClick={() => setDialog('split')}>{t('Pages split wrongly')}</button><button type="button" className="button plain" onClick={() => setDialog('remove')}>{t('Delete')}</button><Link href={`/log?document=${id}`} className="button plain">{t('History')}</Link></div>
          <Similar id={id} />
        </>}
      </section>
    </div>
    {dialog === 'remove' && <Dialog title={t('Delete this document')} close={() => setDialog(null)}><p>{t('“{title}” and its page will be erased for good.|“{title}” and its {n} pages will be erased for good.', { title: d.title, n: d.pages })}</p><div className="row"><button type="button" className="button danger" onClick={() => void call('DELETE', `/api/documents/${id}`).then(() => { for (const k of ['documents', 'categories', 'spaces', 'status', 'search', 'similar']) void client.invalidateQueries({ queryKey: [k] }); toast({ text: t('Document deleted.') }); go('/'); }).catch((e) => toast({ text: messageOf(e), error: true }))}>{t('Delete')}</button><button type="button" className="button plain" onClick={() => setDialog(null)}>{t('Cancel')}</button></div></Dialog>}
    {dialog === 'split' && <Split upload={d.upload} close={() => setDialog(null)} />}</>;
};

/** A field that looks like text and saves on leaving it or with Enter. Escape restores the previous value. */
const Value = ({ label, value, save, type = 'text', quote, empty, source, doubt }: { label: string; value: string; save: (v: string) => Promise<boolean>; type?: 'text' | 'date' | 'amount'; quote?: string | null; empty?: string; source?: ReactNode; doubt?: boolean }) => {
  const displayed = type === 'amount' && /^-?\d+(\.\d+)?$/.test(value) ? formatAmount(value, quote) : value;
  const [typed, setTyped] = useState(displayed), [failure, setFailure] = useState(''), cancelled = useRef(false), id = `v-${label.replace(/\W+/g, '-')}`;
  // A malformed date does not show in a date field: leave it as text.
  const native = type === 'date' && (!value || /^\d{4}-\d\d-\d\d$/.test(value));
  useEffect(() => { setTyped(displayed); setFailure(''); }, [displayed]);
  const leave = async () => {
    if (cancelled.current) { cancelled.current = false; setTyped(displayed); setFailure(''); return; }
    if (typed === displayed) { setFailure(''); return; }
    const v = type === 'amount' ? parseAmount(typed) : typed.trim();
    if (v === null) { setFailure(t('Write an amount, for example 84.20')); return; }
    if (type === 'date' && v && !/^\d{4}-\d\d-\d\d$/.test(v)) { setFailure(t('Write the date like 2026-03-18')); return; }
    if (!v && empty === undefined) { setTyped(displayed); return; }
    if (v === value || !(await save(v))) setTyped(displayed);
  };
  return <div className={`value ${doubt ? 'doubt' : ''}`}><div><label htmlFor={id}>{label}</label><input id={id} type={native ? 'date' : 'text'} inputMode={type === 'amount' ? 'decimal' : undefined} value={typed} placeholder={empty} aria-invalid={failure ? true : undefined} aria-describedby={failure ? `${id}-e` : undefined} onChange={(e) => setTyped(e.target.value)} onBlur={() => void leave()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); } }} />{failure && <div id={`${id}-e`} role="alert" className="error">{failure}</div>}</div>{source && <div className="muted">{source}</div>}</div>;
};

const Heading = ({ title, correct }: { title: string; correct: Correct }) => {
  const [editing, setEditing] = useState(false), [typed, setTyped] = useState(title), button = useRef<HTMLButtonElement>(null);
  const close = () => { setEditing(false); requestAnimationFrame(() => button.current?.focus()); };
  const validate = async (e: FormEvent) => { e.preventDefault(); const v = typed.trim(); if (!v || v === title || (await correct({ title: v }))) close(); };
  return editing ? <form className="stack" onSubmit={validate}><input className="title" aria-label={t('Document title')} autoFocus maxLength={200} value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') close(); }} /><div className="row"><button className="button filled">{t('Save')}</button><button type="button" className="button plain" onClick={close}>{t('Cancel')}</button></div></form>
    : <div className="row top"><h1>{typeset(title)}</h1><button ref={button} type="button" className="button text-link" onClick={() => { setTyped(title); setEditing(true); }}>{t('Rename')}</button></div>;
};

const Doubt = ({ q, id, correct, refresh }: { q: Question; id: number; correct: Correct; refresh: (d: Doc) => void }) => {
  const toast = useToast(), [free, setFree] = useState(false), [typed, setTyped] = useState(''), [failure, setFailure] = useState('');
  const reply = (v: string) => correct(q.kind === 'date' ? { date: v || null } : q.kind === 'sender' ? { sender: v } : { fields: [{ id: q.field!, value: v }] }, t('Got it.'));
  const isAmount = q.kind === 'field' && q.choices.length > 1;
  const send = async (e: FormEvent) => { e.preventDefault(); const v = isAmount ? parseAmount(typed) : typed.trim(); if (!v) { setFailure(isAmount ? t('Write an amount, for example 84.20') : t('Write an answer.')); return; } await reply(v); };
  const type = q.kind === 'date' ? t('Other date') : q.kind === 'sender' ? t('Write the name') : t('Other answer');
  return <section className="question" aria-labelledby="question"><h2 id="question">{typeset(q.question)}</h2>{q.detail && <p>{typeset(q.detail)}</p>}
    {free ? <form className="row" onSubmit={send}><input aria-label={type} autoFocus type={q.kind === 'date' ? 'date' : 'text'} value={typed} onChange={(e) => setTyped(e.target.value)} /><button className="button ink">{t('Confirm')}</button><button type="button" className="button underlined" onClick={() => setFree(false)}>{t('Cancel')}</button>{failure && <span role="alert">{failure}</span>}</form>
      : <div className="row">
        {q.choices.map((c) => <button key={c.value} type="button" className="button choice" onClick={() => void reply(c.value)}>{typeset(c.label)}</button>)}
        {q.kind === 'classification' && <button type="button" className="button choice" onClick={() => void call<Doc>('POST', `/api/documents/${id}/reclassify`).then(refresh).catch((e) => toast({ text: messageOf(e), error: true }))}>{t('Try again')}</button>}
        {(q.kind === 'classification' || q.kind === 'free') && <button type="button" className="button choice" onClick={() => void correct({ verified: true })}>{q.kind === 'free' ? t('It’s fine') : t('Leave as is')}</button>}
        {(q.kind === 'date' || q.kind === 'sender' || q.kind === 'field') && <button type="button" className="button underlined" onClick={() => setFree(true)}>{type}</button>}
        {q.kind === 'date' && <button type="button" className="button underlined" onClick={() => void reply('')}>{t('File without a date')}</button>}
        {q.kind === 'sender' && <button type="button" className="button underlined" onClick={() => void reply('')}>{t('I don’t know')}</button>}
      </div>}</section>;
};

const Viewer = ({ d, refresh, page, setPage, view, setView, target }: { d: Doc; refresh: (d: Doc) => void; page: number; setPage: (n: number) => void; view: 'page' | 'content'; setView: (v: 'page' | 'content') => void; target: string | null }) => {
  const [big, setBig] = useState(false), [zoom, setZoom] = useState(false), toast = useToast(), text = useRef<HTMLDivElement>(null), p = d.content[page - 1], n = d.content.length;
  useLayoutEffect(() => {
    if (view !== 'content' || !text.current) return;
    paint('read', locate(text.current, d.fields.filter((c) => c.page === page && c.quote).map((c) => c.quote!)));
    const quoted = target ? locate(text.current, [target]) : [];
    paint('quoted', quoted);
    const r = quoted[0]?.getBoundingClientRect(), b = text.current.getBoundingClientRect();
    if (r) { text.current.scrollTop += r.top - b.top - b.height / 3; if (b.top < 0 || b.top > innerHeight * 0.7) text.current.scrollIntoView({ block: 'center' }); }
    return () => { paint('read', []); paint('quoted', []); };
  }, [view, target, page, d]);
  const copy = async () => {
    const whole = d.content.map((x) => x.content).join('\n\n');
    if (!(await copyText(whole))) { toast({ text: t('Copying failed. Select the text by hand.'), error: true }); return; }
    toast({ text: t('Text copied.|Text of all {n} pages copied.', { n }) });
  };
  if (!p) return null;
  const image = `/api/pages/${p.id}/image${p.cropped ? '?cropped' : ''}`; // another address, so that the image changes on screen
  const wholePhoto = () => void call<Doc>('DELETE', `/api/pages/${p.id}/crop`).then(refresh).catch((e) => toast({ text: messageOf(e), error: true }));
  const pager = n > 1 && <div className="pager"><button type="button" className="round white" aria-label={t('Previous page')} disabled={page === 1} onClick={() => setPage(page - 1)}><Icon name="back" /></button><span>{t('Page {page} of {total}', { page, total: n })}</span><button type="button" className="round white" aria-label={t('Next page')} disabled={page === n} onClick={() => setPage(page + 1)}><Icon name="next" /></button></div>;
  return <section aria-label={t('Document')} className="viewer"><div className="row"><div className="tabs">{(['page', 'content'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v === 'page' ? t('Page') : t('Text')}</button>)}</div>{pager}{view === 'page' ? <button type="button" className="button white" onClick={() => setBig(true)}>{t('Enlarge')}</button> : <button type="button" className="button white" onClick={() => void copy()}>{t('Copy')}</button>}</div>
    {view === 'page' ? <button type="button" className="sheet" aria-label={t('Enlarge page {page}', { page })} onClick={() => setBig(true)}><img src={image} alt={t('Page {page} of the document', { page })} /></button>
      : <div ref={text} className="content" tabIndex={0} role="region" aria-label={t('Text of page {page}', { page })}><Markdown remarkPlugins={[remarkGfm]} components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer nofollow">{children}</a>, h1: 'h3', h2: 'h3', h3: 'h4' }}>{p.content || t('*Empty page*')}</Markdown></div>}
    {view === 'page' && p.cropped && <button type="button" className="button underlined" onClick={wholePhoto}>{t('Badly cropped? Restore the whole photo')}</button>}
    {big && <Dialog large title={t('Page {page} of {total}', { page, total: n })} close={() => setBig(false)}><div className="row">{pager}<button type="button" className="button outline" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{zoom ? t('Whole page') : t('Actual size')}</button><a className="button plain" href={`/api/files/${p.file}`} download>{t('Download the original')}</a></div><div className={`magnifier ${zoom ? 'zoom' : ''}`} tabIndex={0} role="region" aria-label={t('Enlarged page')}><img src={image} alt={t('Page {page} of the document', { page })} /></div></Dialog>}</section>;
};

const Similar = ({ id }: { id: number }) => {
  const { data } = useQuery({ queryKey: ['similar', id], queryFn: read<Summary[]>(`/api/documents/${id}/similar`) });
  if (!data?.length) return null;
  return <section aria-labelledby="t-similar" className="similar"><h2 id="t-similar">{t('Similar documents')}</h2>{data.map((d) => <Link key={d.id} href={`/documents/${d.id}`}><Thumbnail page={d.first_page} size="mini" /><span className="stack tight"><strong>{d.title}</strong><span className="muted">{[d.category, d.date && formatDay(d.date)].filter(Boolean).join(', ')}</span></span></Link>)}</section>;
};

const Split = ({ upload, close }: { upload: string; close: () => void }) => {
  const client = useQueryClient(), toast = useToast(), [, go] = useLocation(), { data, error } = useQuery({ queryKey: ['pages', upload], queryFn: read<{ id: number; document: number | null }[]>(`/api/uploads/${upload}/pages`), staleTime: 0 });
  const [splits, setSplits] = useState<Set<number> | null>(null), [failure, setFailure] = useState<string | null>(null);
  if (error) return <Dialog title={t('Split the documents')} close={close}><Notice>{messageOf(error)}</Notice></Dialog>;
  if (!data) return null;
  const current = splits ?? new Set(data.flatMap((p, i) => (i && p.document !== data[i - 1]!.document ? [i + 1] : [])));
  let n = 1;
  const validate = async () => {
    try { await call<Upload>('POST', `/api/uploads/${upload}/split`, { splits: [...current].sort((a, b) => a - b) }); client.removeQueries({ queryKey: ['document'] }); void client.invalidateQueries(); toast({ text: t('The pages have been split, filing in progress.') }); go('/'); } catch (e) { setFailure(messageOf(e)); }
  };
  return <Dialog large title={t('Split the documents')} close={close}>{data.length === 1 ? <p>{t('This upload has a single page, there is nothing to split.')}</p> : <>
    <p>{t('Here are the {n} pages received together. Tick the ones that start a new document. You will have to redo your corrections on these documents.', { n: data.length })}</p>
    <ol className="splits">{data.map((p, i) => { if (i && current.has(i + 1)) n++; return <li key={p.id} data-pair={n % 2 === 0 || undefined}><Thumbnail page={p.id} size="large" /><span className="muted">{t('Page {page}, document {document}', { page: i + 1, document: n })}</span>{i > 0 && <label><input type="checkbox" checked={current.has(i + 1)} onChange={() => { const s = new Set(current); if (!s.delete(i + 1)) s.add(i + 1); setSplits(s); }} />{t('New document')}</label>}</li>; })}</ol>
    {failure && <Notice>{failure}</Notice>}<div className="row"><button type="button" className="button filled" disabled={!splits} onClick={() => void validate()}>{t('Merge into one document|Split into {n} documents', { n })}</button><button type="button" className="button plain" onClick={close}>{t('Cancel')}</button></div></>}</Dialog>;
};
