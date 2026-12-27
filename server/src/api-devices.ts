import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Numero, valider } from './api.ts';
import type { Appareils } from './devices.ts';
import type { Config } from './config.ts';
import { t } from './i18n.ts';
import { dessiner } from './link.ts';
import { Refus, type Operations } from './operations.ts';
import type { Sessions } from './sessions.ts';
import type { Stockage } from './storage.ts';

const OCTETS_MAX = 50 * 1024 * 1024, PAGES_MAX = 200, GARDE_MS = 14 * 86_400_000;
/** Pages reçues une à une, en attendant la fin de l'envoi. */
const RECEPTION = 'inbox';
const Coupes = z.array(z.int().min(2).max(PAGES_MAX)).nullable();

/** Efface les réceptions abandonnées : téléphone perdu, app désinstallée. */
export const rangerReception = async (stockage: Stockage) => {
  const racine = stockage.absolu(RECEPTION);
  for (const id of await fs.readdir(racine).catch(() => [])) {
    const d = path.join(racine, id), s = await fs.stat(d).catch(() => null);
    // Seulement les dossiers des téléphones : les fichiers sont des photos Telegram, qui attendent « Terminé » sans limite.
    if (s?.isDirectory() && Date.now() - s.mtimeMs > GARDE_MS) await fs.rm(d, { recursive: true, force: true });
  }
};

/** Adresses de ce serveur sur le réseau local, quand on l'ouvre par « localhost ». */
const adressesLocales = (port: number) => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => `http://${i!.address}:${port}`);

export const routesAppareils = (app: FastifyInstance, { appareils, sessions, ops, stockage, port }: { appareils: Appareils; sessions: Sessions; ops: Operations; stockage: Stockage; port: Config['PORT'] }) => {
  // --- Liaison
  app.get('/api/appareils', async () => ({ appareils: appareils.lister(), adresses: adressesLocales(port) }));
  /** `adresse` : celle que le téléphone devra appeler. Le serveur ne peut pas la deviner derrière un proxy. */
  app.post('/api/appareils/lien', async (req) => {
    const { adresse } = valider(z.strictObject({ adresse: z.url({ protocol: /^https?$/, error: 'adresse invalide' }) }), req.body);
    const { code, expire } = appareils.creerCode();
    const lien = `cartafol://link?${new URLSearchParams({ serveur: new URL(adresse).origin, code })}`;
    return { lien, expire, qr: await dessiner(lien) };
  });
  /** Seule route ouverte sans être connecté : il faut un code affiché par le serveur, ou le mot de passe. */
  app.post('/api/appareils', async (req, rep) => {
    const nom = z.string().trim().min(1).max(60).default(() => t('Téléphone'));
    const p = valider(z.union([z.strictObject({ code: z.string().max(100), nom }), z.strictObject({ motdepasse: z.string().max(200), nom })]), req.body);
    if ('motdepasse' in p) await sessions.controler(p.motdepasse, req.ip);
    rep.code(201);
    return 'code' in p ? appareils.relierParCode(p.code, p.nom) : appareils.relier(p.nom);
  });
  app.delete('/api/appareils/:id', async (req, rep) => { appareils.retirer(valider(Numero, req.params).id); rep.code(204); });
  /** Le téléphone se retire lui-même. */
  app.delete('/api/appareils/moi', async (req, rep) => { if (req.appareil === null) throw new Refus(400, 'Réservé aux téléphones reliés.'); appareils.retirer(req.appareil); rep.code(204); });

  // --- Envoi page par page : après une coupure, seules les pages manquantes repartent.
  const Page = z.object({ id: z.uuid(), n: z.coerce.number().int().min(1).max(PAGES_MAX) });
  const dossier = (id: string) => `${RECEPTION}/${id.toLowerCase()}`;
  const connu = (id: string) => { try { return ops.etatEnvoi(id); } catch (e) { if (e instanceof Refus) return null; throw e; } };
  void app.register(async (sous) => {
    sous.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: OCTETS_MAX }, (_req, corps, fini) => fini(null, corps));
    sous.put('/api/envois/:id/pages/:n', { bodyLimit: OCTETS_MAX }, async (req, rep) => {
      const { id, n } = valider(Page, req.params);
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Refus(400, 'Page vide.');
      if (!connu(id)) await stockage.ecrire(`${dossier(id)}/${n}`, req.body);
      rep.code(204);
    });
  });
  // Une demande à la fois par envoi : le téléphone répète la sienne quand la réponse s'est perdue.
  const enCours = new Map<string, Promise<unknown>>();
  const chacunSonTour = async <T>(id: string, f: () => Promise<T>): Promise<T> => {
    const p = (enCours.get(id) ?? Promise.resolve()).then(f, f);
    enCours.set(id, p);
    try { return await p; } finally { if (enCours.get(id) === p) enCours.delete(id); }
  };
  app.post('/api/envois/:id/terminer', async (req, rep) => chacunSonTour((req.params as { id: string }).id, async () => {
    const { id } = valider(z.object({ id: z.uuid() }), req.params);
    const p = valider(z.strictObject({ noms: z.array(z.string().trim().min(1).max(200)).min(1).max(PAGES_MAX), coupes: Coupes.default(null), espace: z.int().positive().optional() }), req.body);
    const deja = connu(id);
    if (deja) return { ...deja, doublons: [] };
    const presentes = new Set((await fs.readdir(stockage.absolu(dossier(id))).catch(() => [])).filter((f) => /^\d+$/.test(f)).map(Number));
    const manquantes = p.noms.map((_, i) => i + 1).filter((n) => !presentes.has(n));
    if (manquantes.length) return rep.code(409).send({ erreur: t('Des pages manquent encore.'), manquantes });
    const reception = ops.recevoir();
    let r: ReturnType<typeof reception.terminer>;
    try {
      for (const [i, nom] of p.noms.entries()) await reception.ajouter(nom, await stockage.lire(`${dossier(id)}/${i + 1}`));
      r = reception.terminer(id, p.coupes, p.espace);
    } finally { await reception.nettoyer(); }
    await fs.rm(stockage.absolu(dossier(id)), { recursive: true, force: true });
    if (r.nouveau) rep.code(202);
    return { ...(r.envoi ? ops.etatEnvoi(r.envoi) : { id: null, etat: 'doublon' as const }), doublons: r.doublons };
  }));
};
