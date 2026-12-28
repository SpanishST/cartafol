import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { call, read, type Telegram as Status } from './api.ts';
import { Notice, Field, Icon, messageOf, useToast, usePage } from './common.tsx';
import { LanguageChoice, rich, t } from './i18n.tsx';
import { ThemeChoice } from './theme.tsx';
import { formatTime, formatDay } from '../../core/src/shared/text.ts';

const STATUSES: Record<Status['status'], string> = { stopped: '', connecting: t('Connecting to Telegram…'), connected: '', unreachable: t('Telegram cannot be reached from this server. Retrying.'), refused: t('Telegram refuses this token. Paste a new one.') };

export const Telegram = () => {
  usePage('Telegram');
  const client = useQueryClient(), toast = useToast(), [link, setLink] = useState<{ link: string; qr: string; expires_at: string } | null>(null);
  const { data, error } = useQuery({ queryKey: ['telegram'], queryFn: read<Status>('/api/telegram'), refetchInterval: (q) => (link ? 2000 : q.state.data?.active && q.state.data.status !== 'connected' ? 3000 : false) });
  const [token, setToken] = useState(''), [failure, setFailure] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const n = data?.accounts.length ?? 0, before = useRef(n);
  useEffect(() => { if (link && n > before.current) { setLink(null); toast({ text: t('{name} can now write to the bot.', { name: data!.accounts.at(-1)!.name }) }); } before.current = n; }, [n, link, data, toast]);
  const configure = async (value: string) => {
    setBusy(true); setFailure(null); setLink(null);
    try { client.setQueryData(['telegram'], await call<Status>('PUT', '/api/telegram/token', { token: value })); setToken(''); void client.invalidateQueries({ queryKey: ['telegram'] }); } catch (e) { setFailure(messageOf(e)); }
    setBusy(false);
  };
  const attempt = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { toast({ text: messageOf(e), error: true }); } void client.invalidateQueries({ queryKey: ['telegram'] }); };
  const erase = data?.erase ?? false;
  return <div className="narrow"><h1>{t('Use Cartafol from Telegram')}</h1><p className="lead">{t('Send your photos to your own bot and find your documents in the chat, without opening a port on your network.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    {data && <><ol className="steps">
      <li className="card"><span aria-hidden="true">1</span><div className="stack"><h2>{data.active ? t('Your bot') : t('Create your bot')}</h2>
        {data.active && data.status === 'connected' && <p className="good"><Icon name="check" />{t('Connected: {bot}', { bot: `@${data.bot}` })}</p>}
        {STATUSES[data.status] && <Notice tone={data.status === 'connecting' ? 'info' : 'error'}>{STATUSES[data.status]}</Notice>}
        {!data.active && <p>{rich(t('In Telegram, write <s>/newbot</s> to @BotFather, then paste the token you receive here.'), { s: (x) => <strong>{x}</strong> })}</p>}
        <form className="row bottom" onSubmit={(e: FormEvent) => { e.preventDefault(); void configure(token); }}><Field label={data.active ? t('Change token') : t('Bot token')} error={failure}>{(p) => <input {...p} type="password" autoComplete="off" required placeholder="123456:ABC-DEF…" value={token} onChange={(e) => setToken(e.target.value)} />}</Field><button className="button outline" disabled={busy}>{busy ? t('Checking…') : t('Check')}</button>{data.active && <button type="button" className="button plain" disabled={busy} onClick={() => void configure('')}>{t('Stop the bot')}</button>}</form></div></li>
      <li className="card"><span aria-hidden="true">2</span><div className="stack"><h2>{t('Link your account')}</h2>
        {!data.active ? <p className="muted">{t('As soon as the bot is connected.')}</p> : <>
          {link ? <div className="linking"><img width={164} height={164} alt={t('Code to scan to link a Telegram account')} src={`data:image/svg+xml;utf8,${encodeURIComponent(link.qr)}`} /><div><p>{t('Point your phone at this code, then tap “Start”. It works once, until {time}.', { time: formatTime(link.expires_at) })}</p><p><a href={link.link} target="_blank" rel="noreferrer">{t('Open on this device')}</a></p><p className="muted" role="status">{t('Waiting for the account…')}</p></div></div>
            : <div><button type="button" className={`button ${n ? 'outline' : 'filled'}`} disabled={data.status !== 'connected'} onClick={() => void attempt(async () => setLink(await call('POST', '/api/telegram/link')))}>{n ? t('Link another account') : t('Show the code')}</button></div>}
          {n > 0 && <ul className="accounts">{data.accounts.map((c) => <li key={c.id}><span><strong>{c.name}</strong><br /><span className="muted">{t('Linked on {day}', { day: formatDay(c.linked_at) })}</span></span><button type="button" className="button text-link" aria-label={t('Remove access for {name}', { name: c.name })} onClick={() => void attempt(() => call('DELETE', `/api/telegram/accounts/${c.id}`))}>{t('Remove')}</button></li>)}</ul>}
          <p className="muted">{t('The bot answers no one else. Every linked account sees all documents.')}</p></>}</div></li></ol>
      <section aria-labelledby="t-conf"><h2 id="t-conf">{t('Privacy')}</h2><p>{t('Your photos go through Telegram’s servers, without end-to-end encryption. For a sensitive document, use this interface instead.')}</p>
        <label className="switch"><span><strong>{t('Delete the photos from the chat')}</strong><span className="muted">{t('As soon as the document is filed. The original stays in Cartafol.')}</span></span><input type="checkbox" role="switch" checked={erase} onChange={() => void attempt(async () => { client.setQueryData(['telegram'], { ...data, erase: !erase }); client.setQueryData(['telegram'], await call<Status>('PATCH', '/api/telegram', { erase: !erase })); })} /></label></section></>}</div>;
};

export const Account = () => {
  usePage(t('Account'));
  const client = useQueryClient(), toast = useToast(), [current, setCurrent] = useState(''), [next, setNext] = useState(''), [failure, setFailure] = useState<string | null>(null);
  const change = async (e: FormEvent) => { e.preventDefault(); setFailure(null); try { await call('PATCH', '/api/account', { current, next }); setCurrent(''); setNext(''); toast({ text: t('Password changed. Other browsers are signed out, phones stay linked.') }); } catch (x) { setFailure(messageOf(x)); } };
  return <div className="narrow"><h1>{t('Account')}</h1>
    <form className="card stack" onSubmit={change}><h2>{t('Change password')}</h2><div className="grid"><Field label={t('Current password')}>{(p) => <input {...p} type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field><Field label={t('New password')} help={t('At least 8 characters')}>{(p) => <input {...p} type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}</Field></div>{failure && <Notice>{failure}</Notice>}<div><button className="button filled">{t('Change')}</button></div></form>
    <section><h2>{t('This browser')}</h2><div className="grid single"><Field label={t('Interface language')}>{(p) => <LanguageChoice id={p.id} />}</Field><Field label={t('Appearance')}>{(p) => <ThemeChoice id={p.id} />}</Field></div><button type="button" className="button outline" onClick={() => void call('DELETE', '/api/session').then(() => { client.clear(); location.assign('/'); }).catch((e) => toast({ text: messageOf(e), error: true }))}>{t('Sign out')}</button></section></div>;
};
