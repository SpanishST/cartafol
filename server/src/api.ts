import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multipart from '@fastify/multipart';
import statique from '@fastify/static';
import { dateValide } from '@cartafol/core/harness.ts';
import type { Session } from '@cartafol/core/shared/contract.ts';
import { choisirLangue } from '@cartafol/core/shared/i18n.ts';
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { z } from 'zod';
import { depenseDuMois, routesAdmin, type Services } from './api-admin.ts';
import { routesAgents } from './api-agents.ts';
import { routesAppareils } from './api-devices.ts';
import type { Agents } from './agents.ts';
import type { Appareils } from './devices.ts';
import { racine } from './config.ts';
import { enClair, enLangue, expliquer, t, type Langue } from './i18n.ts';
import { DOCUMENT, presenter, Refus, type Ligne, type Operations } from './operations.ts';
import { prochaineQuestion } from './questions.ts';
import { chercher, extrait, proches } from './search.ts';
import type { Sessions } from './sessions.ts';
import type { Stockage } from './storage.ts';

/** Données refusées. L'explication s'écrit à la fin, dans la langue de la demande. */
class Invalide extends Error { statusCode = 400; detail: z.ZodError; constructor(detail: z.ZodError) { super('Données refusées.'); this.detail = detail; } }
export const valider = <T>(schema: z.ZodType<T>, v: unknown): T => { const r = schema.safeParse(v ?? {}, { reportInput: true }); if (!r.success) throw new Invalide(r.error); return r.data; };
export const Numero = z.object({ id: z.coerce.number().int().positive() });
/** « 1,3 » : seulement ces espaces. Absent ou vide : tous. */
export const Espaces = z.string().regex(/^(\d+(,\d+)*)?$/, 'écrire des numéros d’espace comme 1,3').transform((v) => (v ? v.split(',').map(Number) : [])).optional();
/** Reçoit les fichiers d'un formulaire et crée l'envoi. `lire` tire ses réglages des autres champs. */
export const recevoirFormulaire = async (req: FastifyRequest, ops: Operations, lire: (champs: Record<string, unknown>) => { id: string; coupes: number[] | null; espace?: number | null | undefined }) => {
  const champs: Record<string, unknown> = {}, reception = ops.recevoir();
  try {
    for await (const part of req.parts()) {
      if (part.type === 'field') { champs[part.fieldname] = part.value; continue; }
      await reception.ajouter(part.filename || t('sans nom'), await part.toBuffer());
    }
    const { id, coupes, espace } = lire(champs);
    return reception.terminer(id, coupes, espace);
  } finally { await reception.nettoyer(); }
};
const COOKIE = 'cartafol';
const INTERFACE = path.join(racine, 'web/dist');

declare module 'fastify' { interface FastifyRequest { parJeton: boolean; appareil: number | null; langue: Langue } }

export const creerApi = async (c: Services & { stockage: Stockage; sessions: Sessions; appareils: Appareils; agents: Agents; port: number; jeton: string; journal?: boolean; interface?: string }): Promise<FastifyInstance> => {
  const { b, stockage, moteur, ops, sessions, reglages } = c;
  const app = Fastify({ logger: c.journal ? { level: 'info' } : false, logController: new LogController({ disableRequestLogging: true }) });
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 200, fields: 10 } });

  // Lire le corps d'une demande fait perdre le contexte : la langue est posée au début, puis de nouveau avant la route.
  app.decorateRequest('langue', 'fr');
  app.addHook('onRequest', (req, _rep, suite) => { req.langue = choisirLangue(req.headers['accept-language']) ?? reglages.lire().CARTAFOL_LANGUAGE ?? 'fr'; enLangue(req.langue, suite); });
  app.addHook('preValidation', (req, _rep, suite) => enLangue(req.langue, suite));

  const empreinte = (t: string) => createHash('sha256').update(t).digest();
  const attendu = empreinte(c.jeton);
  const jetonSession = (req: FastifyRequest) => new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];
  const PUBLIC = new Set(['/api/sante', '/api/session']);
  /** Un téléphone perdu ne doit pas donner accès aux clés, au bot, aux agents ni aux autres appareils. */
  const RESERVE = /^\/api\/(reglages|telegram|compte|session|agents|appareils(?!\/moi$))(\/|$)/;
  app.addHook('onRequest', async (req, rep) => {
    rep.headers({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
    if (!/^\/api(\/|\?|$)/.test(req.url)) return;
    rep.header('Cache-Control', 'no-store');
    // Jeton fixe : pour les programmes. Il ne dépend d'aucun cookie, donc pas de contrôle d'origine.
    const recu = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (recu !== undefined) {
      if (timingSafeEqual(empreinte(recu), attendu)) { req.parJeton = true; return; }
      req.appareil = c.appareils.reconnaitre(recu);
      if (req.appareil === null) throw new Refus(401, 'Jeton absent ou invalide.');
      if (RESERVE.test(req.routeOptions.url ?? '')) throw new Refus(403, 'Ce réglage se change dans l’interface web.');
      return;
    }
    // Navigateur : refuser une action lancée depuis un autre site.
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
      const hote = URL.parse(req.headers.origin)?.host;
      if (!hote || (hote !== req.headers.host && hote !== req.headers['x-forwarded-host'])) throw new Refus(403, 'Demande refusée : elle vient d’un autre site.');
    }
    const chemin = req.url.split('?')[0]!;
    if (!PUBLIC.has(chemin) && !(req.method === 'POST' && chemin === '/api/appareils') && !sessions.valide(jetonSession(req))) throw new Refus(401, 'Connectez-vous.');
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, req, rep) => {
    const code = e.statusCode ?? 500;
    if (code >= 500) req.log.error(e);
    enLangue(req.langue, () => rep.code(code).send({ erreur: code >= 500 && !(e instanceof Refus) ? t('Erreur interne, voir le journal du serveur.') : e instanceof Invalide ? expliquer(e.detail) : enClair(e) }));
  });

  // --- Interface web
  const dossier = c.interface ?? INTERFACE, construite = fs.existsSync(path.join(dossier, 'index.html'));
  if (construite) await app.register(statique, { root: dossier, wildcard: false, setHeaders: (rep, f) => { rep.header('Cache-Control', f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
  app.setNotFoundHandler((req, rep) => {
    // Un client MCP cherche /.well-known pour savoir comment s'identifier : lui répondre par une page le tromperait.
    if (req.method !== 'GET' || /^\/(api|assets\/|mcp|\.well-known\/)/.test(req.url)) return rep.code(404).send({ erreur: t('Adresse inconnue.') });
    return construite ? rep.sendFile('index.html') : rep.code(503).type('text/plain; charset=utf-8').send(t('L’interface web n’est pas construite. Lancez « npm run build », puis relancez le serveur.'));
  });

  // --- Connexion
  const poser = (req: FastifyRequest, rep: FastifyReply, jeton: string, duree: number) => rep.header('Set-Cookie', `${COOKIE}=${jeton}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${duree}${req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
  const Mdp = z.string().max(200);
  app.decorateRequest('parJeton', false);
  app.decorateRequest('appareil', null);
  const session = (connecte: boolean): Session => ({ configure: sessions.configure(), connecte, langue_choisie: !!reglages.lire().CARTAFOL_LANGUAGE });
  app.get('/api/session', async (req) => session(sessions.valide(jetonSession(req))));
  app.post('/api/session', async (req, rep) => {
    const { motdepasse } = valider(z.strictObject({ motdepasse: Mdp }), req.body);
    poser(req, rep, await (!sessions.configure() ? sessions.creer(motdepasse) : sessions.connecter(motdepasse, req.ip)), sessions.duree);
    return session(true);
  });
  app.delete('/api/session', async (req, rep) => { sessions.fermer(jetonSession(req)); poser(req, rep, '', 0); return session(false); });
  app.patch('/api/compte', async (req, rep) => {
    const p = valider(z.strictObject({ ancien: Mdp, nouveau: Mdp }), req.body);
    poser(req, rep, await sessions.changer(p.ancien, p.nouveau, req.ip), sessions.duree);
    return { ok: true };
  });
  /** Mot de passe oublié : possible seulement avec le jeton, donc avec un accès au serveur. */
  app.delete('/api/compte', async (req, rep) => { if (!req.parJeton) throw new Refus(403, 'Réservé au jeton d’accès.'); sessions.oublier(); rep.code(204); });

  const { etatEnvoi, idDomaine, filtreEspaces } = ops;
  const document = (id: number) => { const d = ops.document(id); return { ...d, question: prochaineQuestion(d) }; };
  app.get('/api/sante', async () => ({ ok: true }));
  app.get('/api/etat', async () => ({
    documents: b.un<{ n: number }>('SELECT count(*) n FROM document')!.n,
    a_verifier: b.un<{ n: number }>("SELECT count(*) n FROM document WHERE etat = 'a_verifier'")!.n,
    taches: b.tous<{ erreur: string | null }>('SELECT type, cible, etat, essais, attentes, erreur FROM tache ORDER BY id LIMIT 50').map((x) => ({ ...x, erreur: x.erreur && enClair(x.erreur) })),
    depense_du_mois: depenseDuMois(b), plafond: reglages.lire().MONTHLY_BUDGET, modele: reglages.lire().MODEL, cle_presente: !!reglages.lire().OPENROUTER_API_KEY,
  }));

  app.post('/api/envois', async (req, rep) => {
    const r = await recevoirFormulaire(req, ops, (champs) => {
      const { id, coupes, espace } = valider(z.object({
        espace: z.coerce.number().int().positive().optional(),
        id: z.uuid().default(() => crypto.randomUUID()),
        // « auto », vide pour un seul document, ou les pages qui en commencent un nouveau : « 4,6 »
        coupes: z.string().regex(/^(auto|(\d+(,\d+)*)?)$/, 'écrire « auto », rien, ou des numéros de page comme 4,6').default('auto'),
      }), champs);
      return { id, coupes: coupes === 'auto' ? null : coupes ? coupes.split(',').map(Number) : [], espace };
    });
    if (r.nouveau) rep.code(202);
    return { ...(r.envoi ? etatEnvoi(r.envoi) : { id: null, etat: 'doublon' }), doublons: r.doublons };
  });
  app.get('/api/envois', async () => ops.envoisActifs());
  app.get('/api/envois/:id/pages', async (req) => ops.pagesEnvoi(valider(z.object({ id: z.string() }), req.params).id));
  app.get('/api/envois/:id', async (req) => etatEnvoi(valider(z.object({ id: z.string() }), req.params).id));
  app.post('/api/envois/:id/relancer', async (req) => {
    const { id } = valider(z.object({ id: z.string() }), req.params);
    ops.relancerEnvoi(id);
    return etatEnvoi(id);
  });

  app.delete('/api/envois/:id', async (req, rep) => {
    const { id } = valider(z.object({ id: z.string() }), req.params);
    await ops.supprimerEnvoi(id);
    rep.code(204);
  });

  app.post('/api/envois/:id/recouper', async (req) => {
    const { id } = valider(z.object({ id: z.string() }), req.params);
    ops.recouper(id, valider(z.strictObject({ coupes: z.array(z.int().positive()) }), req.body).coupes);
    return etatEnvoi(id);
  });

  app.get('/api/documents', async (req) => {
    const q = valider(z.object({ domaine: z.string().optional(), espaces: Espaces, etat: z.enum(['en_cours', 'classe', 'a_verifier']).optional(), limite: z.coerce.number().int().min(1).max(200).default(50), depuis: z.coerce.number().int().min(0).default(0) }), req.query);
    return ops.lister({ domaine: idDomaine(q.domaine), espaces: filtreEspaces(q.espaces), etat: q.etat ?? null, limite: q.limite, depuis: q.depuis });
  });
  app.get('/api/documents/:id', async (req) => document(valider(Numero, req.params).id));

  app.patch('/api/documents/:id', async (req) => {
    const { id } = valider(Numero, req.params);
    const p = valider(z.strictObject({
      titre: z.string().trim().min(1).optional(), description: z.string().optional(), type: z.string().optional(), domaine: z.string().optional(), espace: z.int().optional(), emetteur: z.string().optional(),
      date: z.string().refine(dateValide, { error: 'écrire AAAA-MM-JJ' }).nullable().optional(),
      champs: z.array(z.strictObject({ id: z.int(), valeur: z.string() })).optional(),
      verifie: z.literal(true).optional(),
    }), req.body);
    const corrections = ops.corriger(id, p);
    return { ...document(id), corrections };
  });
  app.delete('/api/documents/:id', async (req, rep) => {
    const { id } = valider(Numero, req.params);
    await ops.supprimer(id);
    rep.code(204);
  });

  app.get('/api/documents/:id/proches', async (req) => proches(b, valider(Numero, req.params).id).map((id) => presenter(b.un<Ligne>(`${DOCUMENT} WHERE d.id = ?`, id)!)));
  app.post('/api/documents/:id/reclasser', async (req) => { const { id } = valider(Numero, req.params); ops.reclasser(id); return document(id); });
  app.post('/api/corrections/:id/annuler', async (req) => document(ops.annuler(valider(Numero, req.params).id)));
  app.get('/api/documents/:id/pdf', async (req, rep) => {
    const { nom, contenu } = await ops.pdf(valider(Numero, req.params).id);
    return rep.type('application/pdf').header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(nom)}`).send(contenu);
  });
  app.get('/api/pages/:id/image', async (req, rep) => {
    const p = b.un<{ image: string }>('SELECT image FROM page WHERE id = ?', valider(Numero, req.params).id);
    if (!p) throw new Refus(404, 'Page inconnue.');
    const { largeur } = valider(z.object({ largeur: z.enum(['160', '480']).optional() }), req.query);
    // L'image d'une page change si son recadrage est annulé : le navigateur garde sa copie, mais demande si elle est encore bonne.
    const etag = `"${path.basename(p.image, '.jpg')}-${largeur ?? 'entiere'}"`;
    rep.header('Cache-Control', 'private, no-cache').header('ETag', etag);
    if (req.headers['if-none-match'] === etag) return rep.code(304).send();
    rep.type('image/jpeg');
    if (largeur) return rep.send(await sharp(stockage.absolu(p.image)).resize({ width: Number(largeur), withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer());
    return rep.send(fs.createReadStream(stockage.absolu(p.image)));
  });
  app.delete('/api/pages/:id/recadrage', async (req) => document(await ops.annulerRecadrage(valider(Numero, req.params).id)));
  app.get('/api/fichiers/:id', async (req, rep) => {
    const f = b.un<{ chemin: string; nom: string }>('SELECT chemin, nom FROM fichier WHERE id = ?', valider(Numero, req.params).id);
    if (!f) throw new Refus(404, 'Fichier inconnu.');
    return rep.type('application/octet-stream').header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.nom)}`).send(fs.createReadStream(stockage.absolu(f.chemin)));
  });

  app.get('/api/recherche', async (req) => {
    const q = valider(z.object({ q: z.string().trim().min(1).max(500), domaine: z.string().optional(), espaces: Espaces, limite: z.coerce.number().int().min(1).max(50).default(10) }), req.query);
    const { sens, resultats } = await chercher(b, moteur, q.q, { domaine: idDomaine(q.domaine), espaces: filtreEspaces(q.espaces), limite: q.limite });
    return { sens, resultats: resultats.map((r) => ({ page: r.page, extrait: extrait(r.extrait, q.q), document: presenter(b.un<Ligne>(`${DOCUMENT} WHERE d.id = ?`, r.document)!) })) };
  });

  routesAdmin(app, c);
  routesAppareils(app, c);
  routesAgents(app, c);
  return app;
};
