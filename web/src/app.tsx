import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Redirect, Route, Switch, useLocation, useSearch } from 'wouter';
import { call, read, onExpired, type Upload, type Summary, type Session } from './api.ts';
import { Notice, Field, spacesIn, AddProvider, ToastProvider, Icon, messageOf, usePage, type IconName } from './common.tsx';
import { Documents, Search } from './documents.tsx';
import { Categories, useCategories } from './categories.tsx';
import { Details } from './document.tsx';
import { Spaces } from './spaces.tsx';
import { LanguageChoice, language, loadLanguage, LanguageList, rich, t } from './i18n.tsx';
import type { Language } from '../../core/src/shared/i18n.ts';
import { Engine } from './engine.tsx';
import { Account, Telegram } from './telegram.tsx';
import { Log } from './log.tsx';
import { Phones } from './phones.tsx';
import { Agents } from './agents.tsx';

export const App = () => {
  const client = useQueryClient();
  useEffect(() => { onExpired.run = () => void client.invalidateQueries({ queryKey: ['session'] }); }, [client]);
  const s = useQuery({ queryKey: ['session'], queryFn: read<Session>('/api/session') });
  if (s.error && !s.data) return <main className="alone"><h1>Cartafol</h1><Notice>{messageOf(s.error)}</Notice><button type="button" className="button filled" onClick={() => void s.refetch()}>{t('Try again')}</button></main>;
  if (!s.data) return null;
  if (!s.data.signed_in) return <SignIn creating={!s.data.configured} />;
  if (!s.data.language_chosen) return <StartLanguage />;
  return <ToastProvider><AddProvider><Layout><Switch>
    <Route path="/"><Documents /></Route>
    <Route path="/search"><Search /></Route>
    <Route path="/review"><Review /></Route>
    <Route path="/documents/:id">{({ id }) => <Details key={id} id={Number(id)} />}</Route>
    <Route path="/categories"><Categories /></Route>
    <Route path="/spaces"><Spaces /></Route>
    <Route path="/engine"><Engine /></Route>
    <Route path="/telegram"><Telegram /></Route>
    <Route path="/phones"><Phones /></Route>
    <Route path="/agents"><Agents /></Route>
    <Route path="/log"><Log /></Route>
    <Route path="/account"><Account /></Route>
    <Route><NotFound /></Route>
  </Switch></Layout></AddProvider></ToastProvider>;
};

const SignIn = ({ creating }: { creating: boolean }) => {
  const client = useQueryClient(), [password, setPassword] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  usePage(creating ? t('Welcome') : t('Sign in##title'));
  const validate = async (e: FormEvent) => {
    e.preventDefault();
    if (creating && password.length < 8) { setError(t('Choose at least 8 characters.')); return; }
    if (creating && password !== again) { setError(t('The two passwords are different.')); return; }
    setBusy(true); setError(null);
    try { client.setQueryData(['session'], await call<Session>('POST', '/api/session', { password: password })); } catch (x) { setError(messageOf(x)); setBusy(false); }
  };
  return <main className="alone"><form onSubmit={validate} className="card stack">
    <div className="brand"><img src="/icon.svg" alt="" />Cartafol</div>
    <h1>{creating ? t('Choose a password') : t('Please sign in')}</h1>
    {creating && <p className="muted">{t('It protects access to your documents. You will rarely type it again: you stay signed in for 90 days on this device.')}</p>}
    <Field label={t('Password')} error={error}>{(p) => <input {...p} type="password" autoFocus required autoComplete={creating ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
    {creating && <Field label={t('The same again, to check')}>{(p) => <input {...p} type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />}</Field>}
    <button className="button filled" disabled={busy}>{creating ? t('Continue') : t('Sign in')}</button>
    {!creating && <details><summary>{t('Forgotten password')}</summary><p>{rich(t('On the server, run <c>npm run cli forget</c>, then reload this page.'), { c: (x) => <code>{x}</code> })}</p></details>}
  </form><div className="language"><LanguageChoice label={t('Language')} /></div></main>;
};

/** Right after the first password. Comes back until something is chosen, even after a reload. */
const StartLanguage = () => {
  const client = useQueryClient(), [choice, setChoice] = useState<Language>(language), example = useQuery({ queryKey: ['language', choice], queryFn: () => loadLanguage(choice), staleTime: Infinity, placeholderData: (before) => before }).data, [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  usePage(t('Language of your records'));
  const validate = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await call('PATCH', '/api/settings', { language: choice }); client.setQueryData<Session>(['session'], { configured: true, signed_in: true, language_chosen: true }); } catch (x) { setError(messageOf(x)); setBusy(false); }
  };
  return <main className="alone"><form onSubmit={validate} className="card stack">
    <div className="brand"><img src="/icon.svg" alt="" />Cartafol</div>
    <h1>{t('Which language should your documents be filed in?')}</h1>
    <p className="muted">{t('The categories, the starting space and the titles written by the AI will be in this language, for everyone. The content of your documents is not translated.')}</p>
    <Field label={t('Language')}>{(p) => <LanguageList {...p} autoFocus value={choice} choose={setChoice} />}</Field>
    <div className="example" aria-live="polite">{example && <><span className="muted">{t('For example')}</span><strong lang={choice}>{example.writing.title}</strong><span lang={choice}>{example.start.categories.slice(0, 5).map(([name]) => name).join(', ')}…</span></>}</div>
    {error && <Notice>{error}</Notice>}
    <button className="button filled" disabled={busy}>{t('Get started')}</button>
    <p className="muted">{t('You can change this later on the “AI engine” page. Titles already written will stay as they are.')}</p>
  </form></main>;
};

const ErrorCount = ({ n }: { n: number }) => (n ? <strong className="badge alert">{n}<span className="visually-hidden"> {t('new error|new errors', { n })}</span></strong> : null);
const NavLink = ({ to, icon, active, children, count, alert }: { to: string; icon: IconName; active: boolean; children: ReactNode; count?: number; /** Errors rather than things to do. */ alert?: boolean }) =>
  <Link href={to} aria-current={active ? 'page' : undefined} className="nav-link"><Icon name={icon} /><span>{children}</span>{alert ? <ErrorCount n={count ?? 0} /> : !!count && <strong className="badge">{count}</strong>}</Link>;

/** Technical pages, folded under a single entry of the menu. */
const SETTINGS_PAGES = ['/engine', '/phones', '/telegram', '/agents', '/log'];
const Layout = ({ children }: { children: ReactNode }) => {
  const [place] = useLocation(), search = useSearch(), client = useQueryClient(), [open, setOpen] = useState(false), body = useRef<HTMLElement>(null), first = useRef(true);
  const inSettings = SETTINGS_PAGES.includes(place), [unfolded, setUnfolded] = useState(inSettings);
  useEffect(() => { if (inSettings) setUnfolded(true); }, [inSettings]);
  const spaces = place === '/' || place === '/search' ? spacesIn(search).join() : '', categories = useCategories(spaces);
  const status = useQuery({ queryKey: ['status'], queryFn: read<{ version: string; to_review: number; unseen_errors: number }>('/api/status'), refetchInterval: 30_000 }), errors = place === '/log' ? 0 : status.data?.unseen_errors ?? 0;
  // A single place watches the readings in progress and refreshes the rest as they advance.
  const uploads = useQuery({ queryKey: ['uploads'], queryFn: read<Upload[]>('/api/uploads'), refetchInterval: (q) => (q.state.data?.some((e) => e.status === 'reading') ? 1500 : 15_000) });
  const signature = uploads.data?.map((e) => `${e.id}${e.status}${e.documents.map((d) => d.status)}`).join();
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (before.current !== undefined && before.current !== signature) for (const k of ['documents', 'categories', 'spaces', 'status', 'search']) void client.invalidateQueries({ queryKey: [k] });
    before.current = signature;
  }, [signature, client]);
  useEffect(() => { if (first.current) { first.current = false; return; } scrollTo(0, 0); body.current?.focus({ preventScroll: true }); }, [place]);
  const chosen = place === '/' ? new URLSearchParams(search).getAll('category') : [], reviewing = place === '/review' || (place.startsWith('/documents/') && new URLSearchParams(search).has('check'));
  return <div className="layout">
    <a className="skip-link" href="#content">{t('Skip to content')}</a>
    <header className="topbar"><Link href="/" className="brand"><img src="/icon.svg" alt="" />Cartafol</Link><button type="button" className="round" aria-label={t('Menu')} aria-expanded={open} aria-controls="navigation" onClick={() => setOpen(!open)}><Icon name={open ? 'close' : 'menu'} size={24} />{!open && !!(status.data?.to_review || errors) && <span className="dot" />}</button></header>
    <nav id="navigation" aria-label={t('Main navigation')} className={open ? 'open' : ''} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
      <Link href="/" className="brand"><img src="/icon.svg" alt="" />Cartafol</Link>
      <NavLink to="/" icon="files" active={place === '/' && !chosen}>{t('Documents')}</NavLink>
      <NavLink to="/review" icon="flag" active={reviewing} count={status.data?.to_review ?? 0}>{t('To review')}</NavLink>
      <NavLink to="/spaces" icon="spaces" active={place === '/spaces'}>{t('Spaces')}</NavLink>
      <button type="button" className={`nav-link${inSettings && !unfolded ? ' active' : ''}`} aria-expanded={unfolded} aria-controls="settings-pages" onClick={() => setUnfolded(!unfolded)}><Icon name="sliders" /><span>{t('Settings')}</span>{!unfolded && <ErrorCount n={errors} />}<Icon name="next" size={16} /></button>
      <div id="settings-pages" role="group" aria-label={t('Settings')} hidden={!unfolded}>
        <NavLink to="/engine" icon="chip" active={place === '/engine'}>{t('AI engine')}</NavLink>
        <NavLink to="/phones" icon="phone" active={place === '/phones'}>{t('Phones')}</NavLink>
        <NavLink to="/telegram" icon="chat" active={place === '/telegram'}>Telegram</NavLink>
        <NavLink to="/agents" icon="plug" active={place === '/agents'}>{t('AI agents')}</NavLink>
        <NavLink to="/log" icon="list" active={place === '/log'} count={errors} alert>{t('Log')}</NavLink>
      </div>
      <NavLink to="/account" icon="user" active={place === '/account'}>{t('Account')}</NavLink>
      <div className="row between categories"><h2>{t('Categories')}</h2><Link href="/categories" aria-label={t('Manage categories')} aria-current={place === '/categories' ? 'page' : undefined}>{t('Manage')}</Link></div>
      {categories.data?.filter((d) => d.documents || chosen.includes(d.name)).map((d) => <Link key={d.id} href={`/?${new URLSearchParams({ category: d.name, ...(spaces ? { spaces } : {}) })}`} className="category" aria-current={chosen.includes(d.name) ? (chosen.length === 1 ? 'page' : 'true') : undefined}><span>{d.name}</span><span className="muted">{d.documents}</span></Link>)}
      {categories.data?.every((d) => !d.documents) && <p className="muted">{t('They will appear here with their first documents.')}</p>}
      {status.data && <a className="version" href="https://github.com/SpanishST/cartafol/releases" target="_blank" rel="noreferrer">Cartafol {status.data.version}</a>}
    </nav>
    <main id="content" ref={body} tabIndex={-1}>{children}</main>
  </div>;
};

const Review = () => {
  usePage(t('To review'));
  const q = useQuery({ queryKey: ['documents', 'to_review'], queryFn: read<{ documents: Summary[] }>('/api/documents?status=to_review&limit=200'), staleTime: 0, refetchOnMount: 'always' });
  if (q.error) return <Notice>{messageOf(q.error)}</Notice>;
  if (!q.data || q.isFetching) return null;
  const [d] = q.data.documents;
  if (d) return <Redirect to={`/documents/${d.id}?check`} replace />;
  return <div className="empty"><h1>{t('Nothing to review')}</h1><p>{t('When something about a document is unclear, the question appears here.')}</p><Link href="/" className="button outline">{t('See the documents')}</Link></div>;
};
const NotFound = () => { usePage(t('Page not found')); return <div className="empty"><h1>{t('This page does not exist')}</h1><Link href="/" className="button outline">{t('See the documents')}</Link></div>; };
