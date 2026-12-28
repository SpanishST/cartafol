import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { Summary } from './api.ts';
import { Icon, Thumbnail } from './common.tsx';
import { t } from './i18n.tsx';
import { formatDay } from '../../core/src/shared/text.ts';
import { VIEWS, isView, type ListView } from '../../core/src/shared/views.ts';

const KEY = 'cartafol.view', NAMES: Record<ListView, string> = { list: t('List##view'), preview: t('Preview##view'), grid: t('Grid##view') };
const saved = (): ListView => { try { const v = localStorage.getItem(KEY); return isView(v) ? v : 'list'; } catch { return 'list'; } };
/** The view chosen in this browser. */
export const useView = () => {
  const [view, set] = useState(saved);
  return [view, (v: ListView) => { set(v); try { localStorage.setItem(KEY, v); } catch { /* private browsing: the choice does not last */ } }] as const;
};
export const ViewChoice = ({ view, change }: { view: ListView; change: (v: ListView) => void }) => <div role="group" aria-label={t('View')} className="views">{VIEWS.map((v) => <button key={v} type="button" aria-label={NAMES[v]} title={NAMES[v]} aria-pressed={v === view} onClick={() => change(v)}><Icon name={v} /></button>)}</div>;

const about = (d: Summary) => [d.sender, d.category, d.space, d.date && formatDay(d.date)].filter(Boolean).join(', ');

export const DocumentList = ({ documents, view }: { documents: Summary[]; view: ListView }) => {
  const [, go] = useLocation();
  if (view === 'preview') return <ul className="results">{documents.map((d) => <li key={d.id}><Link href={`/documents/${d.id}`} className="card item"><Thumbnail page={d.first_page} size="medium" /><span className="stack tight"><strong className="big">{d.title}</strong><span className="muted">{about(d)}</span>{d.description && <span className="excerpt">{d.description}</span>}</span></Link></li>)}</ul>;
  if (view === 'grid') return <ul className="tiles">{documents.map((d) => <li key={d.id}><Link href={`/documents/${d.id}`}><Thumbnail page={d.first_page} size="large" /><strong>{d.title}</strong><span className="muted">{about(d)}</span></Link></li>)}</ul>;
  return <div className="table"><table className="docs"><thead><tr><th scope="col">{t('Document')}</th><th scope="col">{t('Sender')}</th><th scope="col">{t('Category')}</th><th scope="col">{t('Date')}</th></tr></thead>
    <tbody>{documents.map((d) => <tr key={d.id} onClick={(e) => { if (!(e.target as HTMLElement).closest('a') && !getSelection()?.toString()) go(`/documents/${d.id}`); }}>
      <th scope="row"><Link href={`/documents/${d.id}`}>{d.title}</Link></th><td data-empty={!d.sender || undefined}>{d.sender}</td><td>{[d.category, d.space].filter(Boolean).join(', ')}</td><td data-empty={!d.date || undefined}>{d.date && formatDay(d.date)}</td></tr>)}</tbody></table></div>;
};
