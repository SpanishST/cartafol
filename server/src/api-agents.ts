import { createMcpHandler } from '@modelcontextprotocol/server';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Services } from './api-admin.ts';
import type { Agent, Agents } from './agents.ts';
import { Numero, recevoirFormulaire, valider } from './api.ts';
import { creerServeurMcp, decrireEnvoi } from './mcp.ts';
import { Refus } from './operations.ts';
import type { Stockage } from './storage.ts';

declare module 'fastify' { interface FastifyRequest { agent: Agent | null } }

/** L'adresse par laquelle on nous joint, même derrière un proxy. */
const adresseDe = (req: FastifyRequest) => {
  const premier = (v: string | string[] | undefined) => String(v ?? '').split(',')[0]!.trim();
  return `${premier(req.headers['x-forwarded-proto']) === 'https' ? 'https' : req.protocol}://${premier(req.headers['x-forwarded-host']) || req.headers.host}`;
};

export const routesAgents = (app: FastifyInstance, c: Services & { stockage: Stockage; agents: Agents }) => {
  const { agents, ops } = c;
  // --- Gérer les accès, depuis l'interface web
  const liste = () => agents.lister().map((a) => ({ ...a, modifier: !!a.modifier }));
  app.get('/api/agents', async () => liste());
  /** Le jeton n'est montré qu'ici : la base n'en garde que l'empreinte. */
  app.post('/api/agents', async (req, rep) => {
    const p = valider(z.strictObject({ nom: z.string().trim().min(1).max(60), modifier: z.boolean() }), req.body);
    rep.code(201);
    return agents.creer(p.nom, p.modifier);
  });
  app.delete('/api/agents/:id', async (req, rep) => { agents.retirer(valider(Numero, req.params).id); rep.code(204); });

  // --- MCP
  const arret = new AbortController();
  const mcp = createMcpHandler((ctx) => { const { agent, adresse } = ctx.authInfo!.extra as { agent: Agent; adresse: string }; return creerServeurMcp({ ...c, arret: arret.signal, signaler: (e) => app.log.error(e) }, agent, adresse); }, { onerror: (e) => app.log.warn(e) });
  app.addHook('preClose', async () => { arret.abort(); await mcp.close(); });
  app.decorateRequest('agent', null);
  app.route({
    method: ['GET', 'POST', 'DELETE'], url: '/mcp', bodyLimit: 15 * 1024 * 1024,
    // Avant de lire le corps : un inconnu n'envoie pas 15 Mo.
    onRequest: async (req, rep) => {
      rep.header('Cache-Control', 'no-store');
      req.agent = agents.reconnaitre(/^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim() ?? '');
      if (!req.agent) { rep.header('WWW-Authenticate', 'Bearer'); throw new Refus(401, 'Jeton absent ou invalide.'); }
    },
    handler: async (req, rep) => {
      const adresse = adresseDe(req), agent = req.agent!;
      const headers = Object.entries(req.headers).flatMap(([k, v]): [string, string][] => (typeof v === 'string' && k !== 'content-length' ? [[k, v]] : []));
      return rep.send(await mcp.fetch(new Request(`${adresse}/mcp`, { method: req.method, headers }), { ...(req.body === undefined ? {} : { parsedBody: req.body }), authInfo: { token: '', clientId: String(agent.id), scopes: [], extra: { agent, adresse } } }));
    },
  });

  // --- Fichiers, par des liens temporaires : le code du lien suffit.
  const code = (req: FastifyRequest) => valider(z.object({ code: z.string().max(100) }), req.params).code;
  app.get('/mcp/files/:code', async (req, rep) => {
    const { nom, contenu } = await ops.pdf(agents.lien(code(req), 'pdf').document);
    return rep.type('application/pdf').header('Cache-Control', 'no-store').header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(nom)}`).send(contenu);
  });
  app.post('/mcp/files/:code', async (req, rep) => {
    const l = agents.lien(code(req), 'envoi');
    const r = await recevoirFormulaire(req, ops, () => ({ id: l.envoi, coupes: l.seul ? [] : null, espace: l.espace }));
    if (r.nouveau) rep.code(202);
    return decrireEnvoi(ops, r.envoi, r.doublons);
  });
};
