import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { appeler, type Espace } from './api.ts';
import { Alerte, Champ, Dialogue, messageDe, useAvis, useEspaces, usePage } from './common.tsx';
import { t } from './i18n.tsx';

export const Espaces = () => {
  usePage(t('Espaces'));
  const { data, error } = useEspaces(), [modifie, setModifie] = useState<Espace | null>(null);
  return <><h1>{t('Espaces')}</h1><p className="chapeau">{t('Un espace tient des documents à part, par exemple les personnels et les professionnels. Dès qu’il y en a deux, Cartafol demande où ranger chaque envoi, et la recherche peut se limiter à l’un d’eux.')}</p>
    {error && <Alerte>{messageDe(error)}</Alerte>}
    <div className="deux"><div className="tableau large"><table className="doms"><thead><tr><th scope="col">{t('Espace')}</th><th scope="col">{t('Usage')}</th><th scope="col" className="droite">{t('Documents')}</th><th scope="col"><span className="cache">{t('Action')}</span></th></tr></thead>
      <tbody>{data?.map((e) => <tr key={e.id}><th scope="row">{e.nom}</th><td>{!!e.protege && t('Reçoit ce qui arrive sans choix d’espace')}</td><td className="droite">{e.documents}</td><td><button type="button" className="bouton lienb" aria-label={t('Modifier {nom}', { nom: e.nom })} onClick={() => setModifie(e)}>{t('Modifier')}</button></td></tr>)}</tbody></table></div>
      <Nouveau seul={data?.length === 1 ? data[0]!.nom : null} /></div>
    {modifie && data && <Modifier key={modifie.id} espace={modifie} tous={data} fermer={() => setModifie(null)} />}</>;
};

/** Enregistre un changement, puis rafraîchit tout ce qui montre un espace. */
const useChanger = () => {
  const client = useQueryClient(), avis = useAvis();
  return async (methode: string, url: string, corps: unknown, texte: string) => {
    client.setQueryData(['espaces'], await appeler<Espace[]>(methode, url, corps));
    for (const k of ['documents', 'document', 'recherche', 'domaines', 'proches']) void client.invalidateQueries({ queryKey: [k] });
    avis({ texte });
  };
};

const Nouveau = ({ seul }: { seul: string | null }) => {
  const changer = useChanger(), [nom, setNom] = useState(''), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState(false);
  const creer = async (e: FormEvent) => {
    e.preventDefault(); setOccupe(true); setErreur(null);
    try { await changer('POST', '/api/espaces', { nom }, t('Espace « {nom} » créé.', { nom: nom.trim() })); setNom(''); } catch (x) { setErreur(messageDe(x)); }
    setOccupe(false);
  };
  return <form className="carte pile" onSubmit={creer}><h2>{t('Nouvel espace')}</h2>
    <Champ label={t('Nom')} aide={seul === null ? undefined : t('Par exemple « Pro ». Vos documents actuels restent dans « {nom} », que vous pouvez renommer.', { nom: seul })}>{(p) => <input {...p} required maxLength={40} value={nom} onChange={(e) => { setNom(e.target.value); setErreur(null); }} />}</Champ>
    {erreur && <Alerte>{erreur}</Alerte>}
    <button className="bouton plein" disabled={occupe}>{t('Créer l’espace')}</button></form>;
};

const Modifier = ({ espace: e, tous, fermer }: { espace: Espace; tous: Espace[]; fermer: () => void }) => {
  const changer = useChanger(), autres = tous.filter((x) => x.id !== e.id);
  const [nom, setNom] = useState(e.nom), [cible, setCible] = useState(autres[0]?.id ?? 0), [supprime, setSupprime] = useState(false), [erreur, setErreur] = useState<string | null>(null);
  const faire = async (...a: Parameters<typeof changer>) => { try { await changer(...a); fermer(); } catch (x) { setErreur(messageDe(x)); } };
  return <Dialogue titre={supprime ? t('Supprimer {nom}', { nom: e.nom }) : t('Modifier {nom}', { nom: e.nom })} fermer={fermer}>{supprime
    ? <form className="pile" onSubmit={(x) => { x.preventDefault(); void faire('DELETE', `/api/espaces/${e.id}?remplacement=${cible}`, undefined, t('Espace « {nom} » supprimé.', { nom: e.nom })); }}>
      <Champ label={e.documents ? t('Où ranger son document ?|Où ranger ses {n} documents ?', { n: e.documents }) : t('Où ranger ce qui arriverait encore pour lui ?')}>{(p) => <select {...p} value={cible} onChange={(x) => setCible(Number(x.target.value))}>{autres.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}</select>}</Champ>
      {erreur && <Alerte>{erreur}</Alerte>}<div className="rangee"><button className="bouton danger">{t('Supprimer l’espace')}</button><button type="button" className="bouton nu" onClick={() => setSupprime(false)}>{t('Annuler')}</button></div></form>
    : <form className="pile" onSubmit={(x) => { x.preventDefault(); void faire('PATCH', `/api/espaces/${e.id}`, { nom }, t('Espace « {nom} » enregistré.', { nom: nom.trim() })); }}>
      <Champ label={t('Nom')}>{(p) => <input {...p} required maxLength={40} value={nom} onChange={(x) => setNom(x.target.value)} />}</Champ>
      {erreur && <Alerte>{erreur}</Alerte>}<div className="rangee entre"><button className="bouton plein">{t('Enregistrer')}</button>{!e.protege && <button type="button" className="bouton nu" onClick={() => setSupprime(true)}>{t('Supprimer')}</button>}</div></form>}</Dialogue>;
};
