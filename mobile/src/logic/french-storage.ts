import type { ServerLink } from './link.ts';
import type { Batch } from './queue.ts';

/** Up to version 1.2.0 the app kept its data under French names. These read them once, so that an update loses nothing. */
type FrenchBatch = {
  id: string; cree_le: string; pages: { fichier: string; nom: string; envoyee: boolean }[]; coupes: number[] | null; espace?: number | null;
  etat: 'brouillon' | 'attente' | 'recu' | 'refuse'; doublons: string[]; suivi: boolean;
};
const STATUS = { brouillon: 'draft', attente: 'waiting', recu: 'received', refuse: 'refused' } as const;

/** The error is dropped: its text was a French key. A refused batch can be sent again and says why. */
export const batchFromFrench = (json: string): Batch => {
  const l = JSON.parse(json) as FrenchBatch;
  return {
    id: l.id, created_at: l.cree_le, pages: l.pages.map((p) => ({ file: p.fichier, name: p.nom, sent: p.envoyee })), splits: l.coupes, ...(l.espace === undefined ? {} : { space: l.espace }),
    status: STATUS[l.etat], error: null, duplicates: l.doublons, tracked: l.suivi,
  };
};

export const linkFromFrench = (json: string): ServerLink => {
  const l = JSON.parse(json) as { serveur: string; jeton: string; id: number };
  return { server: l.serveur, token: l.jeton, id: l.id };
};
