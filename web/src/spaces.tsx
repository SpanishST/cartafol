import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { call, type Space } from './api.ts';
import { Notice, Field, Dialog, messageOf, useToast, useSpaces, usePage } from './common.tsx';
import { t } from './i18n.tsx';

export const Spaces = () => {
  usePage(t('Spaces'));
  const { data, error } = useSpaces(), [editing, setEditing] = useState<Space | null>(null);
  return <><h1>{t('Spaces')}</h1><p className="lead">{t('A space keeps some documents apart, for example personal and work ones. As soon as there are two, Cartafol asks where each upload goes, and searches can be limited to one of them.')}</p>
    {error && <Notice>{messageOf(error)}</Notice>}
    <div className="two-columns"><div className="table wide"><table className="category-table"><thead><tr><th scope="col">{t('Space')}</th><th scope="col">{t('Use')}</th><th scope="col" className="right">{t('Documents')}</th><th scope="col"><span className="visually-hidden">{t('Action')}</span></th></tr></thead>
      <tbody>{data?.map((e) => <tr key={e.id}><th scope="row">{e.name}</th><td>{!!e.built_in && t('Receives whatever arrives without a chosen space')}</td><td className="right">{e.documents}</td><td><button type="button" className="button text-link" aria-label={t('Edit {name}', { name: e.name })} onClick={() => setEditing(e)}>{t('Edit')}</button></td></tr>)}</tbody></table></div>
      <Create onlySpace={data?.length === 1 ? data[0]!.name : null} /></div>
    {editing && data && <Edit key={editing.id} space={editing} all={data} close={() => setEditing(null)} />}</>;
};

/** Saves a change, then refreshes everything that shows a space. */
const useChange = () => {
  const client = useQueryClient(), toast = useToast();
  return async (method: string, url: string, body: unknown, text: string) => {
    client.setQueryData(['spaces'], await call<Space[]>(method, url, body));
    for (const k of ['documents', 'document', 'search', 'categories', 'similar']) void client.invalidateQueries({ queryKey: [k] });
    toast({ text });
  };
};

const Create = ({ onlySpace }: { onlySpace: string | null }) => {
  const change = useChange(), [name, setName] = useState(''), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const create = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await change('POST', '/api/spaces', { name }, t('Space “{name}” created.', { name: name.trim() })); setName(''); } catch (x) { setError(messageOf(x)); }
    setBusy(false);
  };
  return <form className="card stack" onSubmit={create}><h2>{t('New space')}</h2>
    <Field label={t('Name')} help={onlySpace === null ? undefined : t('For example “Work”. Your current documents stay in “{name}”, which you can rename.', { name: onlySpace })}>{(p) => <input {...p} required maxLength={40} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} />}</Field>
    {error && <Notice>{error}</Notice>}
    <button className="button filled" disabled={busy}>{t('Create the space')}</button></form>;
};

const Edit = ({ space: e, all, close }: { space: Space; all: Space[]; close: () => void }) => {
  const change = useChange(), others = all.filter((x) => x.id !== e.id);
  const [name, setName] = useState(e.name), [target, setTarget] = useState(others[0]?.id ?? 0), [deleting, setDeleting] = useState(false), [error, setError] = useState<string | null>(null);
  const run = async (...a: Parameters<typeof change>) => { try { await change(...a); close(); } catch (x) { setError(messageOf(x)); } };
  return <Dialog title={deleting ? t('Delete {name}', { name: e.name }) : t('Edit {name}', { name: e.name })} close={close}>{deleting
    ? <form className="stack" onSubmit={(x) => { x.preventDefault(); void run('DELETE', `/api/spaces/${e.id}?replacement=${target}`, undefined, t('Space “{name}” deleted.', { name: e.name })); }}>
      <Field label={e.documents ? t('Where should its document go?|Where should its {n} documents go?', { n: e.documents }) : t('Where should anything still on its way go?')}>{(p) => <select {...p} value={target} onChange={(x) => setTarget(Number(x.target.value))}>{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</Field>
      {error && <Notice>{error}</Notice>}<div className="row"><button className="button danger">{t('Delete the space')}</button><button type="button" className="button plain" onClick={() => setDeleting(false)}>{t('Cancel')}</button></div></form>
    : <form className="stack" onSubmit={(x) => { x.preventDefault(); void run('PATCH', `/api/spaces/${e.id}`, { name }, t('Space “{name}” saved.', { name: name.trim() })); }}>
      <Field label={t('Name')}>{(p) => <input {...p} required maxLength={40} value={name} onChange={(x) => setName(x.target.value)} />}</Field>
      {error && <Notice>{error}</Notice>}<div className="row between"><button className="button filled">{t('Save')}</button>{!e.built_in && <button type="button" className="button plain" onClick={() => setDeleting(true)}>{t('Delete')}</button>}</div></form>}</Dialog>;
};
