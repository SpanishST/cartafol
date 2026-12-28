import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { IdParams, validate } from './api.ts';
import type { Devices } from './devices.ts';
import type { Config } from './config.ts';
import { t } from './i18n.ts';
import { draw } from './link.ts';
import type { Log } from './log.ts';
import { Refusal, type Operations } from './operations.ts';
import type { Sessions } from './sessions.ts';
import type { FileStore } from './storage.ts';

const MAX_BYTES = 50 * 1024 * 1024, MAX_PAGES = 200, KEEP_MS = 14 * 86_400_000;
/** Pages received one by one, until the upload is finished. */
const INBOX = 'inbox';
const Splits = z.array(z.int().min(2).max(MAX_PAGES)).nullable();

/** Erases abandoned uploads: lost phone, uninstalled app. */
export const tidyInbox = async (store: FileStore) => {
  const root = store.absolute(INBOX);
  for (const id of await fs.readdir(root).catch(() => [])) {
    const d = path.join(root, id), s = await fs.stat(d).catch(() => null);
    // Only the phones' folders: the files are Telegram photos, which wait for "Done" without any limit.
    if (s?.isDirectory() && Date.now() - s.mtimeMs > KEEP_MS) await fs.rm(d, { recursive: true, force: true });
  }
};

/** Addresses of this server on the local network, for when it is opened as "localhost". */
const localAddresses = (port: number) => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => `http://${i!.address}:${port}`);

export const deviceRoutes = (app: FastifyInstance, { devices, sessions, ops, store, port, log }: { log: Log; devices: Devices; sessions: Sessions; ops: Operations; store: FileStore; port: Config['PORT'] }) => {
  // --- Linking
  app.get('/api/devices', async () => ({ devices: devices.list(), addresses: localAddresses(port) }));
  /** `address`: the one the phone will have to call. The server cannot guess it behind a proxy. */
  app.post('/api/devices/link', async (req) => {
    const { address } = validate(z.strictObject({ address: z.url({ protocol: /^https?$/, error: 'invalid address' }) }), req.body);
    const { code, expires_at } = devices.createCode();
    const link = `cartafol://link?${new URLSearchParams({ server: new URL(address).origin, code })}`;
    return { link, expires_at, qr: await draw(link) };
  });
  /** The only route open without being signed in: it takes a code shown by the server, or the password. */
  app.post('/api/devices', async (req, rep) => {
    const name = z.string().trim().min(1).max(60).default(() => t('Phone'));
    const p = validate(z.union([z.strictObject({ code: z.string().max(100), name }), z.strictObject({ password: z.string().max(200), name })]), req.body);
    if ('password' in p) await sessions.check(p.password, req.ip);
    rep.code(201);
    const paired = 'code' in p ? devices.pairByCode(p.code, p.name) : devices.pair(p.name);
    log.info('access', 'Phone linked: {name}', { params: { name: p.name } });
    return paired;
  });
  const remove = (id: number) => { const name = devices.list().find((d) => d.id === id)?.name ?? ''; devices.remove(id); log.info('access', 'Phone removed: {name}', { params: { name } }); };
  app.delete('/api/devices/:id', async (req, rep) => { remove(validate(IdParams, req.params).id); rep.code(204); });
  /** The phone removes itself. */
  app.delete('/api/devices/me', async (req, rep) => { if (req.device === null) throw new Refusal(400, 'Only available to linked phones.'); remove(req.device); rep.code(204); });

  // --- Page by page upload: after an outage, only the missing pages are sent again.
  const Page = z.object({ id: z.uuid(), n: z.coerce.number().int().min(1).max(MAX_PAGES) });
  const dir = (id: string) => `${INBOX}/${id.toLowerCase()}`;
  const known = (id: string) => { try { return ops.uploadStatus(id); } catch (e) { if (e instanceof Refusal) return null; throw e; } };
  void app.register(async (scope) => {
    scope.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_BYTES }, (_req, body, done) => done(null, body));
    scope.put('/api/uploads/:id/pages/:n', { bodyLimit: MAX_BYTES }, async (req, rep) => {
      const { id, n } = validate(Page, req.params);
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Refusal(400, 'Empty page.');
      if (!known(id)) await store.write(`${dir(id)}/${n}`, req.body);
      rep.code(204);
    });
  });
  // One request at a time per upload: the phone repeats its own when the answer was lost.
  const running = new Map<string, Promise<unknown>>();
  const inTurn = async <T>(id: string, f: () => Promise<T>): Promise<T> => {
    const p = (running.get(id) ?? Promise.resolve()).then(f, f);
    running.set(id, p);
    try { return await p; } finally { if (running.get(id) === p) running.delete(id); }
  };
  app.post('/api/uploads/:id/finish', async (req, rep) => inTurn((req.params as { id: string }).id, async () => {
    const { id } = validate(z.object({ id: z.uuid() }), req.params);
    const p = validate(z.strictObject({ names: z.array(z.string().trim().min(1).max(200)).min(1).max(MAX_PAGES), splits: Splits.default(null), space: z.int().positive().optional() }), req.body);
    const already = known(id);
    if (already) return { ...already, duplicates: [] };
    const present = new Set((await fs.readdir(store.absolute(dir(id))).catch(() => [])).filter((f) => /^\d+$/.test(f)).map(Number));
    const missing = p.names.map((_, i) => i + 1).filter((n) => !present.has(n));
    if (missing.length) return rep.code(409).send({ error: t('Some pages are still missing.'), missing });
    const intake = ops.receive();
    let r: ReturnType<typeof intake.finish>;
    try {
      for (const [i, name] of p.names.entries()) await intake.add(name, await store.read(`${dir(id)}/${i + 1}`));
      r = intake.finish(id, p.splits, p.space);
    } finally { await intake.cleanUp(); }
    await fs.rm(store.absolute(dir(id)), { recursive: true, force: true });
    if (r.created) rep.code(202);
    return { ...(r.upload ? ops.uploadStatus(r.upload) : { id: null, status: 'duplicate' as const }), duplicates: r.duplicates };
  }));
};
