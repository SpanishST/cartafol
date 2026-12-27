import { createHash, randomBytes } from 'node:crypto';
import type { Base } from './database.ts';
import { maintenant } from './documents.ts';
import { Refus } from './operations.ts';

const LIEN_MS = 10 * 60_000;
const empreinte = (t: string) => createHash('sha256').update(t).digest('hex');
export type Appareil = { id: number; nom: string; relie_le: string; vu_le: string };

/** Téléphones reliés : chacun a son jeton, gardé sous forme d'empreinte et révocable seul. */
export const creerAppareils = (b: Base) => {
  // En mémoire : un code oublié disparaît au redémarrage.
  const codes = new Map<string, number>();
  const relier = (nom: string) => {
    const jeton = randomBytes(32).toString('base64url'), t = maintenant();
    const id = Number(b.faire('INSERT INTO appareil (nom, empreinte, relie_le, vu_le) VALUES (?, ?, ?, ?)', nom, empreinte(jeton), t, t).lastInsertRowid);
    return { id, jeton };
  };
  return {
    lister: () => b.tous<Appareil>('SELECT id, nom, relie_le, vu_le FROM appareil ORDER BY relie_le, id'),
    creerCode() {
      const t = Date.now();
      for (const [c, fin] of codes) if (fin < t) codes.delete(c);
      const code = randomBytes(16).toString('base64url');
      codes.set(empreinte(code), t + LIEN_MS);
      return { code, expire: new Date(t + LIEN_MS).toISOString() };
    },
    relier,
    relierParCode(code: string, nom: string) {
      const e = empreinte(code), fin = codes.get(e);
      codes.delete(e);
      if (!fin || fin < Date.now()) throw new Refus(401, 'Ce code a déjà servi ou a expiré. Affichez-en un nouveau.');
      return relier(nom);
    },
    /** Numéro du téléphone qui présente ce jeton. */
    reconnaitre(jeton: string): number | null {
      const a = b.un<{ id: number; vu_le: string }>('SELECT id, vu_le FROM appareil WHERE empreinte = ?', empreinte(jeton));
      if (!a) return null;
      if (Date.now() - Date.parse(a.vu_le) > 60_000) b.faire('UPDATE appareil SET vu_le = ? WHERE id = ?', maintenant(), a.id);
      return a.id;
    },
    retirer(id: number) { if (!b.faire('DELETE FROM appareil WHERE id = ?', id).changes) throw new Refus(404, 'Téléphone inconnu.'); },
  };
};
export type Appareils = ReturnType<typeof creerAppareils>;
