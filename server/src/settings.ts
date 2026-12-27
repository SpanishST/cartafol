import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Base } from './database.ts';
import type { Config } from './config.ts';

export const MODIFIABLES = ['CARTAFOL_LANGUAGE', 'OPENROUTER_URL', 'OPENROUTER_API_KEY', 'MODEL', 'TEXT_MODEL', 'REASONING', 'SEARCH_MODEL', 'SEARCH_URL', 'SEARCH_API_KEY', 'MONTHLY_BUDGET', 'TELEGRAM_TOKEN', 'TELEGRAM_DELETE_PHOTOS'] as const;
type Cle = (typeof MODIFIABLES)[number];
export type Reglages = Pick<Config, Cle>;
const SECRETS = new Set<Cle>(['OPENROUTER_API_KEY', 'SEARCH_API_KEY', 'TELEGRAM_TOKEN']);

/** Réglages de l'interface. Ils passent devant le .env ; les secrets sont chiffrés avec une clé gardée hors de la base. */
export const creerReglages = (b: Base, config: Config) => {
  const fichier = path.join(config.CARTAFOL_DATA, 'secret-key');
  if (!fs.existsSync(fichier)) fs.writeFileSync(fichier, randomBytes(32), { mode: 0o600 });
  const cle = fs.readFileSync(fichier);

  const chiffrer = (t: string) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', cle, iv); const corps = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), corps]).toString('base64'); };
  const dechiffrer = (t: string) => { const o = Buffer.from(t, 'base64'), d = createDecipheriv('aes-256-gcm', cle, o.subarray(0, 12)); d.setAuthTag(o.subarray(12, 28)); return Buffer.concat([d.update(o.subarray(28)), d.final()]).toString('utf8'); };

  const illisibles: string[] = [];
  const charger = (): Config => {
    const lus: Record<string, unknown> = {};
    illisibles.length = 0;
    for (const { cle: k, valeur } of b.tous<{ cle: string; valeur: string }>("SELECT substr(cle, 3) cle, valeur FROM reglage WHERE cle LIKE 'r:%'")) {
      // Clé perdue, par exemple après une restauration partielle : le réglage est à ressaisir, le reste marche.
      try { lus[k] = JSON.parse(SECRETS.has(k as Cle) ? dechiffrer(valeur) : valeur); } catch { illisibles.push(k); }
    }
    return { ...config, ...lus };
  };
  let courant = charger();
  return {
    lire: () => courant,
    illisibles: () => [...illisibles],
    /** null efface le réglage : la valeur du .env, ou celle par défaut, reprend. */
    modifier(p: { [K in Cle]?: Reglages[K] | null | undefined }) {
      b.transaction(() => {
        for (const k of MODIFIABLES) {
          const v = p[k];
          if (v === undefined) continue;
          if (v === null) { b.faire('DELETE FROM reglage WHERE cle = ?', `r:${k}`); continue; }
          const texte = JSON.stringify(v);
          b.faire('INSERT INTO reglage VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur', `r:${k}`, SECRETS.has(k) ? chiffrer(texte) : texte);
        }
      });
      courant = charger();
    },
  };
};
export type GestionReglages = ReturnType<typeof creerReglages>;
