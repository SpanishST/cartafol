import type { z } from 'zod';
import { ErreurTraduisible, type Message } from './shared/i18n.ts';

export type Usage = { cout: number; entree: number; sortie: number; ms: number };
export const RIEN: Usage = { cout: 0, entree: 0, sortie: 0, ms: 0 };
export const additionner = (a: Usage, b: Usage): Usage => ({ cout: a.cout + b.cout, entree: a.entree + b.entree, sortie: a.sortie + b.sortie, ms: a.ms + b.ms });

/** Le service ne répond pas, refuse la clé, ou le plafond est atteint : réessayer plus tard, le document n'y est pour rien. */
export class MoteurIndisponible extends ErreurTraduisible {}
export class BudgetAtteint extends MoteurIndisponible {}
/** Le modèle a répondu, mais pas dans le format demandé, même après une relance. */
export class ReponseInvalide extends ErreurTraduisible {
  usage: Usage;
  constructor(message: Message | string, usage: Usage) { super(message); this.usage = usage; }
}

export type Demande<T> = { nom: string; schema: z.ZodType<T>; consigne: string; texte: string; images?: Buffer[] };

/** Contrat commun à tous les moteurs : API compatible OpenAI aujourd'hui, Claude Code et Codex plus tard. */
export type Moteur = {
  demander<T>(d: Demande<T>): Promise<{ valeur: T; usage: Usage }>;
  vectoriser(textes: string[]): Promise<{ vecteurs: Float32Array[]; usage: Usage }>;
};
