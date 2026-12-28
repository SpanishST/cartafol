// Small command-line client for the server.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { language } from '@cartafol/core/shared/i18n.ts';
import { describeReason } from '@cartafol/core/shared/text.ts';
import { loadEnv, readConfig } from './config.ts';
import { toText, inLanguage, systemLanguage, t } from './i18n.ts';
import { showLink } from './link.ts';

type Doc = { id: number; title: string; description: string; category: string | null; space: string | null; sender: string | null; date: string | null; pages: number; status: string; reasons: string[] };
type Field = { key: string; value: string; problem: string | null };
type Upload = { id: string | null; status: string; error: string | null; waiting_reason: string | null; pages: number; pages_read: number; documents: Doc[]; duplicates?: { name: string }[] };

loadEnv();
const main = async () => {
  const config = readConfig();
  const baseUrl = `http://127.0.0.1:${config.PORT}`;
  const token = () => {
    if (config.CARTAFOL_TOKEN) return config.CARTAFOL_TOKEN;
    try { return fs.readFileSync(path.join(config.CARTAFOL_DATA, 'token.txt'), 'utf8').trim(); } catch { throw new Error(t('Token not found: run “npm start” first.')); }
  };
  const api = async <T>(url: string, init: RequestInit = {}): Promise<T> => {
    const r = await fetch(baseUrl + url, { ...init, headers: { Authorization: `Bearer ${token()}`, 'Accept-Language': language() } }).catch(() => { throw new Error(t('The server is not answering on {address}. Run “npm start” in another terminal.', { address: baseUrl })); });
    if (r.status === 204) return undefined as T;
    const body = await r.json() as T & { error?: string };
    if (!r.ok) throw new Error(body.error ?? t('Error {code}', { code: r.status }));
    return body;
  };
  const show = (d: Doc) => {
    console.log(`\n[${d.id}] ${d.title}`);
    console.log(`    ${[d.category, d.space, d.sender, d.date, t('{n} page|{n} pages', { n: d.pages })].filter(Boolean).join(' · ')}`);
    if (d.description) console.log(`    ${d.description}`);
    if (d.reasons.length) console.log(`    ${t('To review: {reasons}', { reasons: d.reasons.map(describeReason).join(', ') })}`);
  };

  const [command = '', ...rest] = process.argv.slice(2), args = rest.filter((a) => !a.startsWith('--space=')), wanted = rest.find((a) => a.startsWith('--space='))?.slice(8) ?? process.env.npm_config_space;
  /** The id of the space requested with "--space=Name". Without a "--" before it, npm keeps the option for itself and puts it in the environment. */
  const space = async () => {
    if (wanted === undefined) return null;
    const all = await api<{ id: number; name: string }[]>('/api/spaces'), e = all.find((x) => x.name.toLowerCase() === wanted.toLowerCase());
    if (!e) throw new Error(t('Unknown space: {name}. Your spaces: {spaces}.', { name: wanted, spaces: all.map((x) => x.name).join(', ') }));
    return String(e.id);
  };
  if (command === 'send' && args.length) {
    const f = new FormData(), within = await space();
    if (within) f.append('space', within);
    // npm starts this program at the project root: go back to the user's folder.
    for (const a of args) { const p = path.resolve(process.env.INIT_CWD ?? '.', a); if (!fs.existsSync(p)) throw new Error(t('File not found: {file}', { file: p })); f.append('files', await fs.openAsBlob(p), path.basename(p)); }
    let e = await api<Upload>('/api/uploads', { method: 'POST', body: f });
    for (const d of e.duplicates ?? []) console.log(t('Already saved: {name}', { name: d.name }));
    const start = Date.now();
    let said = '';
    while (e.status === 'reading') {
      const message = e.waiting_reason ? t('On hold: {reason}', { reason: e.waiting_reason }) : e.pages_read < e.pages || !e.pages ? t('Reading…') : t('Filing…');
      if (message !== said) console.log(said = message);
      if (e.waiting_reason) { console.log(t('The upload is kept, the server will try again by itself.')); break; }
      await wait(500);
      e = await api<Upload>(`/api/uploads/${e.id}`);
    }
    if (e.status === 'failed') throw new Error(t('Could not read: {error}', { error: e.error ?? '' }));
    if (e.status === 'done') { e.documents.forEach(show); console.log(`\n${t('Done in {duration} s.', { duration: Math.round((Date.now() - start) / 100) / 10 })}`); }
  } else if (command === 'search' && args.length) {
    const r = await api<{ by_meaning: boolean; results: { page: number; document: Doc }[] }>(`/api/search?${new URLSearchParams({ q: args.join(' '), spaces: await space() ?? '' })}`);
    if (!r.by_meaning) console.log(t('Word search only: the search model is not answering.'));
    if (!r.results.length) console.log(t('No documents found.'));
    for (const x of r.results) show(x.document);
  } else if (command === 'show' && args.length === 1) {
    const d = await api<Doc & { fields: Field[]; content: { page: number; content: string }[] }>(`/api/documents/${encodeURIComponent(args[0]!)}`);
    show(d);
    for (const c of d.fields) console.log(`    ${c.problem ? t('{field}: {value} (to review, {problem})', { field: c.key, value: c.value, problem: { m: c.problem } }) : t('{field}: {value}', { field: c.key, value: c.value })}`);
    for (const p of d.content) console.log(`\n--- page ${p.page} ---\n${p.content}`);
  } else if (command === 'link') {
    await showLink((await api<{ link: string }>('/api/telegram/link', { method: 'POST' })).link);
  } else if (command === 'accounts') {
    const { accounts } = await api<{ accounts: { id: number; name: string }[] }>('/api/telegram');
    console.log(accounts.map((c) => `${c.id}: ${c.name}`).join('\n') || t('No linked Telegram account.'));
  } else if (command === 'unlink' && args.length === 1) {
    await api(`/api/telegram/accounts/${encodeURIComponent(args[0]!)}`, { method: 'DELETE' });
    console.log(t('Account removed: the bot no longer answers it.'));
  } else if (command === 'forget') {
    await api('/api/account', { method: 'DELETE' });
    console.log(t('Password cleared. Open the web interface to choose a new one.'));
  } else { console.log(t('Commands: send <files…> | search <words…> | show <number> | link | accounts | unlink <number> | forget (the password). Option for send and search: --space=<space>')); process.exitCode = 1; }
};
await inLanguage(systemLanguage(), () => main().catch((e: unknown) => { console.error(toText(e)); process.exitCode = 1; }));
