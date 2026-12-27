import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { appeler, lire, type Essai, type Reglages } from './api.ts';
import { Alerte, Champ, Icone, messageDe, useAvis, usePage } from './common.tsx';
import { locale, type Langue } from '../../core/src/shared/i18n.ts';
import { dollars, lireMontant } from '../../core/src/shared/text.ts';
import { ListeLangues, t } from './i18n.tsx';

export const Moteur = () => {
  usePage(t('Moteur IA'));
  const { data, error } = useQuery({ queryKey: ['reglages'], queryFn: lire<Reglages>('/api/reglages'), refetchInterval: (q) => (q.state.data && q.state.data.index.faits < q.state.data.index.total ? 3000 : false) });
  return <div className="etroit"><h1>{t('Qui lit vos documents ?')}</h1><p className="chapeau">{t('Les pages, puis leur texte, sont envoyés au service choisi. C’est le seul réglage nécessaire pour commencer.')}</p>
    {error && <Alerte>{messageDe(error)}</Alerte>}
    {!!data?.a_ressaisir.length && <Alerte>{t('La clé de chiffrement du serveur a changé : saisissez de nouveau vos clés et jetons.')}</Alerte>}
    {data && <><Cle r={data} /><LangueFiches r={data} /><Recherche r={data} /><Plafond r={data} /></>}</div>;
};

const useEnregistrer = () => {
  const client = useQueryClient();
  return async (p: object) => { const r = await appeler<Reglages>('PATCH', '/api/reglages', p); client.setQueryData(['reglages'], r); for (const k of ['etat', 'envois']) void client.invalidateQueries({ queryKey: [k] }); return r; };
};

const Cle = ({ r }: { r: Reglages }) => {
  const client = useQueryClient(), enregistrer = useEnregistrer(), modeles = useQuery({ queryKey: ['modeles', r.url], queryFn: lire<string[]>('/api/reglages/modeles'), staleTime: Infinity });
  const [url, setUrl] = useState(r.url), [cle, setCle] = useState(''), [modele, setModele] = useState(r.modele), [texte, setTexte] = useState(r.modele_texte), [raisonnement, setRaisonnement] = useState(r.raisonnement);
  const [occupe, setOccupe] = useState(false), [erreur, setErreur] = useState<string | null>(null), [essai, setEssai] = useState<Essai | null>(null);
  const valider = async (e: FormEvent) => {
    e.preventDefault(); setOccupe(true); setErreur(null); setEssai(null);
    try { const n = await enregistrer({ url, modele, modele_texte: texte, raisonnement, ...(cle ? { cle } : {}) }); setUrl(n.url); setCle(''); setEssai(await appeler<Essai>('POST', '/api/reglages/tester')); void client.invalidateQueries({ queryKey: ['reglages'] }); } catch (x) { setErreur(messageDe(x)); }
    setOccupe(false);
  };
  return <form className="carte pile" onSubmit={valider}><h2>{t('Clé API')}</h2><p className="discret">{t('OpenRouter, ou un service compatible avec l’API d’OpenAI. Seuls les fournisseurs déclarés sans conservation des données sont acceptés par OpenRouter pour ces demandes.')}</p>
    <div className="grille">
      <Champ label={t('Adresse du service')}>{(p) => <input {...p} type="url" required value={url} onChange={(e) => setUrl(e.target.value)} />}</Champ>
      <Champ label={t('Clé')} aide={r.cle ? t('Une clé est enregistrée, elle finit par {fin}.', { fin: r.cle }) : undefined}>{(p) => <input {...p} type="password" autoComplete="off" required={!r.cle} placeholder={r.cle ? t('Laisser vide pour la garder') : t('Collez votre clé')} value={cle} onChange={(e) => setCle(e.target.value)} />}</Champ>
      <Champ label={t('Modèle pour lire les images')}>{(p) => <input {...p} list="modeles" required value={modele} onChange={(e) => setModele(e.target.value)} />}</Champ>
      <Champ label={t('Modèle pour classer')}>{(p) => <input {...p} placeholder={t('Le même')} value={texte} onChange={(e) => setTexte(e.target.value)} />}</Champ>
      <Champ label={t('Raisonnement')} aide={t('Certains modèles refusent « Aucun ». « Léger » est plus lent et plus cher.')}>{(p) => <select {...p} value={raisonnement} onChange={(e) => setRaisonnement(e.target.value as Reglages['raisonnement'])}><option value="none">{t('Aucun')}</option><option value="low">{t('Léger')}</option><option value="medium">{t('Moyen')}</option><option value="high">{t('Poussé')}</option></select>}</Champ>
    </div><datalist id="modeles">{modeles.data?.map((m) => <option key={m} value={m} />)}</datalist>
    <div className="rangee"><button className="bouton plein" disabled={occupe}>{occupe ? t('Lecture de la facture d’exemple…') : t('Enregistrer et tester')}</button></div>
    {erreur && <Alerte>{erreur}</Alerte>}
    {essai && !essai.ok && <Alerte>{t('Réglages enregistrés, mais le test échoue. {erreur}', { erreur: essai.erreur })}</Alerte>}
    {essai?.ok && <Alerte ton={essai.montant_lu && essai.date_lue && !essai.erreur_recherche ? 'bien' : 'info'}><div className="pile serre"><strong className="rangee serre">{essai.montant_lu && essai.date_lue && <Icone nom="check" />}{essai.montant_lu && essai.date_lue ? t('La facture d’exemple est bien lue') : t('Le modèle répond, mais lit mal la facture d’exemple')}</strong>
      <span>{t('« {titre} », dans {domaine}.', { titre: essai.titre, domaine: essai.domaine })} {essai.montant_lu ? t('Montant juste.') : t('Montant faux.')} {essai.date_lue ? t('Date juste.') : t('Date fausse.')} {essai.secondes.toLocaleString(locale(), { maximumFractionDigits: 1 })}{'\u00a0'}s, {dollars(essai.cout)}.</span>
      {essai.erreur_recherche && <span>{t('La recherche par le sens ne marche pas : {erreur}', { erreur: essai.erreur_recherche })}</span>}</div></Alerte>}</form>;
};

/** Une seule langue pour toute la maison : les fiches sont partagées, contrairement à la langue de l'interface. */
const LangueFiches = ({ r }: { r: Reglages }) => {
  const client = useQueryClient(), enregistrer = useEnregistrer(), avis = useAvis();
  const choisir = async (langue: Langue) => { try { await enregistrer({ langue }); for (const k of ['domaines', 'espaces', 'documents', 'document']) void client.invalidateQueries({ queryKey: [k] }); avis({ texte: t('Langue des fiches enregistrée.') }); } catch (e) { avis({ texte: messageDe(e), erreur: true }); } };
  return <section aria-labelledby="t-langue"><h2 id="t-langue">{t('Langue des fiches')}</h2><p className="discret">{t('L’IA écrit les titres et les descriptions dans cette langue, pour tout le monde. Vaut pour les prochains documents. Les domaines de départ que vous n’avez pas modifiés sont traduits aussi.')}</p>
    <div className="grille seule"><Champ label={t('Titres et descriptions en')}>{(p) => <ListeLangues {...p} valeur={r.langue} choisir={(l) => void choisir(l)} />}</Champ></div></section>;
};

const Recherche = ({ r }: { r: Reglages }) => {
  const client = useQueryClient(), enregistrer = useEnregistrer(), avis = useAvis(), pret = r.index.faits >= r.index.total;
  const [m, setM] = useState(r.modele_recherche), [aPart, setAPart] = useState(!!r.url_recherche), [url, setUrl] = useState(r.url_recherche), [cle, setCle] = useState('');
  const [occupe, setOccupe] = useState(false), [essai, setEssai] = useState<{ erreur: string | null; enregistre: boolean } | null>(null);
  const valider = async (e: FormEvent) => {
    e.preventDefault(); setOccupe(true); setEssai(null);
    let enregistre = false;
    try {
      const n = await enregistrer({ modele_recherche: m, url_recherche: aPart ? url : '', ...(aPart && cle ? { cle_recherche: cle } : {}) });
      enregistre = true; setUrl(n.url_recherche); setCle('');
      setEssai({ ...await appeler<{ erreur: string | null }>('POST', '/api/reglages/tester-recherche'), enregistre }); void client.invalidateQueries({ queryKey: ['reglages'] });
    } catch (x) { setEssai({ erreur: messageDe(x), enregistre }); }
    setOccupe(false);
  };
  const reconstruire = async () => { try { client.setQueryData(['reglages'], await appeler<Reglages>('POST', '/api/reglages/index')); avis({ texte: t('L’index est en reconstruction.') }); } catch (e) { avis({ texte: messageDe(e), erreur: true }); } };
  return <section aria-labelledby="t-sens"><h2 id="t-sens">{t('Recherche par le sens')}</h2><p className="discret">{t('Elle retrouve un document décrit avec d’autres mots que les siens. Changer de modèle refait tout l’index.')}</p>
    <form className="pile" onSubmit={valider}><div className="grille">
      <Champ label={t('Service')} aide={aPart ? t('Il reçoit le texte des documents et vos recherches.') : r.url}>{(p) => <select {...p} value={aPart ? 'autre' : 'meme'} onChange={(e) => setAPart(e.target.value === 'autre')}><option value="meme">{t('Le même que pour lire les documents')}</option><option value="autre">{t('Un autre service')}</option></select>}</Champ>
      {aPart && <><Champ label={t('Adresse du service')}>{(p) => <input {...p} type="url" required placeholder="https://api.openai.com/v1" value={url} onChange={(e) => setUrl(e.target.value)} />}</Champ>
        <Champ label={t('Clé')} aide={r.cle_recherche ? t('Une clé est enregistrée, elle finit par {fin}.', { fin: r.cle_recherche }) : undefined}>{(p) => <input {...p} type="password" autoComplete="off" required={!r.cle_recherche} placeholder={r.cle_recherche ? t('Laisser vide pour la garder') : t('Collez votre clé')} value={cle} onChange={(e) => setCle(e.target.value)} />}</Champ></>}
      <Champ label={t('Modèle')} aide={!r.index.total ? t('Aucun document à indexer.') : pret ? t('{n} passage indexé.|{n} passages indexés.', { n: r.index.total }) : t('Indexation : {faits} passages sur {total}.', { faits: r.index.faits, total: r.index.total })}>{(p) => <input {...p} required value={m} onChange={(e) => setM(e.target.value)} />}</Champ>
    </div><div className="rangee"><button className="bouton contour" disabled={occupe}>{occupe ? t('Test en cours…') : t('Enregistrer et tester')}</button><button type="button" className="bouton nu" disabled={!r.index.total} onClick={() => void reconstruire()}>{t('Reconstruire l’index')}</button></div>
    {essai && (essai.erreur === null ? <Alerte ton="bien">{t('Réglages enregistrés, la recherche par le sens marche.')}</Alerte> : <Alerte>{essai.enregistre ? t('Réglages enregistrés, mais le test échoue. {erreur}', { erreur: essai.erreur }) : essai.erreur}</Alerte>)}</form></section>;
};

const Plafond = ({ r }: { r: Reglages }) => {
  const enregistrer = useEnregistrer(), avis = useAvis(), [saisi, setSaisi] = useState(r.plafond.toLocaleString(locale(), { useGrouping: false })), v = Number(lireMontant(saisi) ?? NaN), bon = v >= 0;
  return <section aria-labelledby="t-plafond"><h2 id="t-plafond">{t('Plafond de dépense')}</h2><p className="discret">{t('Ce mois-ci : {depense} sur {plafond}. Une fois le plafond atteint, les nouveaux documents sont gardés et attendent le mois suivant, ou un plafond plus haut.', { depense: dollars(r.depense), plafond: dollars(r.plafond) })}</p>
    <meter min={0} max={Math.max(r.plafond, 0.01)} value={r.depense} high={r.plafond * 0.8} aria-label={t('Dépense du mois')} />
    <form className="grille" onSubmit={(e) => { e.preventDefault(); if (bon) void enregistrer({ plafond: v }).then(() => avis({ texte: t('Plafond enregistré.') })).catch((x) => avis({ texte: messageDe(x), erreur: true })); }}>
      <Champ label={t('Dépense maximale par mois, en dollars')} erreur={bon ? null : t('Écrivez un nombre, par exemple 5')}>{(p) => <input {...p} inputMode="decimal" value={saisi} onChange={(e) => setSaisi(e.target.value)} />}</Champ><div className="rangee bas"><button className="bouton contour" disabled={!bon || v === r.plafond}>{t('Enregistrer')}</button></div></form></section>;
};
