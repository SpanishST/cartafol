import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Domaine, Espace, Fiche, Modification } from '../../core/src/shared/contract.ts';
import { t } from './logic/i18n.ts';
import { appeler, garder, lireCopie, lireOuGarde, messageDe } from './native/api.ts';
import { useAvis } from './ui.tsx';

export type FicheLue = Fiche & { horsLigne?: true };
export const useDocument = (id: number) => useQuery({ queryKey: ['document', id], queryFn: () => lireOuGarde<Fiche>(`document-${id}`, `/api/documents/${id}`), refetchInterval: (q) => (q.state.data?.etat === 'en_cours' ? 1500 : false) });
/** Une liste gardée revient sous forme d'objet, avec « horsLigne » en plus. */
const lireListe = async <T extends object>(nom: string, chemin: string) => (Object.values(await lireOuGarde<Record<string, T>>(nom, chemin)) as unknown[]).filter((x): x is T => typeof x === 'object' && x !== null);
export const useDomaines = () => useQuery({ queryKey: ['domaines'], queryFn: () => lireListe<Domaine>('domaines', '/api/domaines') });
export const LIRE_ESPACES = { queryKey: ['espaces'], queryFn: () => lireListe<Espace>('espaces', '/api/espaces') };
/** Les espaces, ou une liste vide s'il n'y en a qu'un : il n'y a alors rien à montrer. La copie du téléphone sert en attendant le serveur. */
export const useEspaces = (): Espace[] => { const { data } = useQuery({ ...LIRE_ESPACES, placeholderData: () => lireCopie<Espace[]>('espaces') ?? undefined }); return data && data.length > 1 ? data : []; };

/** Corrige, met à jour ce qui est affiché, et propose d'annuler quand une seule valeur a changé. */
export const useCorriger = (id: number) => {
  const client = useQueryClient(), avis = useAvis();
  const poser = (n: Fiche) => { garder(n); client.setQueryData(['document', id], n); for (const k of ['documents', 'domaines', 'recherche', 'envoi']) void client.invalidateQueries({ queryKey: [k] }); };
  const corriger = async (m: Modification, texte: string): Promise<Fiche | null> => {
    try {
      const n = await appeler<Fiche>('PATCH', `/api/documents/${id}`, m), c = n.corrections;
      poser(n);
      avis(c?.length === 1 ? { texte, action: { titre: t('Annuler##correction'), faire: () => void appeler<Fiche>('POST', `/api/corrections/${c[0]!}/annuler`).then(poser).catch((e) => avis({ texte: messageDe(e) })) } } : { texte });
      return n;
    } catch (e) { avis({ texte: messageDe(e) }); return null; }
  };
  return { corriger, poser };
};
