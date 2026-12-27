import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link, useLocation, useSearch } from 'wouter';
import { appeler, Erreur, lire, type Champ as ChampLu, type Envoi, type Fiche as Doc, type Modification, type Question, type Resume } from './api.ts';
import { Alerte, Dialogue, Icone, messageDe, useAvis, useEspaces, usePage, Vignette } from './common.tsx';
import { useDomaines } from './domains.tsx';
import { reperer, surligner } from './highlight.ts';
import { t } from './i18n.tsx';
import { jour, lireMontant, majuscule, montant, typo } from '../../core/src/shared/text.ts';

type Corriger = (m: Modification, texte?: string) => Promise<boolean>;

export const Fiche = ({ id }: { id: number }) => {
  const p = new URLSearchParams(useSearch()), verifier = p.has('verifier'), client = useQueryClient(), avis = useAvis(), [, aller] = useLocation();
  const { data: d, error } = useQuery({ queryKey: ['document', id], queryFn: lire<Doc>(`/api/documents/${id}`), refetchInterval: (q) => (q.state.data?.etat === 'en_cours' ? 1500 : false) });
  const domaines = useDomaines(), espaces = useEspaces();
  const reste = useQuery({ queryKey: ['documents', 'a_verifier'], queryFn: lire<{ documents: Resume[] }>('/api/documents?etat=a_verifier&limite=200') });
  const [page, setPage] = useState(Math.max(1, Number(p.get('page')) || 1)), [vue, setVue] = useState<'page' | 'contenu'>('page'), [cible, setCible] = useState<string | null>(null);
  const [fenetre, setFenetre] = useState<'supprimer' | 'separer' | null>(null);
  usePage(d?.titre ?? t('Document'));
  if (error) return <div className="vide"><h1>{error instanceof Erreur && error.code === 404 ? t('Ce document n’existe plus') : t('Document indisponible')}</h1><p>{typo(messageDe(error))}</p><Link href="/" className="bouton contour">{t('Voir les documents')}</Link></div>;
  if (!d) return null;

  const rafraichir = (n: Doc) => { client.setQueryData(['document', id], n); for (const k of ['documents', 'domaines', 'espaces', 'etat', 'recherche', 'proches']) void client.invalidateQueries({ queryKey: [k], refetchType: 'all' }); };
  const corriger: Corriger = async (m, texte = t('Corrigé.')) => {
    try {
      const n = await appeler<Doc>('PATCH', `/api/documents/${id}`, m), derniere = n.corrections?.at(-1);
      rafraichir(n);
      if (n.corrections?.length === 1 && derniere) avis({ texte, action: { libelle: t('Annuler##correction'), faire: () => void appeler<Doc>('POST', `/api/corrections/${derniere}/annuler`).then(rafraichir).catch((e) => avis({ texte: messageDe(e), erreur: true })) } });
      return true;
    } catch (e) { avis({ texte: messageDe(e), erreur: true }); return false; }
  };
  const montrer = (c: ChampLu) => { if (c.page) setPage(Math.min(c.page, d.contenu.length)); setVue('contenu'); setCible(c.citation); };
  const autres = reste.data?.documents.filter((x) => x.id !== id) ?? [], douteux = reste.data && d.etat === 'a_verifier';
  return <>
    <div className="rangee entre"><Link href="/" className="retour"><Icone nom="back" />{t('Tous les documents')}</Link>{verifier && douteux && <span className="discret">{autres.length ? t('Encore {n} à vérifier', { n: autres.length + 1 }) : t('Dernier à vérifier')}</span>}</div>
    <div className="fiche">
      <Lecteur d={d} rafraichir={rafraichir} page={Math.min(page, d.contenu.length)} setPage={(n) => { setPage(n); setCible(null); }} vue={vue} setVue={setVue} cible={cible} />
      <section aria-label={t('Informations lues')} className="infos">
        {d.etat === 'en_cours' ? <><h1>{t('Classement en cours…')}</h1><p className="discret">{t('Cette page se met à jour toute seule.')}</p></> : <>
          <Titre titre={d.titre} corriger={corriger} />
          <div className="rangement"><label htmlFor="domaine">{t('Rangé dans')}</label><select id="domaine" value={d.domaine ?? ''} onChange={(e) => void corriger({ domaine: e.target.value }, t('Rangé dans {domaine}.', { domaine: e.target.value }))}>{domaines.data?.map((x) => <option key={x.id}>{x.nom}</option>) ?? <option>{d.domaine}</option>}</select>{d.espace !== null && <span className="paire"><label htmlFor="espace">{t('Espace')}</label><select id="espace" value={d.espace_id} onChange={(e) => void corriger({ espace: Number(e.target.value) }, t('Déplacé dans l’espace {espace}.', { espace: e.target.selectedOptions[0]!.text }))}>{espaces.data?.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>) ?? <option value={d.espace_id}>{d.espace}</option>}</select></span>}</div>
          {d.description && <p>{typo(d.description)}</p>}
          {d.question ? <Doute key={`${d.question.sorte}${d.question.champ}`} q={d.question} id={id} corriger={corriger} rafraichir={rafraichir} /> : verifier && <div className="fini" role="status"><strong><Icone nom="check" />{t('Document vérifié')}</strong>{autres.length ? <Link href={`/documents/${autres[0]!.id}?verifier`} className="bouton plein">{t('Document suivant')}</Link> : <Link href="/">{t('C’était le dernier, retour aux documents')}</Link>}</div>}
          <div className="valeurs">
            <Valeur label={t('Émetteur')} valeur={d.emetteur ?? ''} vide={t('Inconnu')} enregistrer={(v) => corriger({ emetteur: v })} />
            <Valeur label={t('Date du document')} type="date" valeur={d.date ?? ''} vide={t('Sans date')} enregistrer={(v) => corriger({ date: v || null })} />
            {d.champs.map((c) => <Valeur key={c.id} label={majuscule(c.cle)} type={c.nature === 'date' ? 'date' : c.nature === 'montant' ? 'montant' : 'texte'} citation={c.citation} valeur={c.valeur} doute={!!c.probleme} enregistrer={(v) => corriger({ champs: [{ id: c.id, valeur: v }] })}
              source={c.citation && (c.probleme === 'citation introuvable' ? <span>{t('Passage introuvable dans le document')}</span> : <button type="button" className="source" onClick={() => montrer(c)} title={t('Voir ce passage dans le contenu')}>{t('Lu page {page} : « {citation} »', { page: c.page ?? '', citation: c.citation })}</button>)} />)}
          </div>
          <p className="discret">{t('Cliquez sur une valeur pour la corriger.')}</p>
          <div className="rangee actions"><a className="bouton contour" href={`/api/documents/${id}/pdf`} target="_blank" rel="noreferrer">{t('Ouvrir le PDF')}</a><button type="button" className="bouton nu" onClick={() => setFenetre('separer')}>{t('Pages mal séparées')}</button><button type="button" className="bouton nu" onClick={() => setFenetre('supprimer')}>{t('Supprimer')}</button></div>
          <Proches id={id} />
        </>}
      </section>
    </div>
    {fenetre === 'supprimer' && <Dialogue titre={t('Supprimer ce document')} fermer={() => setFenetre(null)}><p>{t('« {titre} » et sa page seront effacés pour de bon.|« {titre} » et ses {n} pages seront effacés pour de bon.', { titre: d.titre, n: d.pages })}</p><div className="rangee"><button type="button" className="bouton danger" onClick={() => void appeler('DELETE', `/api/documents/${id}`).then(() => { for (const k of ['documents', 'domaines', 'espaces', 'etat', 'recherche', 'proches']) void client.invalidateQueries({ queryKey: [k] }); avis({ texte: t('Document supprimé.') }); aller('/'); }).catch((e) => avis({ texte: messageDe(e), erreur: true }))}>{t('Supprimer')}</button><button type="button" className="bouton nu" onClick={() => setFenetre(null)}>{t('Annuler')}</button></div></Dialogue>}
    {fenetre === 'separer' && <Separer envoi={d.envoi} fermer={() => setFenetre(null)} />}</>;
};

/** Champ qui ressemble à du texte et s'enregistre en sortant ou avec Entrée. Échap rend l'ancienne valeur. */
const Valeur = ({ label, valeur, enregistrer, type = 'texte', citation, vide, source, doute }: { label: string; valeur: string; enregistrer: (v: string) => Promise<boolean>; type?: 'texte' | 'date' | 'montant'; citation?: string | null; vide?: string; source?: ReactNode; doute?: boolean }) => {
  const affiche = type === 'montant' && /^-?\d+(\.\d+)?$/.test(valeur) ? montant(valeur, citation) : valeur;
  const [saisi, setSaisi] = useState(affiche), [erreur, setErreur] = useState(''), abandon = useRef(false), id = `v-${label.replace(/\W+/g, '-')}`;
  // Une date mal formée ne s'affiche pas dans un champ date : la laisser en texte.
  const natif = type === 'date' && (!valeur || /^\d{4}-\d\d-\d\d$/.test(valeur));
  useEffect(() => { setSaisi(affiche); setErreur(''); }, [affiche]);
  const sortir = async () => {
    if (abandon.current) { abandon.current = false; setSaisi(affiche); setErreur(''); return; }
    if (saisi === affiche) { setErreur(''); return; }
    const v = type === 'montant' ? lireMontant(saisi) : saisi.trim();
    if (v === null) { setErreur(t('Écrivez un montant, par exemple 84,20')); return; }
    if (type === 'date' && v && !/^\d{4}-\d\d-\d\d$/.test(v)) { setErreur(t('Écrivez la date comme 2026-03-18')); return; }
    if (!v && vide === undefined) { setSaisi(affiche); return; }
    if (v === valeur || !(await enregistrer(v))) setSaisi(affiche);
  };
  return <div className={`valeur ${doute ? 'doute' : ''}`}><div><label htmlFor={id}>{label}</label><input id={id} type={natif ? 'date' : 'text'} inputMode={type === 'montant' ? 'decimal' : undefined} value={saisi} placeholder={vide} aria-invalid={erreur ? true : undefined} aria-describedby={erreur ? `${id}-e` : undefined} onChange={(e) => setSaisi(e.target.value)} onBlur={() => void sortir()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { abandon.current = true; e.currentTarget.blur(); } }} />{erreur && <div id={`${id}-e`} role="alert" className="erreur">{erreur}</div>}</div>{source && <div className="discret">{source}</div>}</div>;
};

const Titre = ({ titre, corriger }: { titre: string; corriger: Corriger }) => {
  const [edite, setEdite] = useState(false), [saisi, setSaisi] = useState(titre), bouton = useRef<HTMLButtonElement>(null);
  const fermer = () => { setEdite(false); requestAnimationFrame(() => bouton.current?.focus()); };
  const valider = async (e: FormEvent) => { e.preventDefault(); const v = saisi.trim(); if (!v || v === titre || (await corriger({ titre: v }))) fermer(); };
  return edite ? <form className="pile" onSubmit={valider}><input className="titre" aria-label={t('Titre du document')} autoFocus maxLength={200} value={saisi} onChange={(e) => setSaisi(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') fermer(); }} /><div className="rangee"><button className="bouton plein">{t('Enregistrer')}</button><button type="button" className="bouton nu" onClick={fermer}>{t('Annuler')}</button></div></form>
    : <div className="rangee haut"><h1>{typo(titre)}</h1><button ref={bouton} type="button" className="bouton lienb" onClick={() => { setSaisi(titre); setEdite(true); }}>{t('Renommer')}</button></div>;
};

const Doute = ({ q, id, corriger, rafraichir }: { q: Question; id: number; corriger: Corriger; rafraichir: (d: Doc) => void }) => {
  const avis = useAvis(), [libre, setLibre] = useState(false), [saisi, setSaisi] = useState(''), [erreur, setErreur] = useState('');
  const repondre = (v: string) => corriger(q.sorte === 'date' ? { date: v || null } : q.sorte === 'emetteur' ? { emetteur: v } : { champs: [{ id: q.champ!, valeur: v }] }, t('C’est noté.'));
  const chiffre = q.sorte === 'champ' && q.choix.length > 1;
  const envoyer = async (e: FormEvent) => { e.preventDefault(); const v = chiffre ? lireMontant(saisi) : saisi.trim(); if (!v) { setErreur(chiffre ? t('Écrivez un montant, par exemple 84,20') : t('Écrivez une réponse.')); return; } await repondre(v); };
  const saisir = q.sorte === 'date' ? t('Autre date') : q.sorte === 'emetteur' ? t('Écrire son nom') : t('Autre réponse');
  return <section className="question" aria-labelledby="question"><h2 id="question">{typo(q.question)}</h2>{q.detail && <p>{typo(q.detail)}</p>}
    {libre ? <form className="rangee" onSubmit={envoyer}><input aria-label={saisir} autoFocus type={q.sorte === 'date' ? 'date' : 'text'} value={saisi} onChange={(e) => setSaisi(e.target.value)} /><button className="bouton encre">{t('Valider')}</button><button type="button" className="bouton souligne" onClick={() => setLibre(false)}>{t('Annuler')}</button>{erreur && <span role="alert">{erreur}</span>}</form>
      : <div className="rangee">
        {q.choix.map((c) => <button key={c.valeur} type="button" className="bouton choix" onClick={() => void repondre(c.valeur)}>{typo(c.libelle)}</button>)}
        {q.sorte === 'classement' && <button type="button" className="bouton choix" onClick={() => void appeler<Doc>('POST', `/api/documents/${id}/reclasser`).then(rafraichir).catch((e) => avis({ texte: messageDe(e), erreur: true }))}>{t('Réessayer')}</button>}
        {(q.sorte === 'classement' || q.sorte === 'libre') && <button type="button" className="bouton choix" onClick={() => void corriger({ verifie: true })}>{q.sorte === 'libre' ? t('C’est bon') : t('Laisser ainsi')}</button>}
        {(q.sorte === 'date' || q.sorte === 'emetteur' || q.sorte === 'champ') && <button type="button" className="bouton souligne" onClick={() => setLibre(true)}>{saisir}</button>}
        {q.sorte === 'date' && <button type="button" className="bouton souligne" onClick={() => void repondre('')}>{t('Classer sans date')}</button>}
        {q.sorte === 'emetteur' && <button type="button" className="bouton souligne" onClick={() => void repondre('')}>{t('Je ne sais pas')}</button>}
      </div>}</section>;
};

const Lecteur = ({ d, rafraichir, page, setPage, vue, setVue, cible }: { d: Doc; rafraichir: (d: Doc) => void; page: number; setPage: (n: number) => void; vue: 'page' | 'contenu'; setVue: (v: 'page' | 'contenu') => void; cible: string | null }) => {
  const [grand, setGrand] = useState(false), [zoom, setZoom] = useState(false), avis = useAvis(), texte = useRef<HTMLDivElement>(null), p = d.contenu[page - 1], n = d.contenu.length;
  useLayoutEffect(() => {
    if (vue !== 'contenu' || !texte.current) return;
    surligner('lu', reperer(texte.current, d.champs.filter((c) => c.page === page && c.citation).map((c) => c.citation!)));
    const vise = cible ? reperer(texte.current, [cible]) : [];
    surligner('vise', vise);
    const r = vise[0]?.getBoundingClientRect(), b = texte.current.getBoundingClientRect();
    if (r) { texte.current.scrollTop += r.top - b.top - b.height / 3; if (b.top < 0 || b.top > innerHeight * 0.7) texte.current.scrollIntoView({ block: 'center' }); }
    return () => { surligner('lu', []); surligner('vise', []); };
  }, [vue, cible, page, d]);
  const copier = async () => {
    const tout = d.contenu.map((x) => x.contenu).join('\n\n');
    // Le presse-papiers moderne demande HTTPS, rare à la maison.
    try { await navigator.clipboard.writeText(tout); } catch { const z = document.createElement('textarea'); z.value = tout; document.body.append(z); z.select(); const ok = document.execCommand('copy'); z.remove(); if (!ok) { avis({ texte: t('La copie a échoué. Sélectionnez le texte à la main.'), erreur: true }); return; } }
    avis({ texte: t('Contenu copié.|Contenu des {n} pages copié.', { n }) });
  };
  if (!p) return null;
  const image = `/api/pages/${p.id}/image${p.recadree ? '?recadree' : ''}`; // une autre adresse, pour que l'image change à l'écran
  const photoEntiere = () => void appeler<Doc>('DELETE', `/api/pages/${p.id}/recadrage`).then(rafraichir).catch((e) => avis({ texte: messageDe(e), erreur: true }));
  const pager = n > 1 && <div className="pager"><button type="button" className="rond blanc" aria-label={t('Page précédente')} disabled={page === 1} onClick={() => setPage(page - 1)}><Icone nom="back" /></button><span>{t('Page {page} sur {total}', { page, total: n })}</span><button type="button" className="rond blanc" aria-label={t('Page suivante')} disabled={page === n} onClick={() => setPage(page + 1)}><Icone nom="next" /></button></div>;
  return <section aria-label={t('Document')} className="lecteur"><div className="rangee"><div className="onglets">{(['page', 'contenu'] as const).map((v) => <button key={v} type="button" aria-pressed={vue === v} onClick={() => setVue(v)}>{v === 'page' ? t('Page') : t('Contenu')}</button>)}</div>{pager}{vue === 'page' ? <button type="button" className="bouton blanc" onClick={() => setGrand(true)}>{t('Agrandir')}</button> : <button type="button" className="bouton blanc" onClick={() => void copier()}>{t('Copier')}</button>}</div>
    {vue === 'page' ? <button type="button" className="feuille" aria-label={t('Agrandir la page {page}', { page })} onClick={() => setGrand(true)}><img src={image} alt={t('Page {page} du document', { page })} /></button>
      : <div ref={texte} className="contenu" tabIndex={0} role="region" aria-label={t('Contenu de la page {page}', { page })}><Markdown remarkPlugins={[remarkGfm]} components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer nofollow">{children}</a>, h1: 'h3', h2: 'h3', h3: 'h4' }}>{p.contenu || t('*Page vide*')}</Markdown></div>}
    {vue === 'page' && p.recadree && <button type="button" className="bouton souligne" onClick={photoEntiere}>{t('Mal recadrée ? Remettre la photo entière')}</button>}
    {grand && <Dialogue large titre={t('Page {page} sur {total}', { page, total: n })} fermer={() => setGrand(false)}><div className="rangee">{pager}<button type="button" className="bouton contour" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{zoom ? t('Page entière') : t('Taille réelle')}</button><a className="bouton nu" href={`/api/fichiers/${p.fichier}`} download>{t('Télécharger l’original')}</a></div><div className={`loupe ${zoom ? 'zoom' : ''}`} tabIndex={0} role="region" aria-label={t('Page agrandie')}><img src={image} alt={t('Page {page} du document', { page })} /></div></Dialogue>}</section>;
};

const Proches = ({ id }: { id: number }) => {
  const { data } = useQuery({ queryKey: ['proches', id], queryFn: lire<Resume[]>(`/api/documents/${id}/proches`) });
  if (!data?.length) return null;
  return <section aria-labelledby="t-proches" className="proches"><h2 id="t-proches">{t('Documents proches')}</h2>{data.map((d) => <Link key={d.id} href={`/documents/${d.id}`}><Vignette page={d.premiere_page} taille="mini" /><span className="pile serre"><strong>{d.titre}</strong><span className="discret">{[d.domaine, d.date && jour(d.date)].filter(Boolean).join(', ')}</span></span></Link>)}</section>;
};

const Separer = ({ envoi, fermer }: { envoi: string; fermer: () => void }) => {
  const client = useQueryClient(), avis = useAvis(), [, aller] = useLocation(), { data, error } = useQuery({ queryKey: ['pages', envoi], queryFn: lire<{ id: number; document: number | null }[]>(`/api/envois/${envoi}/pages`), staleTime: 0 });
  const [coupes, setCoupes] = useState<Set<number> | null>(null), [erreur, setErreur] = useState<string | null>(null);
  if (error) return <Dialogue titre={t('Séparer les documents')} fermer={fermer}><Alerte>{messageDe(error)}</Alerte></Dialogue>;
  if (!data) return null;
  const actuelles = coupes ?? new Set(data.flatMap((p, i) => (i && p.document !== data[i - 1]!.document ? [i + 1] : [])));
  let n = 1;
  const valider = async () => {
    try { await appeler<Envoi>('POST', `/api/envois/${envoi}/recouper`, { coupes: [...actuelles].sort((a, b) => a - b) }); client.removeQueries({ queryKey: ['document'] }); void client.invalidateQueries(); avis({ texte: t('Les pages sont séparées, classement en cours.') }); aller('/'); } catch (e) { setErreur(messageDe(e)); }
  };
  return <Dialogue large titre={t('Séparer les documents')} fermer={fermer}>{data.length === 1 ? <p>{t('Cet envoi n’a qu’une page, il n’y a rien à séparer.')}</p> : <>
    <p>{t('Voici les {n} pages reçues ensemble. Cochez celles qui commencent un nouveau document. Vos corrections sur ces documents seront à refaire.', { n: data.length })}</p>
    <ol className="coupes">{data.map((p, i) => { if (i && actuelles.has(i + 1)) n++; return <li key={p.id} data-pair={n % 2 === 0 || undefined}><Vignette page={p.id} taille="grande" /><span className="discret">{t('Page {page}, document {document}', { page: i + 1, document: n })}</span>{i > 0 && <label><input type="checkbox" checked={actuelles.has(i + 1)} onChange={() => { const s = new Set(actuelles); if (!s.delete(i + 1)) s.add(i + 1); setCoupes(s); }} />{t('Nouveau document')}</label>}</li>; })}</ol>
    {erreur && <Alerte>{erreur}</Alerte>}<div className="rangee"><button type="button" className="bouton plein" disabled={!coupes} onClick={() => void valider()}>{t('Tout réunir en un document|Séparer en {n} documents', { n })}</button><button type="button" className="bouton nu" onClick={fermer}>{t('Annuler')}</button></div></>}</Dialogue>;
};
