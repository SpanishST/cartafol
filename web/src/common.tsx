import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { envoyer, lire, type Espace } from './api.ts';
import { t } from './i18n.tsx';
import { basculerEspace, espacesValides } from '../../core/src/shared/spaces.ts';
import { typo } from '../../core/src/shared/text.ts';

const TRACES = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  check: <path d="M5 12.5l4.500 4.500L19 7.500" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  files: <><path d="M8 3h8l4 4v10H8z" /><path d="M8 7H4v14h12v-4" /></>,
  flag: <path d="M6 21V4h11l-2.500 4L17 12H6" />,
  chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9.500 3v3M14.500 3v3M9.500 18v3M14.500 18v3M3 9.500h3M3 14.500h3M18 9.500h3M18 14.500h3" /></>,
  chat: <path d="M4 5h16v11.500h-9L6.500 20v-3.500H4z" />,
  upload: <path d="M12 16V5M7.500 9L12 4.500 16.500 9M5 19.500h14" />,
  user: <><circle cx="12" cy="8.500" r="4" /><path d="M4.500 20c1-3.800 4-5.500 7.500-5.500s6.500 1.700 7.500 5.500" /></>,
  phone: <><rect x="7" y="3" width="10" height="18" rx="2.500" /><path d="M11 18h2" /></>,
  spaces: <><rect x="3.500" y="5" width="7.500" height="14" rx="1.500" /><rect x="13" y="5" width="7.500" height="14" rx="1.500" /></>,
  plug: <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
};
export type NomIcone = keyof typeof TRACES;
export const Icone = ({ nom, taille = 20 }: { nom: NomIcone; taille?: number }) => <svg className="icone" aria-hidden="true" width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round">{TRACES[nom]}</svg>;

export const Vignette = ({ page, taille = 'petite' }: { page: number; taille?: 'mini' | 'petite' | 'moyenne' | 'grande' }) => <img className={`vignette ${taille}`} src={`/api/pages/${page}/image?largeur=${taille === 'grande' ? 480 : 160}`} alt="" loading="lazy" />;

/** Titre de l'onglet, et reprise de la lecture en haut de page à chaque changement d'écran. */
export const usePage = (titre: string) => {
  useEffect(() => { document.title = titre === 'Cartafol' ? titre : `${titre} · Cartafol`; }, [titre]);
};

export const Champ = ({ label, aide, erreur, children }: { label: string; aide?: ReactNode; erreur?: string | null; children: (p: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }) => ReactNode }) => {
  const id = useId(), sous = aide || erreur ? `${id}-aide` : undefined;
  return <div className="champ"><label htmlFor={id}>{label}</label>{children({ id, 'aria-describedby': sous, 'aria-invalid': erreur ? true : undefined })}{sous && <div id={sous} className={erreur ? 'erreur' : 'discret'}>{erreur ? typo(erreur) : typeof aide === 'string' ? typo(aide) : aide}</div>}</div>;
};
export const Alerte = ({ children, ton = 'erreur' }: { children: ReactNode; ton?: 'erreur' | 'info' | 'bien' }) => <div role={ton === 'erreur' ? 'alert' : 'status'} className={`alerte ${ton}`}>{typeof children === 'string' ? typo(children) : children}</div>;
/** Rend faux si le navigateur refuse. Le presse-papiers moderne demande HTTPS, rare à la maison. */
export const copierTexte = async (texte: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(texte); return true; } catch { const z = document.createElement('textarea'); z.value = texte; document.body.append(z); z.select(); const ok = document.execCommand('copy'); z.remove(); return ok; }
};
export const messageDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const Dialogue = ({ titre, fermer, large, children }: { titre: string; fermer: () => void; large?: boolean; children: ReactNode }) => {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-labelledby={id} className={large ? 'large' : ''} onCancel={(e) => { e.preventDefault(); fermer(); }} onClick={(e) => { if (e.target === e.currentTarget) fermer(); }}>
    <div className="dialogue"><div className="rangee entre"><h2 id={id}>{titre}</h2><button type="button" className="rond" aria-label={t('Fermer')} onClick={fermer}><Icone nom="close" /></button></div>{children}</div>
  </dialog>;
};

// --- Messages brefs en bas de l'écran
type Avis = { id: number; texte: string; action?: { libelle: string; faire: () => void }; erreur?: boolean };
const ContexteAvis = createContext<(a: Omit<Avis, 'id'>) => void>(() => {});
export const useAvis = () => useContext(ContexteAvis);
export const FournisseurAvis = ({ children }: { children: ReactNode }) => {
  const [avis, poser] = useState<Avis | null>(null), numero = useRef(0);
  useEffect(() => { if (!avis) return; const m = setTimeout(() => poser(null), avis.action || avis.erreur ? 9000 : 5000); return () => clearTimeout(m); }, [avis]);
  return <ContexteAvis.Provider value={(a) => poser({ ...a, id: ++numero.current })}>{children}
    <div className="avis" role="status" aria-live="polite">{avis && <div key={avis.id} className={avis.erreur ? 'rate' : ''}><span>{typo(avis.texte)}</span>{avis.action && <button type="button" onClick={() => { avis.action!.faire(); poser(null); }}>{avis.action.libelle}</button>}<button type="button" className="rond" aria-label={t('Fermer ce message')} onClick={() => poser(null)}><Icone nom="close" taille={18} /></button></div>}</div>
  </ContexteAvis.Provider>;
};

// --- Espaces : rien ne les montre tant qu'il n'y en a qu'un
const ESPACES = { queryKey: ['espaces'], queryFn: lire<Espace[]>('/api/espaces') };
export const useEspaces = () => useQuery(ESPACES);
/** Lit « espaces=1,3 » dans une adresse. */
export const espacesDe = (recherche: string): number[] => (new URLSearchParams(recherche).get('espaces') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
export const FiltreEspaces = ({ choisis, changer }: { choisis: number[]; changer: (n: number[]) => void }) => {
  const { data } = useEspaces(), tous = data?.map((e) => e.id) ?? [], valides = espacesValides(choisis, tous);
  // Un espace supprimé peut rester dans une adresse gardée en favori.
  const perdus = !!data && valides.length !== choisis.length;
  useEffect(() => { if (perdus) changer(valides); });
  if (!data || data.length < 2) return null;
  return <div role="group" aria-label={t('Filtrer par espace')} className="filtres espaces"><button type="button" aria-pressed={!valides.length} onClick={() => changer([])}>{t('Tous les espaces')}</button>{data.map((e) => <button key={e.id} type="button" aria-pressed={valides.includes(e.id)} onClick={() => changer(basculerEspace(valides, e.id, tous))}>{e.nom}</button>)}</div>;
};

// --- Ajout de fichiers, par bouton ou par glisser-déposer
const ContexteAjout = createContext<{ ajouter: (f: File[]) => void; occupe: boolean }>({ ajouter: () => {}, occupe: false });
export const FournisseurAjout = ({ children }: { children: ReactNode }) => {
  const [occupe, setOccupe] = useState(false), [survol, setSurvol] = useState(false), avis = useAvis(), client = useQueryClient();
  const [aRanger, setARanger] = useState<File[]>([]), espaces = useEspaces();
  const ajouter = async (fichiers: File[]) => {
    if (!fichiers.length) return;
    const tous = await client.ensureQueryData(ESPACES).catch(() => []);
    if (tous.length > 1) setARanger((avant) => [...avant, ...fichiers]); else await expedier(fichiers, null);
  };
  const expedier = async (fichiers: File[], espace: number | null) => {
    setARanger([]);
    setOccupe(true);
    const b = await envoyer(fichiers, espace);
    setOccupe(false);
    void client.invalidateQueries({ queryKey: ['envois'] });
    const phrases = [b.recus ? t('{n} fichier reçu, lecture en cours.|{n} fichiers reçus, lecture en cours.', { n: b.recus }) : '', b.doublons.length ? t('Déjà enregistré : {noms}.', { noms: b.doublons.join(', ') }) : '', ...b.erreurs];
    avis({ texte: phrases.filter(Boolean).join(' '), erreur: b.erreurs.length > 0 });
  };
  const courant = useRef(ajouter); courant.current = ajouter;
  useEffect(() => {
    let n = 0;
    const fichiers = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const entrer = (e: DragEvent) => { if (fichiers(e)) { n++; setSurvol(true); } }, sortir = (e: DragEvent) => { if (fichiers(e) && --n <= 0) { n = 0; setSurvol(false); } };
    const passer = (e: DragEvent) => { if (fichiers(e)) e.preventDefault(); };
    const lacher = (e: DragEvent) => { if (!fichiers(e)) return; e.preventDefault(); n = 0; setSurvol(false); void courant.current([...(e.dataTransfer?.files ?? [])]); };
    addEventListener('dragenter', entrer); addEventListener('dragleave', sortir); addEventListener('dragover', passer); addEventListener('drop', lacher);
    return () => { removeEventListener('dragenter', entrer); removeEventListener('dragleave', sortir); removeEventListener('dragover', passer); removeEventListener('drop', lacher); };
  }, []);
  return <ContexteAjout.Provider value={{ ajouter: (f) => void ajouter(f), occupe }}>{children}
    {aRanger.length > 0 && <Dialogue titre={t('Dans quel espace ?')} fermer={() => setARanger([])}><p>{aRanger.length > 1 ? t('{n} fichiers à ranger.', { n: aRanger.length }) : aRanger[0]!.name}</p><div className="choix">{espaces.data?.map((e) => <button key={e.id} type="button" className="bouton contour" onClick={() => void expedier(aRanger, e.id)}>{e.nom}</button>)}</div></Dialogue>}
    {survol && <div className="depot" aria-hidden="true"><div><Icone nom="upload" taille={40} />{t('Déposez vos fichiers pour les ajouter')}</div></div>}</ContexteAjout.Provider>;
};
export const BoutonAjout = ({ className = 'contour' }: { className?: string }) => {
  const { ajouter, occupe } = useContext(ContexteAjout), ref = useRef<HTMLInputElement>(null);
  return <><input ref={ref} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { ajouter([...(e.target.files ?? [])]); e.target.value = ''; }} />
    <button type="button" className={`bouton haut ${className}`} disabled={occupe} onClick={() => ref.current?.click()}><Icone nom="upload" />{occupe ? t('Envoi…') : t('Ajouter un fichier')}</button></>;
};
