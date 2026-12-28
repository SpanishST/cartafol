import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { call, read, type Candidate, type Category } from './api.ts';
import { Notice, Field, Dialog, messageOf, useToast, usePage, Thumbnail } from './common.tsx';
import { t } from './i18n.tsx';

/** With chosen spaces, "1,3", the number of documents only counts theirs. */
export const useCategories = (spaces = '') => useQuery({ queryKey: spaces ? ['categories', spaces] : ['categories'], queryFn: read<Category[]>(`/api/categories${spaces ? `?spaces=${spaces}` : ''}`), placeholderData: keepPreviousData });

export const Categories = () => {
  usePage(t('Categories'));
  const { data, error } = useCategories(), [editing, setEditing] = useState<Category | null>(null);
  return <><h1>{t('Categories')}</h1><p className="lead">{t('The AI files each document in one of these categories. It uses the description to choose.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    <div className="two-columns"><div className="table wide"><table className="category-table"><thead><tr><th scope="col">{t('Category')}</th><th scope="col">{t('What goes in it')}</th><th scope="col" className="right">{t('Documents')}</th><th scope="col"><span className="visually-hidden">{t('Action')}</span></th></tr></thead>
      <tbody>{data?.map((d) => <tr key={d.id}><th scope="row">{d.name}</th><td>{d.description}</td><td className="right">{d.documents}</td><td><button type="button" className="button text-link" aria-label={t('Edit {name}', { name: d.name })} onClick={() => setEditing(d)}>{t('Edit')}</button></td></tr>)}</tbody></table></div>
      <Create total={data?.reduce((n, d) => n + d.documents, 0) ?? 0} /></div>
    {editing && data && <Edit key={editing.id} category={editing} all={data} close={() => setEditing(null)} />}</>;
};

const Create = ({ total }: { total: number }) => {
  const client = useQueryClient(), toast = useToast();
  const [name, setName] = useState(''), [description, setDescription] = useState(''), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState<'searching' | 'creating' | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null), [chosen, setChosen] = useState(new Set<number>());
  const n = chosen.size, change = () => { setCandidates(null); setChosen(new Set()); setError(null); };
  const suggest = async () => {
    if (!name.trim() || !description.trim()) { setError(t('First write a name and a description.')); return; }
    setBusy('searching'); setError(null);
    try { const c = await call<Candidate[]>('POST', '/api/categories/candidates', { name, description }); setCandidates(c); setChosen(new Set(c.map((x) => x.id))); } catch (e) { setError(messageOf(e)); }
    setBusy(null);
  };
  const create = async (e: FormEvent) => {
    e.preventDefault(); setBusy('creating'); setError(null);
    try {
      client.setQueryData(['categories'], await call<Category[]>('POST', '/api/categories', { name, description, documents: [...chosen] }));
      void client.invalidateQueries({ queryKey: ['documents'] });
      toast({ text: n ? t('Category “{name}” created, with {n} document.|Category “{name}” created, with {n} documents.', { name: name.trim(), n }) : t('Category “{name}” created.', { name: name.trim() }) });
      setName(''); setDescription(''); change();
    } catch (x) { setError(messageOf(x)); }
    setBusy(null);
  };
  return <form className="card stack" onSubmit={create}><h2>{t('New category')}</h2>
    <Field label={t('Name')}>{(p) => <input {...p} required maxLength={60} value={name} onChange={(e) => { setName(e.target.value); change(); }} />}</Field>
    <Field label={t('What goes in it')} help={t('For example: vet, vaccines, cat insurance')}>{(p) => <input {...p} required maxLength={500} value={description} onChange={(e) => { setDescription(e.target.value); change(); }} />}</Field>
    {total > 0 && !candidates && <button type="button" className="button outline" disabled={!!busy} onClick={() => void suggest()}>{busy === 'searching' ? t('Searching…') : t('Find documents that belong here')}</button>}
    {candidates && (candidates.length ? <fieldset><legend>{t('One document would fit here|{n} documents would fit here', { n: candidates.length })}</legend><p className="muted">{t('Nothing moves without your say-so.')}</p>
      {candidates.map((c) => <label key={c.id} className="candidate"><input type="checkbox" checked={chosen.has(c.id)} onChange={() => { const s = new Set(chosen); if (!s.delete(c.id)) s.add(c.id); setChosen(s); }} /><Thumbnail page={c.first_page} size="mini" /><span className="stack tight"><strong>{c.title}</strong><span className="muted">{[c.sender, t('in {category}', { category: c.category ?? '' })].filter(Boolean).join(', ')}</span></span></label>)}</fieldset>
      : <p role="status">{t('No document already filed would fit better here.')}</p>)}
    {error && <Notice>{error}</Notice>}
    <button className="button filled" disabled={!!busy}>{busy === 'creating' ? t('Creating…') : n ? t('Create and move {n} document|Create and move {n} documents', { n }) : t('Create the category')}</button></form>;
};

const Edit = ({ category: d, all, close }: { category: Category; all: Category[]; close: () => void }) => {
  const client = useQueryClient(), toast = useToast(), others = all.filter((x) => x.id !== d.id);
  const [name, setName] = useState(d.name), [description, setDescription] = useState(d.description), [target, setTarget] = useState(others.find((x) => x.built_in)?.name ?? others[0]?.name ?? ''), [deleting, setDeleting] = useState(false), [error, setError] = useState<string | null>(null);
  const run = async (method: string, url: string, body: unknown, text: string) => {
    try { client.setQueryData(['categories'], await call<Category[]>(method, url, body)); for (const k of ['documents', 'document', 'search']) void client.invalidateQueries({ queryKey: [k] }); toast({ text }); close(); } catch (e) { setError(messageOf(e)); }
  };
  return <Dialog title={deleting ? t('Delete {name}', { name: d.name }) : t('Edit {name}', { name: d.name })} close={close}>{deleting
    ? <form className="stack" onSubmit={(e) => { e.preventDefault(); void run('DELETE', `/api/categories/${d.id}?replacement=${encodeURIComponent(target)}`, undefined, t('Category “{name}” deleted.', { name: d.name })); }}>
      {d.documents ? <Field label={t('Where should its document go?|Where should its {n} documents go?', { n: d.documents })}>{(p) => <select {...p} value={target} onChange={(e) => setTarget(e.target.value)}>{others.map((x) => <option key={x.id}>{x.name}</option>)}</select>}</Field> : <p>{t('This category is empty, no document is affected.')}</p>}
      {error && <Notice>{error}</Notice>}<div className="row"><button className="button danger">{t('Delete the category')}</button><button type="button" className="button plain" onClick={() => setDeleting(false)}>{t('Cancel')}</button></div></form>
    : <form className="stack" onSubmit={(e) => { e.preventDefault(); void run('PATCH', `/api/categories/${d.id}`, { name, description }, t('Category “{name}” updated.', { name: name.trim() })); }}>
      <Field label={t('Name')} help={d.built_in ? t('This category collects whatever fits nowhere else. Its name cannot change.') : undefined}>{(p) => <input {...p} required maxLength={60} readOnly={!!d.built_in} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label={t('What goes in it')} help={t('Applies to future documents. The others stay where they are.')}>{(p) => <input {...p} required maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
      {error && <Notice>{error}</Notice>}<div className="row between"><button className="button filled">{t('Save')}</button>{!d.built_in && <button type="button" className="button plain" onClick={() => setDeleting(true)}>{t('Delete')}</button>}</div></form>}</Dialog>;
};
