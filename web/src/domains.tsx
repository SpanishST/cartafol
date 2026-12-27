import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { appeler, lire, type Candidat, type Domaine } from './api.ts';
import { Alerte, Champ, Dialogue, messageDe, useAvis, usePage, Vignette } from './common.tsx';
import { t } from './i18n.tsx';

/** Avec des espaces choisis, « 1,3 », le nombre de documents ne compte que les leurs. */
export const useDomaines = (espaces = '') => useQuery({ queryKey: espaces ? ['domaines', espaces] : ['domaines'], queryFn: lire<Domaine[]>(`/api/domaines${espaces ? `?espaces=${espaces}` : ''}`), placeholderData: keepPreviousData });

export const Domaines = () => {
  usePage(t('Domaines'));
  const { data, error } = useDomaines(), [modifie, setModifie] = useState<Domaine | null>(null);
  return <><h1>{t('Domaines')}</h1><p className="chapeau">{t('L’IA range chaque document dans un de ces domaines. Elle se sert de la description pour choisir.')}</p>
    {error && <Alerte>{messageDe(error)}</Alerte>}
    <div className="deux"><div className="tableau large"><table className="doms"><thead><tr><th scope="col">{t('Domaine')}</th><th scope="col">{t('Ce qu’on y range')}</th><th scope="col" className="droite">{t('Documents')}</th><th scope="col"><span className="cache">{t('Action')}</span></th></tr></thead>
      <tbody>{data?.map((d) => <tr key={d.id}><th scope="row">{d.nom}</th><td>{d.description}</td><td className="droite">{d.documents}</td><td><button type="button" className="bouton lienb" aria-label={t('Modifier {nom}', { nom: d.nom })} onClick={() => setModifie(d)}>{t('Modifier')}</button></td></tr>)}</tbody></table></div>
      <Nouveau total={data?.reduce((n, d) => n + d.documents, 0) ?? 0} /></div>
    {modifie && data && <Modifier key={modifie.id} domaine={modifie} tous={data} fermer={() => setModifie(null)} />}</>;
};

const Nouveau = ({ total }: { total: number }) => {
  const client = useQueryClient(), avis = useAvis();
  const [nom, setNom] = useState(''), [description, setDescription] = useState(''), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState<'cherche' | 'cree' | null>(null);
  const [candidats, setCandidats] = useState<Candidat[] | null>(null), [choisis, setChoisis] = useState(new Set<number>());
  const n = choisis.size, change = () => { setCandidats(null); setChoisis(new Set()); setErreur(null); };
  const proposer = async () => {
    if (!nom.trim() || !description.trim()) { setErreur(t('Écrivez d’abord un nom et une description.')); return; }
    setOccupe('cherche'); setErreur(null);
    try { const c = await appeler<Candidat[]>('POST', '/api/domaines/candidats', { nom, description }); setCandidats(c); setChoisis(new Set(c.map((x) => x.id))); } catch (e) { setErreur(messageDe(e)); }
    setOccupe(null);
  };
  const creer = async (e: FormEvent) => {
    e.preventDefault(); setOccupe('cree'); setErreur(null);
    try {
      client.setQueryData(['domaines'], await appeler<Domaine[]>('POST', '/api/domaines', { nom, description, documents: [...choisis] }));
      void client.invalidateQueries({ queryKey: ['documents'] });
      avis({ texte: n ? t('Domaine « {nom} » créé, avec {n} document.|Domaine « {nom} » créé, avec {n} documents.', { nom: nom.trim(), n }) : t('Domaine « {nom} » créé.', { nom: nom.trim() }) });
      setNom(''); setDescription(''); change();
    } catch (x) { setErreur(messageDe(x)); }
    setOccupe(null);
  };
  return <form className="carte pile" onSubmit={creer}><h2>{t('Nouveau domaine')}</h2>
    <Champ label={t('Nom')}>{(p) => <input {...p} required maxLength={60} value={nom} onChange={(e) => { setNom(e.target.value); change(); }} />}</Champ>
    <Champ label={t('Ce qu’on y range')} aide={t('Par exemple : vétérinaire, vaccins, assurance du chat')}>{(p) => <input {...p} required maxLength={500} value={description} onChange={(e) => { setDescription(e.target.value); change(); }} />}</Champ>
    {total > 0 && !candidats && <button type="button" className="bouton contour" disabled={!!occupe} onClick={() => void proposer()}>{occupe === 'cherche' ? t('Recherche…') : t('Chercher des documents à y ranger')}</button>}
    {candidats && (candidats.length ? <fieldset><legend>{t('Un document irait bien ici|{n} documents iraient bien ici', { n: candidats.length })}</legend><p className="discret">{t('Rien ne bouge sans votre accord.')}</p>
      {candidats.map((c) => <label key={c.id} className="candidat"><input type="checkbox" checked={choisis.has(c.id)} onChange={() => { const s = new Set(choisis); if (!s.delete(c.id)) s.add(c.id); setChoisis(s); }} /><Vignette page={c.premiere_page} taille="mini" /><span className="pile serre"><strong>{c.titre}</strong><span className="discret">{[c.emetteur, t('dans {domaine}', { domaine: c.domaine ?? '' })].filter(Boolean).join(', ')}</span></span></label>)}</fieldset>
      : <p role="status">{t('Aucun document déjà rangé n’irait mieux ici.')}</p>)}
    {erreur && <Alerte>{erreur}</Alerte>}
    <button className="bouton plein" disabled={!!occupe}>{occupe === 'cree' ? t('Création…') : n ? t('Créer et déplacer {n} document|Créer et déplacer {n} documents', { n }) : t('Créer le domaine')}</button></form>;
};

const Modifier = ({ domaine: d, tous, fermer }: { domaine: Domaine; tous: Domaine[]; fermer: () => void }) => {
  const client = useQueryClient(), avis = useAvis(), autres = tous.filter((x) => x.id !== d.id);
  const [nom, setNom] = useState(d.nom), [description, setDescription] = useState(d.description), [cible, setCible] = useState(autres.find((x) => x.protege)?.nom ?? autres[0]?.nom ?? ''), [supprime, setSupprime] = useState(false), [erreur, setErreur] = useState<string | null>(null);
  const faire = async (methode: string, url: string, corps: unknown, texte: string) => {
    try { client.setQueryData(['domaines'], await appeler<Domaine[]>(methode, url, corps)); for (const k of ['documents', 'document', 'recherche']) void client.invalidateQueries({ queryKey: [k] }); avis({ texte }); fermer(); } catch (e) { setErreur(messageDe(e)); }
  };
  return <Dialogue titre={supprime ? t('Supprimer {nom}', { nom: d.nom }) : t('Modifier {nom}', { nom: d.nom })} fermer={fermer}>{supprime
    ? <form className="pile" onSubmit={(e) => { e.preventDefault(); void faire('DELETE', `/api/domaines/${d.id}?remplacement=${encodeURIComponent(cible)}`, undefined, t('Domaine « {nom} » supprimé.', { nom: d.nom })); }}>
      {d.documents ? <Champ label={t('Où ranger son document ?|Où ranger ses {n} documents ?', { n: d.documents })}>{(p) => <select {...p} value={cible} onChange={(e) => setCible(e.target.value)}>{autres.map((x) => <option key={x.id}>{x.nom}</option>)}</select>}</Champ> : <p>{t('Ce domaine est vide, aucun document n’est touché.')}</p>}
      {erreur && <Alerte>{erreur}</Alerte>}<div className="rangee"><button className="bouton danger">{t('Supprimer le domaine')}</button><button type="button" className="bouton nu" onClick={() => setSupprime(false)}>{t('Annuler')}</button></div></form>
    : <form className="pile" onSubmit={(e) => { e.preventDefault(); void faire('PATCH', `/api/domaines/${d.id}`, { nom, description }, t('Domaine « {nom} » modifié.', { nom: nom.trim() })); }}>
      <Champ label={t('Nom')} aide={d.protege ? t('Ce domaine recueille ce qui n’entre nulle part. Il garde son nom.') : undefined}>{(p) => <input {...p} required maxLength={60} readOnly={!!d.protege} value={nom} onChange={(e) => setNom(e.target.value)} />}</Champ>
      <Champ label={t('Ce qu’on y range')} aide={t('Vaut pour les prochains documents. Les autres ne bougent pas.')}>{(p) => <input {...p} required maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}</Champ>
      {erreur && <Alerte>{erreur}</Alerte>}<div className="rangee entre"><button className="bouton plein">{t('Enregistrer')}</button>{!d.protege && <button type="button" className="bouton nu" onClick={() => setSupprime(true)}>{t('Supprimer')}</button>}</div></form>}</Dialogue>;
};
