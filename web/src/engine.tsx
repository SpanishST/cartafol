import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { call, read, type EngineTest, type Settings } from './api.ts';
import { Notice, Field, Icon, messageOf, useToast, usePage } from './common.tsx';
import { locale, type Language } from '../../core/src/shared/i18n.ts';
import { dollars, parseAmount } from '../../core/src/shared/text.ts';
import { LanguageList, rich, t } from './i18n.tsx';

export const Engine = () => {
  usePage(t('AI engine'));
  const { data, error } = useQuery({ queryKey: ['settings'], queryFn: read<Settings>('/api/settings'), refetchInterval: (q) => (q.state.data?.local_search.state === 'installing' ? 1000 : q.state.data && q.state.data.index.done < q.state.data.index.total ? 3000 : false) });
  return <div className="narrow"><h1>{t('Who reads your documents?')}</h1><p className="lead">{t('The pages, then their text, are sent to the service you choose. This is the only setting you need to get started.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    {!!data?.to_reenter.length && <Notice>{t('The server’s encryption key has changed: enter your keys and tokens again.')}</Notice>}
    {data && <><Key r={data} /><RecordsLanguage r={data} /><Search r={data} /><Budget r={data} /></>}</div>;
};

const useSave = () => {
  const client = useQueryClient();
  return async (p: object) => { const r = await call<Settings>('PATCH', '/api/settings', p); client.setQueryData(['settings'], r); for (const k of ['status', 'uploads']) void client.invalidateQueries({ queryKey: [k] }); return r; };
};

const Key = ({ r }: { r: Settings }) => {
  const client = useQueryClient(), save = useSave(), models = useQuery({ queryKey: ['models', r.url], queryFn: read<string[]>('/api/settings/models'), staleTime: Infinity });
  const [url, setUrl] = useState(r.url), [key, setKey] = useState(''), [model, setModel] = useState(r.model), [text, setText] = useState(r.text_model), [reasoning, setReasoning] = useState(r.reasoning);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [test, setTest] = useState<EngineTest | null>(null);
  const validate = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); setTest(null);
    try { const n = await save({ url, model, text_model: text, reasoning, ...(key ? { key } : {}) }); setUrl(n.url); setKey(''); setTest(await call<EngineTest>('POST', '/api/settings/test')); void client.invalidateQueries({ queryKey: ['settings'] }); } catch (x) { setError(messageOf(x)); }
    setBusy(false);
  };
  return <form className="card stack" onSubmit={validate}><h2>{t('API key')}</h2><p className="muted">{t('OpenRouter, or a service compatible with the OpenAI API. For these requests, OpenRouter only accepts providers that declare they keep no data.')}</p>
    <div className="grid">
      <Field label={t('Service address')}>{(p) => <input {...p} type="url" required value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
      <Field label={t('Key')} help={r.key ? t('A key is saved, it ends in {end}.', { end: r.key }) : undefined}>{(p) => <input {...p} type="password" autoComplete="off" required={!r.key} placeholder={r.key ? t('Leave empty to keep it') : t('Paste your key')} value={key} onChange={(e) => setKey(e.target.value)} />}</Field>
      <Field label={t('Model for reading images')}>{(p) => <input {...p} list="models" required value={model} onChange={(e) => setModel(e.target.value)} />}</Field>
      <Field label={t('Model for filing')}>{(p) => <input {...p} placeholder={t('The same')} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      <Field label={t('Reasoning')} help={t('Some models refuse “None”. “Light” is slower and more expensive.')}>{(p) => <select {...p} value={reasoning} onChange={(e) => setReasoning(e.target.value as Settings['reasoning'])}><option value="none">{t('None')}</option><option value="low">{t('Light')}</option><option value="medium">{t('Medium')}</option><option value="high">{t('Deep')}</option></select>}</Field>
    </div><datalist id="models">{models.data?.map((m) => <option key={m} value={m} />)}</datalist>
    <div className="row"><button className="button filled" disabled={busy}>{busy ? t('Reading the sample invoice…') : t('Save and test')}</button></div>
    {error && <Notice>{error}</Notice>}
    {test && !test.ok && <Notice>{t('Settings saved, but the test fails. {error}', { error: test.error })}</Notice>}
    {test?.ok && <Notice tone={test.amount_read && test.date_read && !test.search_error ? 'good' : 'info'}><div className="stack tight"><strong className="row tight">{test.amount_read && test.date_read && <Icon name="check" />}{test.amount_read && test.date_read ? t('The sample invoice was read correctly') : t('The model answers, but misreads the sample invoice')}</strong>
      <span>{t('“{title}”, in {category}.', { title: test.title, category: test.category })} {test.amount_read ? t('Correct amount.') : t('Wrong amount.')} {test.date_read ? t('Correct date.') : t('Wrong date.')} {test.seconds.toLocaleString(locale(), { maximumFractionDigits: 1 })}{'\u00a0'}s, {dollars(test.cost)}.</span>
      {test.search_error && <span>{t('Search by meaning does not work: {error}', { error: test.search_error })}</span>}</div></Notice>}</form>;
};

/** A single language for the whole household: the records are shared, unlike the language of the interface. */
const RecordsLanguage = ({ r }: { r: Settings }) => {
  const client = useQueryClient(), save = useSave(), toast = useToast();
  const choose = async (language: Language) => { try { await save({ language }); for (const k of ['categories', 'spaces', 'documents', 'document']) void client.invalidateQueries({ queryKey: [k] }); toast({ text: t('Language of your records saved.') }); } catch (e) { toast({ text: messageOf(e), error: true }); } };
  return <section aria-labelledby="t-language"><h2 id="t-language">{t('Language of your records')}</h2><p className="muted">{t('The AI writes titles and descriptions in this language, for everyone. Applies to future documents. The starting categories you have not changed are translated too.')}</p>
    <div className="grid single"><Field label={t('Titles and descriptions in')}>{(p) => <LanguageList {...p} value={r.language} choose={(l) => void choose(l)} />}</Field></div></section>;
};

/** Measured in the Docker image, while indexing. */
const LOCAL_MEMORY = 450, GEMMA_TERMS = 'https://ai.google.dev/gemma/terms', mb = (n: number) => Math.round(n / 1e6).toLocaleString(locale());

const Search = ({ r }: { r: Settings }) => {
  const client = useQueryClient(), save = useSave(), toast = useToast(), ready = r.index.done >= r.index.total;
  const [m, setM] = useState(r.search_model), local = r.local_search, installing = local.state === 'installing', [where, setWhere] = useState<'same' | 'other' | 'local'>(installing || r.search_url === 'local' ? 'local' : r.search_url ? 'other' : 'same'), separate = where === 'other', [url, setUrl] = useState(r.search_url === 'local' ? '' : r.search_url), [key, setKey] = useState('');
  const [busy, setBusy] = useState(false), [test, setTest] = useState<{ error: string | null; saved: boolean } | null>(null);
  const validate = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setTest(null);
    let saved = false;
    try {
      if (where === 'local') {
        let n = await call<Settings>('POST', '/api/settings/local-search');
        for (; n.local_search.state === 'installing'; n = await read<Settings>('/api/settings')()) { client.setQueryData(['settings'], n); await new Promise((f) => setTimeout(f, 700)); }
        client.setQueryData(['settings'], n);
        if (n.local_search.error) throw new Error(n.local_search.error);
        // Another choice was made elsewhere during the download.
        if (n.search_url !== 'local') { setBusy(false); return; }
        saved = true;
      } else { const n = await save({ search_model: m, search_url: separate ? url : '', ...(separate && key ? { search_key: key } : {}) }); saved = true; setUrl(n.search_url); }
      setKey('');
      setTest({ ...await call<{ error: string | null }>('POST', '/api/settings/test-search'), saved }); void client.invalidateQueries({ queryKey: ['settings'] });
    } catch (x) { setTest({ error: messageOf(x), saved }); }
    setBusy(false);
  };
  const indexState = !r.index.total ? t('No documents to index.') : ready ? t('{n} passage indexed.|{n} passages indexed.', { n: r.index.total }) : t('Indexing: {done} passages out of {total}.', { done: r.index.done, total: r.index.total });
  const rebuild = async () => { try { client.setQueryData(['settings'], await call<Settings>('POST', '/api/settings/index')); toast({ text: t('The index is being rebuilt.') }); } catch (e) { toast({ text: messageOf(e), error: true }); } };
  return <section aria-labelledby="t-meaning"><h2 id="t-meaning">{t('Search by meaning')}</h2><p className="muted">{t('It finds a document described in words other than its own. Changing the model rebuilds the whole index.')}</p>
    <form className="stack" onSubmit={validate}><div className="grid">
      <Field label={t('Service')} help={where === 'local' ? t('Your searches and the text of the documents stay on this server for this step.') : separate ? t('It receives the text of the documents and your searches.') : r.url}>{(p) => <select {...p} value={where} disabled={busy} onChange={(e) => { setWhere(e.target.value as typeof where); setTest(null); }}><option value="same">{t('Same as for reading documents')}</option><option value="other">{t('Another service')}</option><option value="local">{t('On this server')}</option></select>}</Field>
      {separate && <><Field label={t('Service address')}>{(p) => <input {...p} type="url" required placeholder="https://api.openai.com/v1" value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
        <Field label={t('Key')} help={r.search_key ? t('A key is saved, it ends in {end}.', { end: r.search_key }) : undefined}>{(p) => <input {...p} type="password" autoComplete="off" required={!r.search_key} placeholder={r.search_key ? t('Leave empty to keep it') : t('Paste your key')} value={key} onChange={(e) => setKey(e.target.value)} />}</Field></>}
      {where !== 'local' && <Field label={t('Model')} help={indexState}>{(p) => <input {...p} required value={m} onChange={(e) => setM(e.target.value)} />}</Field>}
    </div>
    {where === 'local' && <><p>{t('The EmbeddingGemma model is downloaded once from Hugging Face ({size} MB). It then runs on the processor of this server, with about {memory} MB of memory, and finds a little less well than the default online model.', { size: mb(local.total), memory: LOCAL_MEMORY })} {local.state !== 'ready' && rich(t('By installing it, you accept the <a>Gemma terms of use</a>.'), { a: (x) => <a href={GEMMA_TERMS} target="_blank" rel="noreferrer">{x}</a> })}</p>
      {installing ? <div className="stack tight"><progress max={local.total} value={local.done} aria-labelledby="t-download" /><span id="t-download" className="muted">{t('Downloading: {done} of {total} MB.', { done: mb(local.done), total: mb(local.total) })}</span></div> : r.search_url === 'local' && <p className="muted">{indexState}</p>}</>}
    <div className="row"><button className="button outline" disabled={busy || installing}>{busy && !installing ? t('Testing…') : where === 'local' && local.state !== 'ready' ? t('Install and test') : t('Save and test')}</button><button type="button" className="button plain" disabled={!r.index.total} onClick={() => void rebuild()}>{t('Rebuild the index')}</button></div>
    {test && (test.error === null ? <Notice tone="good">{t('Settings saved, search by meaning works.')}</Notice> : <Notice>{test.saved ? t('Settings saved, but the test fails. {error}', { error: test.error }) : test.error}</Notice>)}</form></section>;
};

const Budget = ({ r }: { r: Settings }) => {
  const save = useSave(), toast = useToast(), [typed, setTyped] = useState(r.limit.toLocaleString(locale(), { useGrouping: false })), v = Number(parseAmount(typed) ?? NaN), valid = v >= 0;
  return <section aria-labelledby="t-limit"><h2 id="t-limit">{t('Spending limit')}</h2><p className="muted">{t('This month: {spent} of {limit}. Once the limit is reached, new documents are kept and wait for the next month, or for a higher limit.', { spent: dollars(r.spent), limit: dollars(r.limit) })}</p>
    <meter min={0} max={Math.max(r.limit, 0.01)} value={r.spent} high={r.limit * 0.8} aria-label={t('Spending this month')} />
    <form className="grid" onSubmit={(e) => { e.preventDefault(); if (valid) void save({ limit: v }).then(() => toast({ text: t('Limit saved.') })).catch((x) => toast({ text: messageOf(x), error: true })); }}>
      <Field label={t('Maximum spending per month, in dollars')} error={valid ? null : t('Write a number, for example 5')}>{(p) => <input {...p} inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field><div className="row bottom"><button className="button outline" disabled={!valid || v === r.limit}>{t('Save')}</button></div></form></section>;
};
