import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Redirect, Route, Switch, useLocation, useSearch } from 'wouter';
import { appeler, lire, surExpiration, type Envoi, type Resume, type Session } from './api.ts';
import { Alerte, Champ, espacesDe, FournisseurAjout, FournisseurAvis, Icone, messageDe, usePage, type NomIcone } from './common.tsx';
import { Documents, Recherche } from './documents.tsx';
import { Domaines, useDomaines } from './domains.tsx';
import { Fiche } from './document.tsx';
import { Espaces } from './spaces.tsx';
import { ChoixLangue, langue, riche, t } from './i18n.tsx';
import { LANGUES, type Langue } from '../../core/src/shared/i18n.ts';
import { Moteur } from './engine.tsx';
import { Compte, Telegram } from './telegram.tsx';
import { Telephones } from './phones.tsx';

export const App = () => {
  const client = useQueryClient();
  useEffect(() => { surExpiration.faire = () => void client.invalidateQueries({ queryKey: ['session'] }); }, [client]);
  const s = useQuery({ queryKey: ['session'], queryFn: lire<Session>('/api/session') });
  if (s.error && !s.data) return <main className="seul"><h1>Cartafol</h1><Alerte>{messageDe(s.error)}</Alerte><button type="button" className="bouton plein" onClick={() => void s.refetch()}>{t('Réessayer')}</button></main>;
  if (!s.data) return null;
  if (!s.data.connecte) return <Connexion nouveau={!s.data.configure} />;
  if (!s.data.langue_choisie) return <LangueDepart />;
  return <FournisseurAvis><FournisseurAjout><Cadre><Switch>
    <Route path="/"><Documents /></Route>
    <Route path="/search"><Recherche /></Route>
    <Route path="/review"><Verifier /></Route>
    <Route path="/documents/:id">{({ id }) => <Fiche key={id} id={Number(id)} />}</Route>
    <Route path="/domains"><Domaines /></Route>
    <Route path="/spaces"><Espaces /></Route>
    <Route path="/engine"><Moteur /></Route>
    <Route path="/telegram"><Telegram /></Route>
    <Route path="/phones"><Telephones /></Route>
    <Route path="/account"><Compte /></Route>
    <Route><Introuvable /></Route>
  </Switch></Cadre></FournisseurAjout></FournisseurAvis>;
};

const Connexion = ({ nouveau }: { nouveau: boolean }) => {
  const client = useQueryClient(), [mdp, setMdp] = useState(''), [encore, setEncore] = useState(''), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState(false);
  usePage(nouveau ? t('Bienvenue') : t('Connexion'));
  const valider = async (e: FormEvent) => {
    e.preventDefault();
    if (nouveau && mdp.length < 8) { setErreur(t('Choisissez au moins 8 caractères.')); return; }
    if (nouveau && mdp !== encore) { setErreur(t('Les deux mots de passe sont différents.')); return; }
    setOccupe(true); setErreur(null);
    try { client.setQueryData(['session'], await appeler<Session>('POST', '/api/session', { motdepasse: mdp })); } catch (x) { setErreur(messageDe(x)); setOccupe(false); }
  };
  return <main className="seul"><form onSubmit={valider} className="carte pile">
    <div className="marque"><img src="/icon.svg" alt="" />Cartafol</div>
    <h1>{nouveau ? t('Choisissez un mot de passe') : t('Connectez-vous')}</h1>
    {nouveau && <p className="discret">{t('Il protège l’accès à vos documents. Vous le retaperez rarement : la connexion est gardée 90 jours sur cet appareil.')}</p>}
    <Champ label={t('Mot de passe')} erreur={erreur}>{(p) => <input {...p} type="password" autoFocus required autoComplete={nouveau ? 'new-password' : 'current-password'} value={mdp} onChange={(e) => setMdp(e.target.value)} />}</Champ>
    {nouveau && <Champ label={t('Le même, pour vérifier')}>{(p) => <input {...p} type="password" required autoComplete="new-password" value={encore} onChange={(e) => setEncore(e.target.value)} />}</Champ>}
    <button className="bouton plein" disabled={occupe}>{nouveau ? t('Continuer') : t('Se connecter')}</button>
    {!nouveau && <details><summary>{t('Mot de passe oublié')}</summary><p>{riche(t('Sur le serveur, lancez <c>npm run cli oublier</c>, puis rechargez cette page.'), { c: (x) => <code>{x}</code> })}</p></details>}
  </form><div className="langue"><ChoixLangue label={t('Langue')} /></div></main>;
};

/** Ce que chaque langue donne, montré avant de choisir. */
const EXEMPLES: Record<Langue, { domaines: string; titre: string }> = {
  fr: { domaines: 'Logement, Santé, Banque…', titre: '«\u00a0Facture d’électricité de mars\u00a0»' },
  en: { domaines: 'Housing, Health, Bank…', titre: '“March electricity bill”' },
};
/** Juste après le premier mot de passe. Revient tant que rien n'est choisi, même après un rechargement. */
const LangueDepart = () => {
  const client = useQueryClient(), [choix, setChoix] = useState<Langue>(langue), [erreur, setErreur] = useState<string | null>(null), [occupe, setOccupe] = useState(false);
  usePage(t('Langue des fiches'));
  const valider = async (e: FormEvent) => {
    e.preventDefault(); setOccupe(true); setErreur(null);
    try { await appeler('PATCH', '/api/reglages', { langue: choix }); client.setQueryData<Session>(['session'], { configure: true, connecte: true, langue_choisie: true }); } catch (x) { setErreur(messageDe(x)); setOccupe(false); }
  };
  return <main className="seul"><form onSubmit={valider} className="carte pile">
    <div className="marque"><img src="/icon.svg" alt="" />Cartafol</div>
    <h1 id="t-depart">{t('Dans quelle langue ranger vos documents ?')}</h1>
    <p className="discret">{t('Les domaines, l’espace de départ, et les titres écrits par l’IA seront dans cette langue, pour tout le monde. Le contenu de vos documents n’est pas traduit.')}</p>
    <fieldset className="pile langues" aria-labelledby="t-depart">{(Object.keys(LANGUES) as Langue[]).map((l) => <label key={l}><input type="radio" name="langue" autoFocus={l === langue} checked={choix === l} onChange={() => setChoix(l)} />
      <span className="pile serre" lang={l}><strong>{LANGUES[l].nom}</strong><span className="discret">{EXEMPLES[l].domaines}</span><span className="discret">{EXEMPLES[l].titre}</span></span></label>)}</fieldset>
    {erreur && <Alerte>{erreur}</Alerte>}
    <button className="bouton plein" disabled={occupe}>{t('Commencer')}</button>
    <p className="discret">{t('Ce choix se change plus tard, page « Moteur IA ». Les titres déjà écrits resteront tels quels.')}</p>
  </form></main>;
};

const Lien = ({ vers, icone, actif, children, compte }: { vers: string; icone: NomIcone; actif: boolean; children: ReactNode; compte?: number }) =>
  <Link href={vers} aria-current={actif ? 'page' : undefined} className="lien"><Icone nom={icone} /><span>{children}</span>{!!compte && <strong className="pastille">{compte}</strong>}</Link>;

const Cadre = ({ children }: { children: ReactNode }) => {
  const [lieu] = useLocation(), recherche = useSearch(), client = useQueryClient(), [ouvert, setOuvert] = useState(false), corps = useRef<HTMLElement>(null), premier = useRef(true);
  const espaces = lieu === '/' || lieu === '/search' ? espacesDe(recherche).join() : '', domaines = useDomaines(espaces);
  const etat = useQuery({ queryKey: ['etat'], queryFn: lire<{ a_verifier: number }>('/api/etat') });
  // Un seul endroit surveille les lectures en cours et rafraîchit le reste quand elles avancent.
  const envois = useQuery({ queryKey: ['envois'], queryFn: lire<Envoi[]>('/api/envois'), refetchInterval: (q) => (q.state.data?.some((e) => e.etat === 'en_cours') ? 1500 : 15_000) });
  const signature = envois.data?.map((e) => `${e.id}${e.etat}${e.documents.map((d) => d.etat)}`).join();
  const avant = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (avant.current !== undefined && avant.current !== signature) for (const k of ['documents', 'domaines', 'espaces', 'etat', 'recherche']) void client.invalidateQueries({ queryKey: [k] });
    avant.current = signature;
  }, [signature, client]);
  useEffect(() => { if (premier.current) { premier.current = false; return; } scrollTo(0, 0); corps.current?.focus({ preventScroll: true }); }, [lieu]);
  const choisi = lieu === '/' ? new URLSearchParams(recherche).get('domaine') : null, verifie = lieu === '/review' || (lieu.startsWith('/documents/') && new URLSearchParams(recherche).has('verifier'));
  return <div className="cadre">
    <a className="evitement" href="#contenu">{t('Aller au contenu')}</a>
    <header className="barre"><Link href="/" className="marque"><img src="/icon.svg" alt="" />Cartafol</Link><button type="button" className="rond" aria-label={t('Menu')} aria-expanded={ouvert} aria-controls="navigation" onClick={() => setOuvert(!ouvert)}><Icone nom={ouvert ? 'close' : 'menu'} taille={24} />{!ouvert && !!etat.data?.a_verifier && <span className="point" />}</button></header>
    <nav id="navigation" aria-label={t('Navigation principale')} className={ouvert ? 'ouvert' : ''} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOuvert(false); }}>
      <Link href="/" className="marque"><img src="/icon.svg" alt="" />Cartafol</Link>
      <Lien vers="/" icone="files" actif={lieu === '/' && !choisi}>{t('Documents')}</Lien>
      <Lien vers="/review" icone="flag" actif={verifie} compte={etat.data?.a_verifier ?? 0}>{t('À vérifier')}</Lien>
      <Lien vers="/spaces" icone="spaces" actif={lieu === '/spaces'}>{t('Espaces')}</Lien>
      <Lien vers="/engine" icone="chip" actif={lieu === '/engine'}>{t('Moteur IA')}</Lien>
      <Lien vers="/phones" icone="phone" actif={lieu === '/phones'}>{t('Téléphones')}</Lien>
      <Lien vers="/telegram" icone="chat" actif={lieu === '/telegram'}>Telegram</Lien>
      <Lien vers="/account" icone="user" actif={lieu === '/account'}>{t('Compte')}</Lien>
      <div className="rangee entre domaines"><h2>{t('Domaines')}</h2><Link href="/domains" aria-label={t('Gérer les domaines')} aria-current={lieu === '/domains' ? 'page' : undefined}>{t('Gérer')}</Link></div>
      {domaines.data?.filter((d) => d.documents || d.nom === choisi).map((d) => <Link key={d.id} href={`/?${new URLSearchParams({ domaine: d.nom, ...(espaces ? { espaces } : {}) })}`} className="domaine" aria-current={choisi === d.nom ? 'page' : undefined}><span>{d.nom}</span><span className="discret">{d.documents}</span></Link>)}
      {domaines.data?.every((d) => !d.documents) && <p className="discret">{t('Ils apparaîtront ici avec leurs premiers documents.')}</p>}
    </nav>
    <main id="contenu" ref={corps} tabIndex={-1}>{children}</main>
  </div>;
};

const Verifier = () => {
  usePage(t('À vérifier'));
  const q = useQuery({ queryKey: ['documents', 'a_verifier'], queryFn: lire<{ documents: Resume[] }>('/api/documents?etat=a_verifier&limite=200'), staleTime: 0, refetchOnMount: 'always' });
  if (q.error) return <Alerte>{messageDe(q.error)}</Alerte>;
  if (!q.data || q.isFetching) return null;
  const [d] = q.data.documents;
  if (d) return <Redirect to={`/documents/${d.id}?verifier`} replace />;
  return <div className="vide"><h1>{t('Rien à vérifier')}</h1><p>{t('Quand un document laisse un doute, la question apparaît ici.')}</p><Link href="/" className="bouton contour">{t('Voir les documents')}</Link></div>;
};
const Introuvable = () => { usePage(t('Page introuvable')); return <div className="vide"><h1>{t('Cette page n’existe pas')}</h1><Link href="/" className="bouton contour">{t('Voir les documents')}</Link></div>; };
