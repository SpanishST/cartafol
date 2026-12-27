import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { appeler, lire, type Envoi, type Resume } from './api.ts';
import { Alerte, BoutonAjout, espacesDe, FiltreEspaces, Icone, messageDe, useAvis, usePage, Vignette } from './common.tsx';
import { useDomaines } from './domains.tsx';
import { riche, t } from './i18n.tsx';
import { jour, marquer, raison, typo } from '../../core/src/shared/text.ts';

const LOT = 50;

/** Les filtres d'une adresse, sans ceux qui sont vides. */
const filtres = (domaine: string | null, espaces: string) => ({ ...(domaine ? { domaine } : {}), ...(espaces ? { espaces } : {}) });

const BarreRecherche = ({ depart = '', domaine = null, espaces, ajout = true }: { depart?: string; domaine?: string | null; espaces: string; ajout?: boolean }) => {
  const [q, setQ] = useState(depart), [, aller] = useLocation();
  const chercher = (e: FormEvent) => { e.preventDefault(); if (q.trim()) aller(`/search?${new URLSearchParams({ q: q.trim(), ...filtres(domaine, espaces) })}`); };
  return <div className="recherche"><form role="search" onSubmit={chercher}>
    <div className="saisie"><Icone nom="search" taille={22} /><input type="search" aria-label={t('Rechercher')} placeholder={t('Décrivez ce que vous cherchez, ou tapez un mot exact')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <button className="bouton plein haut">{t('Rechercher')}</button></form>{ajout && <BoutonAjout />}</div>;
};

const EnCours = () => {
  const client = useQueryClient(), avis = useAvis(), { data } = useQuery({ queryKey: ['envois'], queryFn: lire<Envoi[]>('/api/envois') });
  if (!data?.length) return null;
  const agir = async (methode: string, url: string) => { try { await appeler(methode, url); } catch (e) { avis({ texte: messageDe(e), erreur: true }); } void client.invalidateQueries({ queryKey: ['envois'] }); };
  return <section aria-labelledby="t-cours"><h2 id="t-cours">{t('En cours de lecture')}</h2><ul className="envois">{data.map((e) => {
    const nom = e.noms.length > 1 ? t('{nom} et {n} autre|{nom} et {n} autres', { nom: e.noms[0]!, n: e.noms.length - 1 }) : e.noms[0], fait = e.pages ? e.pages_lues / e.pages : 0;
    return <li key={e.id} className="carte"><div className="pousse"><strong>{nom}</strong>
      {e.etat === 'echec' ? <span className="erreur">{typo(e.erreur ?? '')}</span> : e.attente ? <span>{t('Bien reçu. La lecture attend et reprendra toute seule : {raison}', { raison: e.attente })}</span>
        : <span className="discret">{!e.pages ? t('Préparation des pages') : fait < 1 ? t('Lecture, {n} page sur {total}|Lecture, {n} pages sur {total}', { n: e.pages_lues, total: e.pages }) : t('Classement')}</span>}
      {e.etat !== 'echec' && !e.attente && <progress max={1} value={e.pages && fait === 1 ? 0.95 : fait * 0.9} aria-label={t('Lecture de {nom}', { nom: nom ?? '' })} />}</div>
      {e.etat === 'echec' && <div className="rangee"><button type="button" className="bouton contour" onClick={() => void agir('POST', `/api/envois/${e.id}/relancer`)}>{t('Réessayer')}</button><button type="button" className="bouton nu" onClick={() => void agir('DELETE', `/api/envois/${e.id}`)}>{t('Supprimer')}</button></div>}
    </li>; })}</ul></section>;
};

export const Documents = () => {
  const adresse = useSearch(), domaine = new URLSearchParams(adresse).get('domaine'), choisis = espacesDe(adresse), espaces = choisis.join(), [, aller] = useLocation();
  usePage(domaine ?? t('Documents'));
  const versEspaces = (n: number[]) => { const p = new URLSearchParams(filtres(domaine, n.join())).toString(); aller(p ? `/?${p}` : '/', { replace: true }); };
  // La liste reste affichée quand on change d'espace, pas quand on change de domaine.
  const liste = useInfiniteQuery({ queryKey: ['documents', 'liste', domaine, espaces], initialPageParam: 0, queryFn: ({ pageParam }) => appeler<{ total: number; documents: Resume[] }>('GET', `/api/documents?${new URLSearchParams({ limite: String(LOT), depuis: String(pageParam), ...filtres(domaine, espaces) })}`), getNextPageParam: (d, p) => (p.length * LOT < d.total ? p.length * LOT : undefined), placeholderData: (d, q) => (q?.queryKey[2] === domaine ? d : undefined) });
  const doutes = useQuery({ queryKey: ['documents', 'doutes', espaces], queryFn: lire<{ total: number; documents: Resume[] }>(`/api/documents?${new URLSearchParams({ etat: 'a_verifier', limite: '4', ...filtres(null, espaces) })}`), enabled: !domaine });
  const etat = useQuery({ queryKey: ['etat'], queryFn: lire<{ cle_presente: boolean }>('/api/etat') });
  const envois = useQuery({ queryKey: ['envois'], queryFn: lire<Envoi[]>('/api/envois') });
  const documents = liste.data?.pages.flatMap((p) => p.documents), total = liste.data?.pages[0]?.total ?? 0;
  return <>
    <BarreRecherche key={domaine} domaine={domaine} espaces={espaces} />
    <FiltreEspaces choisis={choisis} changer={versEspaces} />
    {etat.data?.cle_presente === false && <Alerte ton="info"><span>{riche(t('Il manque la clé du modèle qui lira vos documents. <a>La saisir maintenant</a>'), { a: (x) => <Link href="/engine">{x}</Link> })}</span></Alerte>}
    <EnCours />
    {!domaine && !!doutes.data?.total && <section aria-labelledby="t-doutes"><div className="rangee entre"><h2 id="t-doutes">{t('Un document à vérifier|{n} documents à vérifier', { n: doutes.data.total })}</h2>{doutes.data.total > 4 && <Link href="/review">{t('Tout vérifier')}</Link>}</div>
      <div className="doutes">{doutes.data.documents.map((d) => <Link key={d.id} href={`/documents/${d.id}?verifier`} className="carte ligne"><Vignette page={d.premiere_page} /><span className="pile serre"><strong>{d.titre}</strong><span><mark>{raison(d.raisons[0] ?? '')}</mark></span></span></Link>)}</div></section>}
    <section aria-labelledby="t-tous"><h1 id="t-tous" className="moyen">{domaine ?? t('Tous les documents')}</h1>
      {liste.error && <Alerte>{messageDe(liste.error)}</Alerte>}
      {documents && !documents.length && (domaine || espaces || !envois.data?.length) && <div className="carte vide"><p>{espaces ? t('Aucun document ici pour l’instant.') : domaine ? t('Aucun document dans ce domaine pour l’instant.') : t('Aucun document pour l’instant. Ajoutez une photo ou un PDF, ou déposez vos fichiers n’importe où sur cette page.')}</p>{domaine || espaces ? <Link href="/">{t('Voir tous les documents')}</Link> : <BoutonAjout className="plein" />}</div>}
      {!!documents?.length && <div className="tableau"><table className="docs"><thead><tr><th scope="col">{t('Document')}</th><th scope="col">{t('Émetteur')}</th><th scope="col">{t('Domaine')}</th><th scope="col">{t('Date')}</th><th scope="col" className="droite">{t('Montant')}</th></tr></thead>
        <tbody>{documents.map((d) => <tr key={d.id} onClick={(e) => { if (!(e.target as HTMLElement).closest('a') && !getSelection()?.toString()) aller(`/documents/${d.id}`); }}>
          <th scope="row"><Link href={`/documents/${d.id}`}>{d.titre}</Link></th><td data-vide={!d.emetteur || undefined}>{d.emetteur}</td><td>{[d.domaine, d.espace].filter(Boolean).join(', ')}</td><td data-vide={!d.date || undefined}>{d.date && jour(d.date)}</td><td className="droite" data-vide={!d.montant || undefined}>{d.montant}</td></tr>)}</tbody></table></div>}
      {liste.hasNextPage && <button type="button" className="bouton contour plus" disabled={liste.isFetchingNextPage} onClick={() => void liste.fetchNextPage()}>{t('Voir la suite ({n} document)|Voir la suite ({n} documents)', { n: total - documents!.length })}</button>}
    </section></>;
};

export const Recherche = () => {
  const adresse = useSearch(), choisis = espacesDe(adresse), espaces = choisis.join(), [, aller] = useLocation();
  const p = new URLSearchParams(adresse), q = p.get('q') ?? '', domaine = p.get('domaine');
  usePage(q || t('Recherche'));
  const r = useQuery({ queryKey: ['recherche', q, domaine, espaces], enabled: !!q, placeholderData: keepPreviousData, queryFn: lire<{ sens: boolean; resultats: { page: number; extrait: string; document: Resume }[] }>(`/api/recherche?${new URLSearchParams({ q, limite: '20', ...filtres(domaine, espaces) })}`) });
  const domaines = useDomaines(espaces);
  const lien = (d: string | null, e = espaces) => `/search?${new URLSearchParams({ q, ...filtres(d, e) })}`;
  const n = r.data?.resultats.length ?? 0;
  return <>
    <BarreRecherche key={q} depart={q} domaine={domaine} espaces={espaces} ajout={false} />
    <FiltreEspaces choisis={choisis} changer={(n) => aller(lien(domaine, n.join()), { replace: true })} />
    <nav aria-label={t('Filtrer par domaine')} className="filtres"><Link href={lien(null)} replace aria-current={!domaine ? 'true' : undefined}>{t('Tous les domaines')}</Link>{domaines.data?.filter((d) => d.documents || d.nom === domaine).map((d) => <Link key={d.id} replace href={lien(d.nom)} aria-current={domaine === d.nom ? 'true' : undefined}>{d.nom}</Link>)}</nav>
    <h1 className="moyen" aria-live="polite">{!q ? t('Que cherchez-vous ?') : r.error ? t('La recherche a échoué') : !r.data ? t('Recherche…') : n ? (domaine ? t('{n} document dans {domaine}|{n} documents dans {domaine}', { n, domaine }) : t('{n} document|{n} documents', { n })) : t('Aucun document trouvé')}</h1>
    {r.error && <Alerte>{messageDe(r.error)}</Alerte>}
    {r.data && !r.data.sens && <Alerte ton="info">{t('Recherche par mots exacts seulement : le modèle de recherche ne répond pas.')}</Alerte>}
    {r.data && !n && <p>{espaces ? riche(t('Essayez avec d’autres mots, ou <a>cherchez partout</a>.'), { a: (x) => <Link href={lien(null, '')}>{x}</Link> }) : domaine ? riche(t('Essayez avec d’autres mots, ou <a>cherchez dans tous les domaines</a>.'), { a: (x) => <Link href={lien(null)}>{x}</Link> }) : t('Essayez avec d’autres mots.')}</p>}
    <ul className={`resultats ${r.isPlaceholderData ? 'ancien' : ''}`}>{r.data?.resultats.map(({ document: d, page, extrait }) => <li key={d.id}><Link href={`/documents/${d.id}?page=${page}`} className="carte ligne"><Vignette page={d.premiere_page} taille="moyenne" /><span className="pile serre"><strong className="grand">{d.titre}</strong><span className="discret">{[d.emetteur, d.domaine, d.espace, d.date && jour(d.date)].filter(Boolean).join(', ')}</span><span className="extrait">{riche(t('Page {page} : « <e>extrait</e> »', { page }), { e: () => marquer(extrait, q).map((x, i) => (x.m ? <mark key={i}>{x.t}</mark> : x.t)) })}</span></span></Link></li>)}</ul></>;
};
