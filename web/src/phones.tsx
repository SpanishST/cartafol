import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { heure, jour } from '../../core/src/shared/text.ts';
import { appeler, lire, type Appareils } from './api.ts';
import { t } from './i18n.tsx';
import { Alerte, Champ, messageDe, useAvis, usePage } from './common.tsx';

const LOCAL = /^https?:\/\/(localhost|127\.|\[::1\])/;

export const Telephones = () => {
  usePage(t('Téléphones'));
  const client = useQueryClient(), avis = useAvis(), [lien, setLien] = useState<{ lien: string; qr: string; expire: string } | null>(null);
  const { data, error } = useQuery({ queryKey: ['appareils'], queryFn: lire<Appareils>('/api/appareils'), refetchInterval: lien ? 2000 : false });
  const [saisie, setSaisie] = useState<string | null>(null), [erreur, setErreur] = useState<string | null>(null);
  // « localhost » désigne le téléphone lui-même quand c'est lui qui lit l'adresse.
  const adresse = saisie ?? (LOCAL.test(location.origin) ? data?.adresses[0] ?? '' : location.origin);
  const n = data?.appareils.length ?? 0, avant = useRef(n);
  useEffect(() => { if (lien && n > avant.current) { setLien(null); avis({ texte: t('{nom} est relié.', { nom: data!.appareils.at(-1)!.nom }) }); } avant.current = n; }, [n, lien, data, avis]);
  const afficher = async (e: FormEvent) => {
    e.preventDefault(); setErreur(null);
    if (LOCAL.test(adresse)) { setErreur(t('Un téléphone ne peut pas joindre « localhost ». Indiquez l’adresse de ce serveur sur votre réseau.')); return; }
    try { setLien(await appeler('POST', '/api/appareils/lien', { adresse })); } catch (x) { setErreur(messageDe(x)); }
  };
  const retirer = async (id: number) => { try { await appeler('DELETE', `/api/appareils/${id}`); } catch (e) { avis({ texte: messageDe(e), erreur: true }); } void client.invalidateQueries({ queryKey: ['appareils'] }); };
  return <div className="etroit"><h1>{t('Relier un téléphone')}</h1><p className="chapeau">{t('L’app Cartafol pour Android scanne vos papiers, les envoie ici et retrouve vos documents.')}</p>
    {error && <Alerte>{messageDe(error)}</Alerte>}
    {data && <><section className="carte pile" aria-label={t('Liaison')}>
      {lien ? <div className="liaison"><img width={196} height={196} alt={t('Code à scanner avec l’app Cartafol')} src={`data:image/svg+xml;utf8,${encodeURIComponent(lien.qr)}`} /><div><p>{t('Ouvrez l’app Cartafol et visez ce code. Il sert une seule fois, jusqu’à {heure}.', { heure: heure(lien.expire) })}</p><p className="discret" role="status">{t('En attente du téléphone…')}</p><div><button type="button" className="bouton nu" onClick={() => setLien(null)}>{t('Annuler')}</button></div></div></div>
        : <form className="rangee bas" onSubmit={(e) => void afficher(e)}><Champ label={t('Adresse que le téléphone utilisera')} erreur={erreur} aide={adresse.startsWith('http://') ? t('Cette adresse n’est pas chiffrée : gardez-la pour votre réseau, à la maison.') : undefined}>{(p) => <input {...p} type="url" required list="adresses" value={adresse} onChange={(e) => setSaisie(e.target.value)} />}</Champ><button className="bouton plein">{t('Afficher le code')}</button><datalist id="adresses">{data.adresses.map((a) => <option key={a} value={a} />)}</datalist></form>}
    </section>
    <section aria-labelledby="t-relies"><h2 id="t-relies">{t('Téléphones reliés')}</h2>{n ? <ul className="comptes">{data.appareils.map((a) => <li key={a.id}><span><strong>{a.nom}</strong><br /><span className="discret">{t('Relié le {jour}, vu le {vu}', { jour: jour(a.relie_le), vu: jour(a.vu_le) })}</span></span><button type="button" className="bouton lienb" aria-label={t('Retirer {nom}', { nom: a.nom })} onClick={() => void retirer(a.id)}>{t('Retirer')}</button></li>)}</ul> : <p className="discret">{t('Aucun pour l’instant.')}</p>}
      <p className="discret">{t('Un téléphone relié voit tous les documents, mais ne peut pas changer les réglages du serveur. S’il est perdu, retirez-le ici.')}</p></section></>}</div>;
};
