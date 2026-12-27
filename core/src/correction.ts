import { z } from 'zod';
import { dateValide, montantValide, type Domaine } from './harness.ts';
import type { Moteur } from './engine.ts';

export type Corrigeable = { titre: string; description: string; type: string; domaine: string | null; emetteur: string | null; date: string | null; champs: { id: number; cle: string; nature: string; valeur: string }[] };
export type Correction = { titre?: string; description?: string; type?: string; domaine?: string; emetteur?: string; date?: string; champs?: { id: number; valeur: string }[] };

const SIMPLES = ['titre', 'description', 'type', 'emetteur', 'date'] as const;

/** Traduit une phrase en une seule modification, ou null. Le modèle propose, le code vérifie. */
export const comprendreCorrection = async (m: Moteur, d: Corrigeable, phrase: string, domaines: Domaine[]): Promise<Correction | null> => {
  const cibles = [...SIMPLES, 'domaine', ...d.champs.map((c) => `champ_${c.id}`), 'aucun'] as [string, ...string[]];
  const { valeur: r } = await m.demander({
    nom: 'correction',
    schema: z.strictObject({ cible: z.enum(cibles), valeur: z.string() }),
    consigne: `L'utilisateur veut corriger une information d'un document déjà classé. Traduis sa phrase en une seule modification.
- cible : l'information à changer, ou « aucun » si la phrase ne demande pas de correction claire.
- valeur : la nouvelle valeur complète. Une date s'écrit AAAA-MM-JJ, un montant 84.20 sans devise. Pour le domaine, reprends exactement un nom de la liste.
N'invente aucune valeur que la phrase ne donne pas. Une date sans année garde l'année de l'ancienne valeur, sinon la plus récente déjà passée. Nous sommes le ${new Date().toISOString().slice(0, 10)}.`,
    texte: JSON.stringify({ document: { ...Object.fromEntries(SIMPLES.map((k) => [k, d[k]])), domaine: d.domaine, ...Object.fromEntries(d.champs.map((c) => [`champ_${c.id}`, { cle: c.cle, nature: c.nature, valeur: c.valeur }])) }, domaines: domaines.map((x) => x.nom), phrase }),
  });
  const valeur = r.valeur.trim();
  if (r.cible === 'aucun' || !valeur) return null;
  if (r.cible === 'domaine') { const nom = domaines.find((x) => x.nom.toLowerCase() === valeur.toLowerCase())?.nom; return nom ? { domaine: nom } : null; }
  if (r.cible === 'date') return dateValide(valeur) ? { date: valeur } : null;
  const champ = d.champs.find((c) => r.cible === `champ_${c.id}`);
  if (!champ) return { [r.cible]: valeur };
  if ((champ.nature === 'date' && !dateValide(valeur)) || (champ.nature === 'montant' && !montantValide(valeur))) return null;
  return { champs: [{ id: champ.id, valeur }] };
};
