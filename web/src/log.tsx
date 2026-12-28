import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { locale } from '../../core/src/shared/i18n.ts';
import { formatDay, typeset } from '../../core/src/shared/text.ts';
import { call, read, type LogArea, type LogEvent, type LogPage } from './api.ts';
import { messageOf, Notice, usePage } from './common.tsx';
import { language, t } from './i18n.tsx';

const AREAS: Record<LogArea, () => string> = { documents: () => t('Documents'), ai: () => t('AI engine'), search: () => t('Search##title'), telegram: () => 'Telegram', access: () => t('Access and devices'), settings: () => t('Settings'), system: () => t('Server') };
const STEP = 100, MAX = 2000;
const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const Subject = ({ s }: { s: LogEvent['subject'] }) => s && (s.document === null ? <span>{s.text}</span> : <Link href={`/documents/${s.document}`}>{s.text}</Link>);

export const Log = () => {
  usePage(t('Log'));
  const p = new URLSearchParams(useSearch()), [, go] = useLocation(), client = useQueryClient(), [limit, setLimit] = useState(STEP);
  const document = Number(p.get('document')) || null, problems = p.get('show') === 'problems', area = p.get('area') ?? '';
  const query = new URLSearchParams({ limit: String(limit), ...(problems ? { show: 'problems' } : {}), ...(area in AREAS ? { area } : {}), ...(document ? { document: String(document) } : {}) }).toString();
  const { data, error } = useQuery({ queryKey: ['events', query], queryFn: read<LogPage>(`/api/events?${query}`), refetchInterval: 3000, staleTime: 0, placeholderData: (before) => before });
  const change = (k: string, v: string) => { if (v) p.set(k, v); else p.delete(k); setLimit(STEP); go(`/log${p.size ? `?${p}` : ''}`, { replace: true }); };
  const last = data?.events[0], signature = last && `${last.id} ${last.last_at}`;
  useEffect(() => { if (data) void call('POST', '/api/events/seen').then(() => client.invalidateQueries({ queryKey: ['status'] })).catch(() => { /* the list already says that the server is not answering */ }); }, [signature, !data, client]);

  const days: { day: string; events: LogEvent[] }[] = [];
  for (const e of data?.events ?? []) { const day = formatDay(e.last_at); if (days.at(-1)?.day !== day) days.push({ day, events: [] }); days.at(-1)!.events.push(e); }
  return <div className="narrow">
    <h1>{t('Log')}</h1><p className="lead">{t('Everything Cartafol does, and what goes wrong. The page updates by itself.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    {data && <>
      {document ? <p className="only">{t('Only what concerns one document.')} <button type="button" className="button text-link" onClick={() => change('document', '')}>{t('See the whole log')}</button></p>
        : <section aria-labelledby="t-now"><h2 id="t-now">{t('Right now')}</h2>
          {data.jobs.length ? <ul className="card jobs">{data.jobs.map((j, i) => <li key={i}><strong>{j.running ? t('{step}: in progress', { step: j.step }) : j.next_at ? t('{step}: next attempt at {time}', { step: j.step, time: time(j.next_at) }) : t('{step}: waiting', { step: j.step })}</strong> <Subject s={j.subject} />{j.reason && <p className="muted">{typeset(j.reason)}</p>}</li>)}
            {data.jobs_total > data.jobs.length && <li className="muted">{t('and {n} more|and {n} more', { n: data.jobs_total - data.jobs.length })}</li>}</ul> : <p className="muted">{t('Nothing in progress, nothing waiting.')}</p>}</section>}
      <section aria-labelledby="t-events"><h2 id="t-events">{t('What happened')}</h2>
        <div className="row log-filters">
          <div role="group" aria-label={t('Filter the log')} className="filters"><button type="button" aria-pressed={!problems} onClick={() => change('show', '')}>{t('Everything')}</button><button type="button" aria-pressed={problems} onClick={() => change('show', 'problems')}>{t('Problems only')}</button></div>
          <select aria-label={t('Subject')} value={area in AREAS ? area : ''} onChange={(e) => change('area', e.target.value)}><option value="">{t('All subjects')}</option>{(Object.keys(AREAS) as LogArea[]).map((a) => <option key={a} value={a}>{AREAS[a]()}</option>)}</select>
          <a className="button plain" href={`/api/events/export?language=${language}`} download>{t('Download the log')}</a>
        </div>
        {!days.length && <p className="muted">{problems ? t('No problem to report.') : t('Nothing here yet.')}</p>}
        {days.map(({ day, events }) => <div key={day}><h3>{day}</h3><ul className="card events">{events.map((e) => <Event key={e.id} e={e} />)}</ul></div>)}
        {data.more && limit < MAX && <button type="button" className="button outline" onClick={() => setLimit(Math.min(limit + STEP, MAX))}>{t('Show older events')}</button>}
      </section></>}
  </div>;
};

const Event = ({ e }: { e: LogEvent }) => <li className={e.level}>
  <time dateTime={e.last_at}>{time(e.last_at)}</time>
  <div className="grow"><p>{e.level !== 'info' && <strong className="level">{e.level === 'error' ? t('Error') : t('Warning')}</strong>}{typeset(e.text)}</p>
    <p className="muted about"><Subject s={e.subject} /><span>{AREAS[e.area]()}</span>{e.by && <span>{e.by}</span>}{e.times > 1 && <span>{t('{n} time since {time}|{n} times since {time}', { n: e.times, time: `${formatDay(e.at) === formatDay(e.last_at) ? '' : `${formatDay(e.at)}, `}${time(e.at)}` })}</span>}</p>
    {e.details.length > 0 && <details><summary>{t('Details')}</summary><dl>{e.details.map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.long ? <pre className="code" tabIndex={0}>{d.value}</pre> : d.value}</dd></div>)}</dl></details>}</div>
</li>;
