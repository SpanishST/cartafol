import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Base } from './database.ts';
import { Refus } from './operations.ts';

const DUREE_JOURS = 90;
const empreinte = (t: string) => createHash('sha256').update(t).digest('hex');
const hacher = (mdp: string, sel: Buffer) => new Promise<Buffer>((ok, non) => { scrypt(mdp.normalize('NFKC'), sel, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? non(e) : ok(k))); });

/** Un seul mot de passe pour l'interface web, et des sessions gardées sous forme d'empreintes. */
export const creerSessions = (b: Base) => {
  const secret = () => b.un<{ valeur: string }>("SELECT valeur FROM reglage WHERE cle = 'motdepasse'")?.valeur;
  const essais = new Map<string, { n: number; fin: number }>();

  const ecrire = async (mdp: string, nouveau: boolean) => {
    if (mdp.length < 8) throw new Refus(400, 'Choisissez au moins 8 caractères.');
    const sel = randomBytes(16), h = await hacher(mdp, sel), valeur = `${sel.toString('base64')}:${h.toString('base64')}`;
    const { changes } = nouveau ? b.faire("INSERT OR IGNORE INTO reglage VALUES ('motdepasse', ?)", valeur) : b.faire("UPDATE reglage SET valeur = ? WHERE cle = 'motdepasse'", valeur);
    if (!changes) throw new Refus(409, 'Un mot de passe existe déjà.');
  };
  const verifier = async (mdp: string, ip: string) => {
    const e = essais.get(ip);
    if (e && e.n >= 5 && e.fin > Date.now()) throw new Refus(429, 'Trop d’essais. Attendez une minute.');
    // Compté avant le calcul : des essais envoyés en même temps ne passent pas entre les mailles.
    essais.set(ip, { n: (e && e.fin > Date.now() ? e.n : 0) + 1, fin: Date.now() + 60_000 });
    if (essais.size > 1000) for (const [k, v] of essais) if (v.fin < Date.now()) essais.delete(k);
    const [sel, h] = (secret() ?? '').split(':').map((x) => Buffer.from(x, 'base64'));
    if (!sel || !h || !timingSafeEqual(await hacher(mdp, sel), h)) throw new Refus(401, 'Mot de passe incorrect.');
    essais.delete(ip);
  };
  const ouvrir = () => {
    const jeton = randomBytes(32).toString('base64url');
    b.faire("DELETE FROM session WHERE vue_le < datetime('now', ?)", `-${DUREE_JOURS} days`);
    b.faire("INSERT INTO session (empreinte, vue_le) VALUES (?, datetime('now'))", empreinte(jeton));
    return jeton;
  };
  return {
    duree: DUREE_JOURS * 86_400,
    configure: () => secret() !== undefined,
    valide(jeton: string | undefined) {
      if (!jeton) return false;
      const s = b.un<{ vieux: number }>("SELECT vue_le < datetime('now', '-1 day') vieux FROM session WHERE empreinte = ? AND vue_le >= datetime('now', ?)", empreinte(jeton), `-${DUREE_JOURS} days`);
      if (s?.vieux) b.faire("UPDATE session SET vue_le = datetime('now') WHERE empreinte = ?", empreinte(jeton));
      return !!s;
    },
    async creer(mdp: string) { await ecrire(mdp, true); return ouvrir(); },
    /** Vérifie le mot de passe sans ouvrir de session, pour relier un téléphone. */
    controler: verifier,
    async connecter(mdp: string, ip: string) { await verifier(mdp, ip); return ouvrir(); },
    /** Change le mot de passe et ferme toutes les autres sessions. */
    async changer(ancien: string, nouveau: string, ip: string) { await verifier(ancien, ip); await ecrire(nouveau, false); b.faire('DELETE FROM session'); return ouvrir(); },
    fermer(jeton: string | undefined) { if (jeton) b.faire('DELETE FROM session WHERE empreinte = ?', empreinte(jeton)); },
    oublier() { b.transaction(() => { b.faire("DELETE FROM reglage WHERE cle = 'motdepasse'"); b.faire('DELETE FROM session'); }); },
  };
};
export type Sessions = ReturnType<typeof creerSessions>;
