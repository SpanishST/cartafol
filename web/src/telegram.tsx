import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { appeler, lire, type Telegram as Etat } from './api.ts';
import { Alerte, Champ, Icone, messageDe, useAvis, usePage } from './common.tsx';
import { ChoixLangue, riche, t } from './i18n.tsx';
import { heure, jour } from '../../core/src/shared/text.ts';

const ETATS: Record<Etat['etat'], string> = { arrete: '', connexion: t('Connexion à Telegram…'), connecte: '', injoignable: t('Telegram est injoignable depuis ce serveur. Nouveaux essais en cours.'), refuse: t('Telegram refuse ce jeton. Collez-en un nouveau.') };

export const Telegram = () => {
  usePage('Telegram');
  const client = useQueryClient(), avis = useAvis(), [lien, setLien] = useState<{ lien: string; qr: string; expire: string } | null>(null);
  const { data, error } = useQuery({ queryKey: ['telegram'], queryFn: lire<Etat>('/api/telegram'), refetchInterval: (q) => (lien ? 2000 : q.state.data?.actif && q.state.data.etat !== 'connecte' ? 3000 : false) });
  const [jeton, setJeton] = useState(''), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState(false);
  const n = data?.comptes.length ?? 0, avant = useRef(n);
  useEffect(() => { if (lien && n > avant.current) { setLien(null); avis({ texte: t('{nom} peut maintenant écrire au bot.', { nom: data!.comptes.at(-1)!.nom }) }); } avant.current = n; }, [n, lien, data, avis]);
  const regler = async (valeur: string) => {
    setOccupe(true); setErreur(null); setLien(null);
    try { client.setQueryData(['telegram'], await appeler<Etat>('PUT', '/api/telegram/jeton', { jeton: valeur })); setJeton(''); void client.invalidateQueries({ queryKey: ['telegram'] }); } catch (e) { setErreur(messageDe(e)); }
    setOccupe(false);
  };
  const essayer = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { avis({ texte: messageDe(e), erreur: true }); } void client.invalidateQueries({ queryKey: ['telegram'] }); };
  const effacer = data?.effacer ?? false;
  return <div className="etroit"><h1>{t('Utiliser Cartafol depuis Telegram')}</h1><p className="chapeau">{t('Envoyez vos photos à votre propre bot et retrouvez vos documents dans la conversation, sans ouvrir de port sur votre réseau.')}</p>
    {error && <Alerte>{messageDe(error)}</Alerte>}
    {data && <><ol className="etapes">
      <li className="carte"><span aria-hidden="true">1</span><div className="pile"><h2>{data.actif ? t('Votre bot') : t('Créez votre bot')}</h2>
        {data.actif && data.etat === 'connecte' && <p className="bien"><Icone nom="check" />{t('Connecté : {bot}', { bot: `@${data.bot}` })}</p>}
        {ETATS[data.etat] && <Alerte ton={data.etat === 'connexion' ? 'info' : 'erreur'}>{ETATS[data.etat]}</Alerte>}
        {!data.actif && <p>{riche(t('Dans Telegram, écrivez <s>/newbot</s> à @BotFather, puis collez ici le jeton reçu.'), { s: (x) => <strong>{x}</strong> })}</p>}
        <form className="rangee bas" onSubmit={(e: FormEvent) => { e.preventDefault(); void regler(jeton); }}><Champ label={data.actif ? t('Changer de jeton') : t('Jeton du bot')} erreur={erreur}>{(p) => <input {...p} type="password" autoComplete="off" required placeholder="123456:ABC-DEF…" value={jeton} onChange={(e) => setJeton(e.target.value)} />}</Champ><button className="bouton contour" disabled={occupe}>{occupe ? t('Vérification…') : t('Vérifier')}</button>{data.actif && <button type="button" className="bouton nu" disabled={occupe} onClick={() => void regler('')}>{t('Arrêter le bot')}</button>}</form></div></li>
      <li className="carte"><span aria-hidden="true">2</span><div className="pile"><h2>{t('Reliez votre compte')}</h2>
        {!data.actif ? <p className="discret">{t('Dès que le bot est connecté.')}</p> : <>
          {lien ? <div className="liaison"><img width={164} height={164} alt={t('Code à scanner pour relier un compte Telegram')} src={`data:image/svg+xml;utf8,${encodeURIComponent(lien.qr)}`} /><div><p>{t('Visez ce code avec votre téléphone, puis touchez « Démarrer ». Il sert une seule fois, jusqu’à {heure}.', { heure: heure(lien.expire) })}</p><p><a href={lien.lien} target="_blank" rel="noreferrer">{t('Ouvrir sur cet appareil')}</a></p><p className="discret" role="status">{t('En attente du compte…')}</p></div></div>
            : <div><button type="button" className={`bouton ${n ? 'contour' : 'plein'}`} disabled={data.etat !== 'connecte'} onClick={() => void essayer(async () => setLien(await appeler('POST', '/api/telegram/lien')))}>{n ? t('Relier un autre compte') : t('Afficher le code')}</button></div>}
          {n > 0 && <ul className="comptes">{data.comptes.map((c) => <li key={c.id}><span><strong>{c.nom}</strong><br /><span className="discret">{t('Relié le {jour}', { jour: jour(c.relie_le) })}</span></span><button type="button" className="bouton lienb" aria-label={t('Retirer l’accès de {nom}', { nom: c.nom })} onClick={() => void essayer(() => appeler('DELETE', `/api/telegram/comptes/${c.id}`))}>{t('Retirer')}</button></li>)}</ul>}
          <p className="discret">{t('Le bot ne répond à personne d’autre. Chaque compte relié voit tous les documents.')}</p></>}</div></li></ol>
      <section aria-labelledby="t-conf"><h2 id="t-conf">{t('Confidentialité')}</h2><p>{t('Vos photos passent par les serveurs de Telegram, sans chiffrement de bout en bout. Pour un document sensible, utilisez plutôt cette interface.')}</p>
        <label className="bascule"><span><strong>{t('Effacer les photos de la conversation')}</strong><span className="discret">{t('Dès que le document est classé. L’original reste dans Cartafol.')}</span></span><input type="checkbox" role="switch" checked={effacer} onChange={() => void essayer(async () => { client.setQueryData(['telegram'], { ...data, effacer: !effacer }); client.setQueryData(['telegram'], await appeler<Etat>('PATCH', '/api/telegram', { effacer: !effacer })); })} /></label></section></>}</div>;
};

export const Compte = () => {
  usePage(t('Compte'));
  const client = useQueryClient(), avis = useAvis(), [ancien, setAncien] = useState(''), [nouveau, setNouveau] = useState(''), [erreur, setErreur] = useState<string | null>(null);
  const changer = async (e: FormEvent) => { e.preventDefault(); setErreur(null); try { await appeler('PATCH', '/api/compte', { ancien, nouveau }); setAncien(''); setNouveau(''); avis({ texte: t('Mot de passe changé. Les autres navigateurs sont déconnectés, les téléphones restent reliés.') }); } catch (x) { setErreur(messageDe(x)); } };
  return <div className="etroit"><h1>{t('Compte')}</h1>
    <form className="carte pile" onSubmit={changer}><h2>{t('Changer de mot de passe')}</h2><div className="grille"><Champ label={t('Mot de passe actuel')}>{(p) => <input {...p} type="password" required autoComplete="current-password" value={ancien} onChange={(e) => setAncien(e.target.value)} />}</Champ><Champ label={t('Nouveau mot de passe')} aide={t('8 caractères au moins')}>{(p) => <input {...p} type="password" required minLength={8} autoComplete="new-password" value={nouveau} onChange={(e) => setNouveau(e.target.value)} />}</Champ></div>{erreur && <Alerte>{erreur}</Alerte>}<div><button className="bouton plein">{t('Changer')}</button></div></form>
    <section><h2>{t('Ce navigateur')}</h2><div className="grille seule"><Champ label={t('Langue de l’interface')}>{(p) => <ChoixLangue id={p.id} />}</Champ></div><button type="button" className="bouton contour" onClick={() => void appeler('DELETE', '/api/session').then(() => { client.clear(); location.assign('/'); }).catch((e) => avis({ texte: messageDe(e), erreur: true }))}>{t('Se déconnecter')}</button></section></div>;
};
