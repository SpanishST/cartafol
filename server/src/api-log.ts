import type { Job, LogPage } from '@cartafol/core/shared/contract.ts';
import { CODES, serializeMessage } from '@cartafol/core/shared/i18n.ts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Services } from './api-admin.ts';
import { validate } from './api.ts';
import { inLanguage, toText } from './i18n.ts';
import { STEPS } from './tasks.ts';

const AREAS = ['documents', 'ai', 'search', 'telegram', 'access', 'settings', 'system'] as const;

export const logRoutes = (app: FastifyInstance, { b, log }: Services) => {
  /** What is being done, then what waits, the closest first. */
  const jobs = (): Job[] => b.all<{ type: keyof typeof STEPS; target: string; status: 'todo' | 'running'; next_at: number; error: string | null }>("SELECT type, target, status, next_at, error FROM task ORDER BY status = 'todo', next_at, id LIMIT 10").map((x) => ({
    step: toText(serializeMessage(STEPS[x.type])), running: x.status === 'running', subject: log.subject(x.type === 'extraction' ? { upload_id: x.target, document_id: null } : { upload_id: null, document_id: Number(x.target) }),
    reason: x.status === 'todo' && x.error ? toText(x.error) : null, next_at: x.status === 'todo' && x.next_at > Date.now() ? new Date(x.next_at).toISOString() : null,
  }));
  app.get('/api/events', async (req): Promise<LogPage> => {
    const q = validate(z.object({ show: z.enum(['all', 'problems']).default('all'), area: z.enum(AREAS).optional(), document: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(2000).default(100) }), req.query);
    return { ...log.list({ problems: q.show === 'problems', area: q.area ?? null, document: q.document ?? null, limit: q.limit }), jobs: jobs(), jobs_total: b.one<{ n: number }>('SELECT count(*) n FROM task')!.n };
  });
  /** Someone has the log in front of them. */
  app.post('/api/events/seen', async (_req, rep) => { log.seen(); rep.code(204); });
  /** A plain link downloads it: it cannot carry the language chosen on the page any other way. */
  app.get('/api/events/export', async (req, rep) => {
    const { language } = validate(z.object({ language: z.enum(CODES).default(req.language) }), req.query);
    return rep.type('text/plain; charset=utf-8').header('Content-Disposition', `attachment; filename="cartafol-log-${new Date().toISOString().slice(0, 10)}.txt"`).send(inLanguage(language, log.export));
  });
};
