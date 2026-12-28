import { createHash, randomBytes } from 'node:crypto';
import type { Database } from './database.ts';
import { now } from './documents.ts';
import { Refusal } from './operations.ts';

const LINK_MS = 15 * 60_000;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
/** `can_edit`: 0 for an agent that can only read. `last_seen_at` is empty until it has connected. */
export type Agent = { id: number; name: string; can_edit: number; created_at: string; last_seen_at: string | null };
/** What a link allows, and nothing else: reading a PDF, or dropping the files of an upload. */
export type FileLink = { agent: number } & ({ kind: 'pdf'; document: number } | { kind: 'upload'; upload: string; space: number | null; single: boolean });

/** AI agents connected over MCP: each has its own token, kept as a hash and revocable on its own. It only opens /mcp, not the API. */
export const createAgents = (b: Database) => {
  const AGENT = 'SELECT id, name, can_edit, created_at, last_seen_at FROM agent';
  // In memory: links disappear on restart.
  const links = new Map<string, FileLink & { end: number }>();
  return {
    list: () => b.all<Agent>(`${AGENT} ORDER BY id`),
    create(name: string, can_edit: boolean) {
      const token = `cartafol_${randomBytes(32).toString('base64url')}`;
      return { id: Number(b.run('INSERT INTO agent (name, hash, can_edit, created_at) VALUES (?, ?, ?, ?)', name, hash(token), Number(can_edit), now()).lastInsertRowid), token };
    },
    recognize(token: string): Agent | null {
      const a = b.one<Agent>(`${AGENT} WHERE hash = ?`, hash(token));
      if (a && (!a.last_seen_at || Date.now() - Date.parse(a.last_seen_at) > 60_000)) b.run('UPDATE agent SET last_seen_at = ? WHERE id = ?', now(), a.id);
      return a ?? null;
    },
    remove(id: number) { if (!b.run('DELETE FROM agent WHERE id = ?', id).changes) throw new Refusal(404, 'Unknown agent.'); },
    createLink(l: FileLink) {
      const t = Date.now(), code = randomBytes(24).toString('base64url');
      for (const [c, { end }] of links) if (end < t) links.delete(c);
      links.set(hash(code), { ...l, end: t + LINK_MS });
      return { code, expires_at: new Date(t + LINK_MS).toISOString() };
    },
    /** A link does not outlive the agent that asked for it. */
    link<S extends FileLink['kind']>(code: string, kind: S): Extract<FileLink, { kind: S }> {
      const l = links.get(hash(code));
      if (!l || l.kind !== kind || l.end < Date.now() || !b.one('SELECT 1 FROM agent WHERE id = ?', l.agent)) throw new Refusal(404, 'This link has expired. Ask your agent for a new one.');
      return l as unknown as Extract<FileLink, { kind: S }>;
    },
  };
};
export type Agents = ReturnType<typeof createAgents>;
