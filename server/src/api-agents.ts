import { createMcpHandler } from '@modelcontextprotocol/server';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Services } from './api-admin.ts';
import type { Agent, Agents } from './agents.ts';
import { IdParams, receiveForm, validate } from './api.ts';
import { createMcpServer, describeUpload } from './mcp.ts';
import { reasonOf } from './log.ts';
import { Refusal } from './operations.ts';
import type { FileStore } from './storage.ts';

declare module 'fastify' { interface FastifyRequest { agent: Agent | null } }

/** The address we are reached at, even behind a proxy. */
const addressOf = (req: FastifyRequest) => {
  const first = (v: string | string[] | undefined) => String(v ?? '').split(',')[0]!.trim();
  return `${first(req.headers['x-forwarded-proto']) === 'https' ? 'https' : req.protocol}://${first(req.headers['x-forwarded-host']) || req.headers.host}`;
};

export const agentRoutes = (app: FastifyInstance, c: Services & { store: FileStore; agents: Agents }) => {
  const { agents, ops, log } = c;
  // --- Manage access, from the web interface
  const list = () => agents.list().map((a) => ({ ...a, can_edit: !!a.can_edit }));
  app.get('/api/agents', async () => list());
  /** The token is only shown here: the database only keeps its hash. */
  app.post('/api/agents', async (req, rep) => {
    const p = validate(z.strictObject({ name: z.string().trim().min(1).max(60), can_edit: z.boolean() }), req.body);
    rep.code(201);
    const created = agents.create(p.name, p.can_edit);
    log.info('access', p.can_edit ? 'AI agent allowed to read and change: {name}' : 'AI agent allowed to read: {name}', { params: { name: p.name } });
    return created;
  });
  app.delete('/api/agents/:id', async (req, rep) => { const { id } = validate(IdParams, req.params), name = agents.list().find((a) => a.id === id)?.name ?? ''; agents.remove(id); log.info('access', 'AI agent removed: {name}', { params: { name } }); rep.code(204); });

  // --- MCP
  const stop = new AbortController();
  const mcp = createMcpHandler((ctx) => { const { agent, address } = ctx.authInfo!.extra as { agent: Agent; address: string }; return createMcpServer({ ...c, stop: stop.signal }, agent, address); }, { onerror: (e) => log.warning('access', 'Request of an AI agent refused: {reason}', { params: reasonOf(e) }) });
  app.addHook('preClose', async () => { stop.abort(); await mcp.close(); });
  app.decorateRequest('agent', null);
  app.route({
    method: ['GET', 'POST', 'DELETE'], url: '/mcp', bodyLimit: 15 * 1024 * 1024,
    // Before reading the body: a stranger does not get to send 15 MB.
    onRequest: async (req, rep) => {
      rep.header('Cache-Control', 'no-store');
      req.agent = agents.recognize(/^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim() ?? '');
      if (!req.agent) { rep.header('WWW-Authenticate', 'Bearer'); throw new Refusal(401, 'Missing or invalid token.'); }
    },
    handler: async (req, rep) => {
      // Fastify also sends HEAD here. Some agents, such as Hermes, try the address that way before they connect.
      if (req.raw.method === 'HEAD') return rep.code(405).header('Allow', 'POST').type('application/json').send();
      const address = addressOf(req), agent = req.agent!;
      const headers = Object.entries(req.headers).flatMap(([k, v]): [string, string][] => (typeof v === 'string' && k !== 'content-length' ? [[k, v]] : []));
      return rep.send(await mcp.fetch(new Request(`${address}/mcp`, { method: req.method, headers }), { ...(req.body === undefined ? {} : { parsedBody: req.body }), authInfo: { token: '', clientId: String(agent.id), scopes: [], extra: { agent, address } } }));
    },
  });

  // --- Files, through temporary links: the code in the link is enough.
  const code = (req: FastifyRequest) => validate(z.object({ code: z.string().max(100) }), req.params).code;
  app.get('/mcp/files/:code', async (req, rep) => {
    const { name, content } = await ops.pdf(agents.link(code(req), 'pdf').document);
    return rep.type('application/pdf').header('Cache-Control', 'no-store').header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`).send(content);
  });
  app.post('/mcp/files/:code', async (req, rep) => {
    const l = agents.link(code(req), 'upload');
    req.agent = agents.list().find((a) => a.id === l.agent) ?? null;
    const r = await receiveForm(req, ops, () => ({ id: l.upload, splits: l.single ? [] : null, space: l.space }));
    if (r.created) rep.code(202);
    return describeUpload(ops, r.upload, r.duplicates);
  });
};
