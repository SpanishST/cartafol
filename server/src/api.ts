import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multipart from '@fastify/multipart';
import staticFiles from '@fastify/static';
import { isValidDate } from '@cartafol/core/harness.ts';
import type { Session } from '@cartafol/core/shared/contract.ts';
import { msg } from '@cartafol/core/messages.ts';
import { pickLanguage } from '@cartafol/core/shared/i18n.ts';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { monthlySpending, adminRoutes, type Services } from './api-admin.ts';
import { agentRoutes } from './api-agents.ts';
import { deviceRoutes } from './api-devices.ts';
import { logRoutes } from './api-log.ts';
import type { Agents } from './agents.ts';
import type { Devices } from './devices.ts';
import { root } from './config.ts';
import { toText, inLanguage, explain, t, type Language } from './i18n.ts';
import { concerning, reasonOf, stackOf } from './log.ts';
import { DOCUMENT, present, Refusal, type Row, type Operations } from './operations.ts';
import { nextQuestion } from './questions.ts';
import { search, excerpt, similar } from './search.ts';
import type { Sessions } from './sessions.ts';
import { FilesUnavailable, type FileStore } from './storage.ts';
import { VERSION } from './version.ts';

/** Refused data. The explanation is written at the end, in the language of the request. */
class InvalidData extends Error { statusCode = 400; detail: z.ZodError; constructor(detail: z.ZodError) { super('Refused data.'); this.detail = detail; } }
export const validate = <T>(schema: z.ZodType<T>, v: unknown): T => { const r = schema.safeParse(v ?? {}, { reportInput: true }); if (!r.success) throw new InvalidData(r.error); return r.data; };
export const IdParams = z.object({ id: z.coerce.number().int().positive() });
/** "1,3": only these spaces. Absent or empty: all of them. */
export const Spaces = z.string().regex(/^(\d+(,\d+)*)?$/, 'write space numbers such as 1,3').transform((v) => (v ? v.split(',').map(Number) : [])).optional();
/** Category names, one parameter each: "category=Housing&category=Health". Absent: all of them. */
const Categories = z.union([z.string(), z.array(z.string())]).transform((v) => [v].flat()).optional();
/** Receives the files of a form and creates the upload. `read` takes its settings from the other fields. */
export const receiveForm = async (req: FastifyRequest, ops: Operations, read: (fields: Record<string, unknown>) => { id: string; splits: number[] | null; space?: number | null | undefined }) => {
  const fields: Record<string, unknown> = {}, intake = ops.receive();
  try {
    for await (const part of req.parts()) {
      if (part.type === 'field') { fields[part.fieldname] = part.value; continue; }
      await intake.add(part.filename || t('unnamed'), await part.toBuffer());
    }
    const { id, splits, space } = read(fields);
    return intake.finish(id, splits, space);
  } finally { await intake.cleanUp(); }
};
const COOKIE = 'cartafol';
const INTERFACE = path.join(root, 'web/dist');

declare module 'fastify' { interface FastifyRequest { byToken: boolean; device: number | null; language: Language } }

export const createApi = async (c: Services & { store: FileStore; sessions: Sessions; devices: Devices; agents: Agents; port: number; token: string; interface?: string }): Promise<FastifyInstance> => {
  const { b, store, engine, ops, sessions, settings, log } = c;
  const app = Fastify({ logger: false });
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 200, fields: 10 } });

  // Reading the body of a request loses the context: the language is set at the start, then again before the route.
  app.decorateRequest('language', 'en');
  app.addHook('onRequest', (req, _rep, next) => { req.language = pickLanguage(req.headers['accept-language']) ?? settings.read().CARTAFOL_LANGUAGE ?? 'en'; inLanguage(req.language, next); });
  app.addHook('preValidation', (req, _rep, next) => inLanguage(req.language, () => concerning({ by: () => who(req) }, next)));

  /** Who asks, for the log. */
  const who = (req: FastifyRequest) => (req.agent ? req.agent.name : req.device !== null ? c.devices.list().find((d) => d.id === req.device)?.name ?? null : req.byToken ? msg('Access token') : msg('Web interface'));
  const hash = (t: string) => createHash('sha256').update(t).digest();
  const expected = hash(c.token);
  const sessionToken = (req: FastifyRequest) => new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];
  const PUBLIC = new Set(['/api/health', '/api/session']);
  /** A lost phone must not give access to the keys, the bot, the agents or the other devices. */
  const RESTRICTED = /^\/api\/(settings|telegram|account|session|agents|events|devices(?!\/me$))(\/|$)/;
  app.addHook('onRequest', async (req, rep) => {
    rep.headers({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
    if (!/^\/api(\/|\?|$)/.test(req.url)) return;
    rep.header('Cache-Control', 'no-store');
    // Fixed token: for programs. It does not depend on any cookie, so there is no origin check.
    const received = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (received !== undefined) {
      if (timingSafeEqual(hash(received), expected)) { req.byToken = true; return; }
      req.device = c.devices.recognize(received);
      if (req.device === null) throw new Refusal(401, 'Missing or invalid token.');
      if (RESTRICTED.test(req.routeOptions.url ?? '')) throw new Refusal(403, 'This setting is changed in the web interface.');
      return;
    }
    // Browser: refuse an action started from another site.
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
      const host = URL.parse(req.headers.origin)?.host;
      if (!host || (host !== req.headers.host && host !== req.headers['x-forwarded-host'])) throw new Refusal(403, 'Request refused: it comes from another site.');
    }
    const pathname = req.url.split('?')[0]!;
    if (!PUBLIC.has(pathname) && !(req.method === 'POST' && pathname === '/api/devices') && !sessions.valid(sessionToken(req))) throw new Refusal(401, 'Please sign in.');
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, req, rep) => {
    const away = e instanceof FilesUnavailable, code = away ? 503 : e.statusCode ?? 500;
    if (code >= 500 && !(e instanceof Refusal)) log.error('system', 'Internal error: {reason}', { params: reasonOf(e), details: { request: `${req.method} ${req.routeOptions.url ?? ''}`, stack: stackOf(e) } });
    else if (code === 413) log.warning('documents', 'File refused. {reason}', { params: { reason: msg('File too large.') } });
    // "Please sign in.": a session that expired, nothing to report.
    else if (e instanceof Refusal && [401, 403, 429].includes(code) && e.content.m !== 'Please sign in.') log.warning('access', 'Access refused to {address}. {reason}', { params: { address: req.ip, ...reasonOf(e) }, details: { request: `${req.method} ${req.routeOptions.url ?? ''}` } });
    inLanguage(req.language, () => rep.code(code).send({ error: code >= 500 && !away && !(e instanceof Refusal) ? t('Internal error, see the Log page.') : e instanceof InvalidData ? explain(e.detail) : toText(e) }));
  });

  // --- Web interface
  const dir = c.interface ?? INTERFACE, built = fs.existsSync(path.join(dir, 'index.html'));
  if (built) await app.register(staticFiles, { root: dir, wildcard: false, setHeaders: (rep, f) => { rep.header('Cache-Control', f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
  app.setNotFoundHandler((req, rep) => {
    // An MCP client looks up /.well-known to learn how to sign in: answering with a page would mislead it.
    if (req.method !== 'GET' || /^\/(api|assets\/|mcp|\.well-known\/)/.test(req.url)) return rep.code(404).send({ error: t('Unknown address.') });
    return built ? rep.sendFile('index.html') : rep.code(503).type('text/plain; charset=utf-8').send(t('The web interface has not been built. Run “npm run build”, then restart the server.'));
  });

  // --- Sign-in
  const setSession = (req: FastifyRequest, rep: FastifyReply, token: string, duration: number) => rep.header('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${duration}${req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
  const Password = z.string().max(200);
  app.decorateRequest('byToken', false);
  app.decorateRequest('device', null);
  const session = (signed_in: boolean): Session => ({ configured: sessions.configured(), signed_in, language_chosen: !!settings.read().CARTAFOL_LANGUAGE });
  app.get('/api/session', async (req) => session(sessions.valid(sessionToken(req))));
  app.post('/api/session', async (req, rep) => {
    const { password } = validate(z.strictObject({ password: Password }), req.body);
    setSession(req, rep, await (!sessions.configured() ? sessions.create(password) : sessions.signIn(password, req.ip)), sessions.duration);
    log.info('access', 'Signed in from {address}', { params: { address: req.ip } });
    return session(true);
  });
  app.delete('/api/session', async (req, rep) => { sessions.close(sessionToken(req)); setSession(req, rep, '', 0); return session(false); });
  app.patch('/api/account', async (req, rep) => {
    const p = validate(z.strictObject({ current: Password, next: Password }), req.body);
    setSession(req, rep, await sessions.change(p.current, p.next, req.ip), sessions.duration);
    log.info('access', 'Password changed, the other sessions are closed');
    return { ok: true };
  });
  /** Forgotten password: only possible with the token, so with access to the server. */
  app.delete('/api/account', async (req, rep) => { if (!req.byToken) throw new Refusal(403, 'Only available with the access token.'); sessions.forget(); log.warning('access', 'Password cleared from the server'); rep.code(204); });

  const { uploadStatus, categoryFilter, spaceFilter } = ops;
  const document = (id: number) => { const d = ops.document(id); return { ...d, question: nextQuestion(d) }; };
  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/status', async () => ({
    version: VERSION,
    documents: b.one<{ n: number }>('SELECT count(*) n FROM document')!.n,
    to_review: b.one<{ n: number }>("SELECT count(*) n FROM document WHERE status = 'to_review'")!.n,
    tasks: b.all<{ error: string | null }>('SELECT type, target, status, attempts, waits, error FROM task ORDER BY id LIMIT 50').map((x) => ({ ...x, error: x.error && toText(x.error) })),
    monthly_spending: monthlySpending(b), limit: settings.read().MONTHLY_BUDGET, model: settings.read().MODEL, key_present: !!settings.read().OPENROUTER_API_KEY, unseen_errors: log.unseen(),
  }));

  app.post('/api/uploads', async (req, rep) => {
    const r = await receiveForm(req, ops, (fields) => {
      const { id, splits, space } = validate(z.object({
        space: z.coerce.number().int().positive().optional(),
        id: z.uuid().default(() => crypto.randomUUID()),
        // "auto", empty for a single document, or the pages that start a new one: "4,6"
        splits: z.string().regex(/^(auto|(\d+(,\d+)*)?)$/, 'write “auto”, nothing, or page numbers such as 4,6').default('auto'),
      }), fields);
      return { id, splits: splits === 'auto' ? null : splits ? splits.split(',').map(Number) : [], space };
    });
    if (r.created) rep.code(202);
    return { ...(r.upload ? uploadStatus(r.upload) : { id: null, status: 'duplicate' }), duplicates: r.duplicates };
  });
  app.get('/api/uploads', async () => ops.activeUploads());
  app.get('/api/uploads/:id/pages', async (req) => ops.uploadPages(validate(z.object({ id: z.string() }), req.params).id));
  app.get('/api/uploads/:id', async (req) => uploadStatus(validate(z.object({ id: z.string() }), req.params).id));
  app.post('/api/uploads/:id/retry', async (req) => {
    const { id } = validate(z.object({ id: z.string() }), req.params);
    ops.retryUpload(id);
    return uploadStatus(id);
  });

  app.delete('/api/uploads/:id', async (req, rep) => {
    const { id } = validate(z.object({ id: z.string() }), req.params);
    await ops.deleteUpload(id);
    rep.code(204);
  });

  app.post('/api/uploads/:id/split', async (req) => {
    const { id } = validate(z.object({ id: z.string() }), req.params);
    ops.resplit(id, validate(z.strictObject({ splits: z.array(z.int().positive()) }), req.body).splits);
    return uploadStatus(id);
  });

  app.get('/api/documents', async (req) => {
    const q = validate(z.object({ category: Categories, spaces: Spaces, status: z.enum(['reading', 'filed', 'to_review']).optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    return ops.list({ categories: categoryFilter(q.category), spaces: spaceFilter(q.spaces), status: q.status ?? null, limit: q.limit, offset: q.offset });
  });
  app.get('/api/documents/:id', async (req) => document(validate(IdParams, req.params).id));

  app.patch('/api/documents/:id', async (req) => {
    const { id } = validate(IdParams, req.params);
    const p = validate(z.strictObject({
      title: z.string().trim().min(1).optional(), description: z.string().optional(), type: z.string().optional(), category: z.string().optional(), space: z.int().optional(), sender: z.string().optional(),
      date: z.string().refine(isValidDate, { error: 'write YYYY-MM-DD' }).nullable().optional(),
      fields: z.array(z.strictObject({ id: z.int(), value: z.string() })).optional(),
      verified: z.literal(true).optional(),
    }), req.body);
    const corrections = ops.correct(id, p);
    return { ...document(id), corrections };
  });
  app.delete('/api/documents/:id', async (req, rep) => {
    const { id } = validate(IdParams, req.params);
    await ops.remove(id);
    rep.code(204);
  });

  app.get('/api/documents/:id/similar', async (req) => similar(b, validate(IdParams, req.params).id).map((id) => present(b.one<Row>(`${DOCUMENT} WHERE d.id = ?`, id)!)));
  app.post('/api/documents/:id/reclassify', async (req) => { const { id } = validate(IdParams, req.params); ops.reclassify(id); return document(id); });
  app.post('/api/corrections/:id/undo', async (req) => document(ops.undo(validate(IdParams, req.params).id)));
  app.get('/api/documents/:id/pdf', async (req, rep) => {
    const { name, content } = await ops.pdf(validate(IdParams, req.params).id);
    return rep.type('application/pdf').header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`).send(content);
  });
  app.get('/api/pages/:id/image', async (req, rep) => {
    const p = b.one<{ image: string }>('SELECT image FROM page WHERE id = ?', validate(IdParams, req.params).id);
    if (!p) throw new Refusal(404, 'Unknown page.');
    const { width } = validate(z.object({ width: z.enum(['160', '480']).optional() }), req.query);
    // The image of a page changes if its crop is undone: the browser keeps its copy, but asks whether it is still valid.
    const etag = `"${path.basename(p.image, '.jpg')}-${width ?? 'whole'}"`;
    rep.header('Cache-Control', 'private, no-cache').header('ETag', etag);
    if (req.headers['if-none-match'] === etag) return rep.code(304).send();
    rep.type('image/jpeg');
    if (width) return rep.send(await store.thumbnail(p.image, width === '160' ? 160 : 480));
    return rep.send(fs.createReadStream(store.absolute(p.image)));
  });
  app.delete('/api/pages/:id/crop', async (req) => document(await ops.undoCrop(validate(IdParams, req.params).id)));
  app.get('/api/files/:id', async (req, rep) => {
    const f = b.one<{ path: string; name: string }>('SELECT path, name FROM file WHERE id = ?', validate(IdParams, req.params).id);
    if (!f) throw new Refusal(404, 'Unknown file.');
    return rep.type('application/octet-stream').header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`).send(fs.createReadStream(store.absolute(f.path)));
  });

  app.get('/api/search', async (req) => {
    const q = validate(z.object({ q: z.string().trim().min(1).max(500), category: Categories, spaces: Spaces, limit: z.coerce.number().int().min(1).max(50).default(10) }), req.query);
    const { by_meaning, results } = await search(b, engine, log, q.q, { categories: categoryFilter(q.category), spaces: spaceFilter(q.spaces), limit: q.limit });
    return { by_meaning, results: results.map((r) => ({ page: r.page, excerpt: excerpt(r.excerpt, q.q), document: present(b.one<Row>(`${DOCUMENT} WHERE d.id = ?`, r.document)!) })) };
  });

  logRoutes(app, c);
  adminRoutes(app, c);
  deviceRoutes(app, c);
  agentRoutes(app, c);
  return app;
};
