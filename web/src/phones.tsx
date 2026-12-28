import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatTime, formatDay } from '../../core/src/shared/text.ts';
import { call, read, type Devices } from './api.ts';
import { t } from './i18n.tsx';
import { Notice, Field, messageOf, useToast, usePage } from './common.tsx';

const LOCAL = /^https?:\/\/(localhost|127\.|\[::1\])/;

export const Phones = () => {
  usePage(t('Phones'));
  const client = useQueryClient(), toast = useToast(), [link, setLink] = useState<{ link: string; qr: string; expires_at: string } | null>(null);
  const { data, error } = useQuery({ queryKey: ['devices'], queryFn: read<Devices>('/api/devices'), refetchInterval: link ? 2000 : false });
  const [input, setInput] = useState<string | null>(null), [failure, setFailure] = useState<string | null>(null);
  // "localhost" means the phone itself when it is the phone that reads the address.
  const address = input ?? (LOCAL.test(location.origin) ? data?.addresses[0] ?? '' : location.origin);
  const n = data?.devices.length ?? 0, before = useRef(n);
  useEffect(() => { if (link && n > before.current) { setLink(null); toast({ text: t('{name} is linked.', { name: data!.devices.at(-1)!.name }) }); } before.current = n; }, [n, link, data, toast]);
  const display = async (e: FormEvent) => {
    e.preventDefault(); setFailure(null);
    if (LOCAL.test(address)) { setFailure(t('A phone cannot reach “localhost”. Enter this server’s address on your network.')); return; }
    try { setLink(await call('POST', '/api/devices/link', { address })); } catch (x) { setFailure(messageOf(x)); }
  };
  const remove = async (id: number) => { try { await call('DELETE', `/api/devices/${id}`); } catch (e) { toast({ text: messageOf(e), error: true }); } void client.invalidateQueries({ queryKey: ['devices'] }); };
  return <div className="narrow"><h1>{t('Link a phone')}</h1><p className="lead">{t('The Cartafol app for Android scans your papers, sends them here and finds your documents.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    {data && <><section className="card stack" aria-label={t('Linking')}>
      {link ? <div className="linking"><img width={196} height={196} alt={t('Code to scan with the Cartafol app')} src={`data:image/svg+xml;utf8,${encodeURIComponent(link.qr)}`} /><div><p>{t('Open the Cartafol app and point it at this code. It works once, until {time}.', { time: formatTime(link.expires_at) })}</p><p className="muted" role="status">{t('Waiting for the phone…')}</p><div><button type="button" className="button plain" onClick={() => setLink(null)}>{t('Cancel')}</button></div></div></div>
        : <form className="row bottom" onSubmit={(e) => void display(e)}><Field label={t('Address the phone will use')} error={failure} help={address.startsWith('http://') ? t('This address is not encrypted: keep it for your home network.') : undefined}>{(p) => <input {...p} type="url" required list="addresses" value={address} onChange={(e) => setInput(e.target.value)} />}</Field><button className="button filled">{t('Show the code')}</button><datalist id="addresses">{data.addresses.map((a) => <option key={a} value={a} />)}</datalist></form>}
    </section>
    <section aria-labelledby="t-linked"><h2 id="t-linked">{t('Linked phones')}</h2>{n ? <ul className="accounts">{data.devices.map((a) => <li key={a.id}><span><strong>{a.name}</strong><br /><span className="muted">{t('Linked on {day}, last seen on {last_seen}', { day: formatDay(a.linked_at), last_seen: formatDay(a.last_seen_at) })}</span></span><button type="button" className="button text-link" aria-label={t('Remove {name}', { name: a.name })} onClick={() => void remove(a.id)}>{t('Remove')}</button></li>)}</ul> : <p className="muted">{t('None yet.')}</p>}
      <p className="muted">{t('A linked phone sees all documents, but cannot change the server settings. If it is lost, remove it here.')}</p></section></>}</div>;
};
