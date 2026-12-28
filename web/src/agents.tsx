import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatDay } from '../../core/src/shared/text.ts';
import { call, read, type Agent } from './api.ts';
import { Notice, Field, copyText, Icon, messageOf, useToast, usePage } from './common.tsx';
import { t } from './i18n.tsx';

/** What to paste into each application, and where. */
const configure = (url: string, token: string) => {
  const json = (v: unknown) => JSON.stringify(v, null, 2), within = (file: string) => t('Add this to {file}:', { file });
  return {
    'Claude Code': { where: t('Run this in a terminal:'), text: `claude mcp add --transport http --scope user cartafol ${url} --header "Authorization: Bearer ${token}"` },
    'Claude Desktop': { where: t('Add this to {file}, which opens from the application’s settings, on the developer page. Node.js must be installed.', { file: 'claude_desktop_config.json' }), text: json({ mcpServers: { cartafol: { command: 'npx', args: ['-y', 'mcp-remote', url, ...(url.startsWith('http://') ? ['--allow-http'] : []), '--header', 'Authorization:${CARTAFOL}'], env: { CARTAFOL: `Bearer ${token}` } } } }) },
    Codex: { where: within('~/.codex/config.toml'), text: `[mcp_servers.cartafol]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${token}" }` },
    Cursor: { where: within('~/.cursor/mcp.json'), text: json({ mcpServers: { cartafol: { url, headers: { Authorization: `Bearer ${token}` } } } }) },
    OpenClaw: { where: t('Run this in a terminal:'), text: `openclaw mcp set cartafol '${JSON.stringify({ url, transport: 'streamable-http', headers: { Authorization: `Bearer ${token}` } })}'` },
    Hermes: { where: within('~/.hermes/config.yaml'), text: `mcp_servers:\n  cartafol:\n    url: "${url}"\n    headers:\n      Authorization: "Bearer ${token}"` },
    [t('Another application')]: { where: t('MCP server address (Streamable HTTP), and header to send:'), text: `${url}\nAuthorization: Bearer ${token}` },
  } as Record<string, { where: string; text: string }>;
};

export const Agents = () => {
  usePage(t('AI agents'));
  const client = useQueryClient(), toast = useToast(), [created, setCreated] = useState<{ id: number; token: string } | null>(null);
  const { data, error } = useQuery({ queryKey: ['agents'], queryFn: read<Agent[]>('/api/agents'), refetchInterval: created ? 2000 : false });
  const [name, setName] = useState(''), [can_edit, setCanEdit] = useState(true), [failure, setFailure] = useState<string | null>(null), [app, setApp] = useState('Claude Code'), block = useRef<HTMLPreElement>(null);
  const linked = !!created && !!data?.find((a) => a.id === created.id)?.last_seen_at;
  useEffect(() => { if (created) block.current?.focus(); }, [created]);
  const reload = () => client.invalidateQueries({ queryKey: ['agents'] });
  const create = async (e: FormEvent) => {
    e.preventDefault(); setFailure(null);
    try { setCreated(await call('POST', '/api/agents', { name, can_edit })); setName(''); void reload(); } catch (x) { setFailure(messageOf(x)); }
  };
  const remove = async (id: number) => { try { await call('DELETE', `/api/agents/${id}`); if (created?.id === id) setCreated(null); } catch (e) { toast({ text: messageOf(e), error: true }); } void reload(); };
  const configs = created && configure(`${location.origin}/mcp`, created.token), config = configs?.[app];
  return <div className="narrow"><h1>{t('Link an AI agent')}</h1><p className="lead">{t('Ask Claude, Codex or another assistant for a document: it finds it, files it elsewhere or adds a new one. It uses the MCP protocol.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    {data && <><section className="card stack" aria-label={t('Linking')}>
      {config ? <><Field label={t('Your application')}>{(p) => <select {...p} value={app} onChange={(e) => setApp(e.target.value)}>{Object.keys(configs).map((n) => <option key={n}>{n}</option>)}</select>}</Field>
        <div className="stack tight"><p id="t-setup">{config.where}</p><pre ref={block} tabIndex={0} role="group" aria-labelledby="t-setup" className="code">{config.text}</pre></div>
        <p className="muted">{t('This text contains the access token, which works like a password. It will not be shown again.')}</p>
        <div className="row"><button type="button" className="button filled" onClick={() => void copyText(config.text).then((ok) => toast(ok ? { text: t('Copied.') } : { text: t('Copying failed. Select the text by hand.'), error: true }))}>{t('Copy')}</button><button type="button" className="button plain" onClick={() => setCreated(null)}>{t('I’m done')}</button></div>
        {linked ? <p className="good" role="status"><Icon name="check" />{t('Your agent is connected.')}</p> : <p className="muted" role="status">{t('Waiting for its first connection…')}</p>}</>
        : <form className="stack" onSubmit={(e) => void create(e)}><Field label={t('Agent name')} error={failure} help={t('To recognise it in the list, for example “Claude, office computer”.')}>{(p) => <input {...p} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <label className="switch"><span><strong>{t('Can change and add documents')}</strong><span className="muted">{t('Otherwise it can only search and read. It can never delete.')}</span></span><input type="checkbox" role="switch" checked={can_edit} onChange={() => setCanEdit(!can_edit)} /></label>
          <div><button className="button filled">{t('Create access')}</button></div></form>}
    </section>
    <section aria-labelledby="t-agents"><h2 id="t-agents">{t('Linked agents')}</h2>{data.length ? <ul className="accounts">{data.map((a) => <li key={a.id}><span><strong>{a.name}</strong><br /><span className="muted">{a.can_edit ? t('Reads and changes') : t('Read only')}, {a.last_seen_at ? t('last seen on {day}', { day: formatDay(a.last_seen_at) }) : t('never connected')}</span></span><button type="button" className="button text-link" aria-label={t('Remove {name}', { name: a.name })} onClick={() => void remove(a.id)}>{t('Remove')}</button></li>)}</ul> : <p className="muted">{t('None yet.')}</p>}
      <p className="muted">{t('A linked agent sees all documents, in every space. What it reads is sent to the AI service that runs it.')}</p></section></>}</div>;
};
