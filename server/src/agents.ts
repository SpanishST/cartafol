import { createHash, randomBytes } from 'node:crypto';
import type { Base } from './database.ts';
import { maintenant } from './documents.ts';
import { Refus } from './operations.ts';

const LIEN_MS = 15 * 60_000;
const empreinte = (t: string) => createHash('sha256').update(t).digest('hex');
/** `modifier` : 0 pour un agent qui peut seulement lire. `vu_le` est vide tant qu'il ne s'est pas connecté. */
export type Agent = { id: number; nom: string; modifier: number; cree_le: string; vu_le: string | null };
/** Ce qu'un lien permet, et rien d'autre : lire un PDF, ou déposer les fichiers d'un envoi. */
export type Lien = { agent: number } & ({ sorte: 'pdf'; document: number } | { sorte: 'envoi'; envoi: string; espace: number | null; seul: boolean });

/** Agents IA reliés par MCP : chacun a son jeton, gardé sous forme d'empreinte et révocable seul. Il n'ouvre que /mcp, pas l'API. */
export const creerAgents = (b: Base) => {
  const AGENT = 'SELECT id, nom, modifier, cree_le, vu_le FROM agent';
  // En mémoire : les liens disparaissent au redémarrage.
  const liens = new Map<string, Lien & { fin: number }>();
  return {
    lister: () => b.tous<Agent>(`${AGENT} ORDER BY id`),
    creer(nom: string, modifier: boolean) {
      const jeton = `cartafol_${randomBytes(32).toString('base64url')}`;
      return { id: Number(b.faire('INSERT INTO agent (nom, empreinte, modifier, cree_le) VALUES (?, ?, ?, ?)', nom, empreinte(jeton), Number(modifier), maintenant()).lastInsertRowid), jeton };
    },
    reconnaitre(jeton: string): Agent | null {
      const a = b.un<Agent>(`${AGENT} WHERE empreinte = ?`, empreinte(jeton));
      if (a && (!a.vu_le || Date.now() - Date.parse(a.vu_le) > 60_000)) b.faire('UPDATE agent SET vu_le = ? WHERE id = ?', maintenant(), a.id);
      return a ?? null;
    },
    retirer(id: number) { if (!b.faire('DELETE FROM agent WHERE id = ?', id).changes) throw new Refus(404, 'Agent inconnu.'); },
    creerLien(l: Lien) {
      const t = Date.now(), code = randomBytes(24).toString('base64url');
      for (const [c, { fin }] of liens) if (fin < t) liens.delete(c);
      liens.set(empreinte(code), { ...l, fin: t + LIEN_MS });
      return { code, expire: new Date(t + LIEN_MS).toISOString() };
    },
    /** Un lien ne survit pas au retrait de l'agent qui l'a demandé. */
    lien<S extends Lien['sorte']>(code: string, sorte: S): Extract<Lien, { sorte: S }> {
      const l = liens.get(empreinte(code));
      if (!l || l.sorte !== sorte || l.fin < Date.now() || !b.un('SELECT 1 FROM agent WHERE id = ?', l.agent)) throw new Refus(404, 'Ce lien a expiré. Demandez-en un nouveau à votre agent.');
      return l as unknown as Extract<Lien, { sorte: S }>;
    },
  };
};
export type Agents = ReturnType<typeof creerAgents>;
