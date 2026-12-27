import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BudgetAtteint, type Moteur } from '@cartafol/core/engine.ts';
import { creerOpenRouter } from '@cartafol/core/openrouter.ts';
import { depenseDuMois } from './api-admin.ts';
import { rangerReception } from './api-devices.ts';
import { creerApi } from './api.ts';
import { creerAgents } from './agents.ts';
import { creerAppareils } from './devices.ts';
import { ouvrirBase, type Base } from './database.ts';
import type { Config } from './config.ts';
import { traduireDepart } from './default-domains.ts';
import { maintenant } from './documents.ts';
import { enClair, enLangue, langueSysteme, t, type Cle } from './i18n.ts';
import { creerOperations } from './operations.ts';
import { creerReglages, type GestionReglages } from './settings.ts';
import { creerSessions } from './sessions.ts';
import { creerStockage } from './storage.ts';
import { creerFile, type Journal } from './tasks.ts';
import { creerTelegram, type Telegram } from './telegram.ts';

const lireJeton = (config: Config): { jeton: string; fichier: string | null } => {
  if (config.CARTAFOL_TOKEN) return { jeton: config.CARTAFOL_TOKEN, fichier: null };
  const fichier = path.join(config.CARTAFOL_DATA, 'token.txt');
  if (!fs.existsSync(fichier)) fs.writeFileSync(fichier, randomBytes(24).toString('base64url') + '\n', { mode: 0o600 });
  return { jeton: fs.readFileSync(fichier, 'utf8').trim(), fichier };
};

/** Suit les réglages : un changement vaut dès la demande suivante. */
const moteurRegle = (reglages: GestionReglages, b: Base, pauseMs?: number): Moteur => {
  const actuel = () => {
    const c = reglages.lire();
    return creerOpenRouter({
      url: c.OPENROUTER_URL, cle: c.OPENROUTER_API_KEY, modele: c.MODEL, modeleTexte: c.TEXT_MODEL, raisonnement: c.REASONING,
      embeddings: { id: c.SEARCH_MODEL, dimensions: c.SEARCH_DIMENSIONS, service: c.SEARCH_URL ? { url: c.SEARCH_URL, cle: c.SEARCH_API_KEY } : undefined }, ...(pauseMs === undefined ? {} : { pauseMs }),
      avant: () => { const { MONTHLY_BUDGET: max } = reglages.lire(); if (depenseDuMois(b) >= max) throw new BudgetAtteint({ m: 'Plafond mensuel de {max} $ atteint. Il se change dans Cartafol, page Moteur IA.' satisfies Cle, p: { max } }); },
      apres: (a) => { b.faire('INSERT INTO appel (fait_le, route, modele, cout, entree, sortie, ms, erreur) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', maintenant(), a.route, a.modele, a.usage.cout, a.usage.entree, a.usage.sortie, a.usage.ms, a.erreur); },
    });
  };
  return { demander: (d) => actuel().demander(d), vectoriser: (t) => actuel().vectoriser(t) };
};

export const creerServeur = async (config: Config, o: { moteur?: Moteur; journal?: boolean | Journal; relier?: (lien: string) => void; delaiMs?: number; pauseMs?: number } = {}) => {
  const b = ouvrirBase(config.CARTAFOL_DATA);
  const reglages = creerReglages(b, config);
  /** Le journal suit la langue des fiches, pas celle de la personne qui a déclenché l'événement. */
  const ecrire = (f: (...a: string[]) => void) => (x: object, m: Cle) => enLangue(reglages.lire().CARTAFOL_LANGUAGE ?? langueSysteme(), () => f(t(m), JSON.stringify(x, (k, v) => (k === 'raison' && typeof v === 'string' ? enClair(v) : v))));
  const journal: Journal = typeof o.journal === 'object' ? o.journal : o.journal ? { info: ecrire(console.log), warn: ecrire(console.warn) } : { info() {}, warn() {} };
  if (config.CARTAFOL_LANGUAGE) traduireDepart(b, reglages.lire().CARTAFOL_LANGUAGE!);
  if (reglages.illisibles().length) journal.warn({ reglages: reglages.illisibles() }, 'secrets illisibles, la clé a changé : ressaisissez-les dans l’interface');
  const accorderIndex = (forcer = false) => { const c = reglages.lire(); b.accorder({ id: c.SEARCH_MODEL, dimensions: c.SEARCH_DIMENSIONS }, forcer); };
  accorderIndex();
  const { jeton, fichier } = lireJeton(config);
  const stockage = creerStockage(config.CARTAFOL_DATA);
  const moteur = o.moteur ?? moteurRegle(reglages, b, o.pauseMs);
  const langueFiches = () => reglages.lire().CARTAFOL_LANGUAGE ?? 'fr';
  const file = creerFile(b, stockage, moteur, journal, { langueFiches, ...(o.delaiMs === undefined ? {} : { delaiMs: o.delaiMs }) });
  const ops = creerOperations(b, stockage, file);

  let telegram: Telegram | null = null, ferme = false;
  const ouvrirTelegram = () => {
    const c = reglages.lire(), { TELEGRAM_TOKEN } = c;
    telegram = null;
    if (!TELEGRAM_TOKEN || ferme) { file.ecouter(() => {}); return; }
    // Les comptes reliés le sont à un bot précis : avec un autre, il faut recommencer.
    const bot = TELEGRAM_TOKEN.split(':')[0]!, connu = b.un<{ valeur: string }>("SELECT valeur FROM reglage WHERE cle = 'telegram_bot'")?.valeur;
    if (connu && connu !== bot) b.faire('DELETE FROM telegram_compte');
    b.faire("INSERT INTO reglage VALUES ('telegram_bot', ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur", bot);
    telegram = creerTelegram({ b, stockage, moteur, file, ops, config: { ...c, TELEGRAM_TOKEN }, effacer: () => reglages.lire().TELEGRAM_DELETE_PHOTOS === 'yes', langue: langueFiches, journal });
    telegram.demarrer(o.relier ?? (() => {}));
  };
  let bascule = Promise.resolve();
  const changerTelegram = () => (bascule = bascule.then(async () => { await telegram?.arreter(); ouvrirTelegram(); }));

  const app = await creerApi({ b, stockage, moteur, file, ops, reglages, sessions: creerSessions(b), appareils: creerAppareils(b), agents: creerAgents(b), port: config.PORT, telegram: () => telegram, changerTelegram, accorderIndex, jeton, journal: o.journal === true });
  file.demarrer();
  await rangerReception(stockage);
  ouvrirTelegram();
  return { app, base: b, jeton, fichierJeton: fichier, reglages, async fermer() { ferme = true; file.arreter(); await bascule; await telegram?.arreter(); await app.close(); b.fermer(); } };
};
