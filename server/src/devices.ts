import { createHash, randomBytes } from 'node:crypto';
import type { Database } from './database.ts';
import { now } from './documents.ts';
import { Refusal } from './operations.ts';

const LINK_MS = 10 * 60_000;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
export type Device = { id: number; name: string; linked_at: string; last_seen_at: string };

/** Linked phones: each has its own token, kept as a hash and revocable on its own. */
export const createDevices = (b: Database) => {
  // In memory: a forgotten code disappears on restart.
  const codes = new Map<string, number>();
  const pair = (name: string) => {
    const token = randomBytes(32).toString('base64url'), t = now();
    const id = Number(b.run('INSERT INTO device (name, hash, linked_at, last_seen_at) VALUES (?, ?, ?, ?)', name, hash(token), t, t).lastInsertRowid);
    return { id, token };
  };
  return {
    list: () => b.all<Device>('SELECT id, name, linked_at, last_seen_at FROM device ORDER BY linked_at, id'),
    createCode() {
      const t = Date.now();
      for (const [c, end] of codes) if (end < t) codes.delete(c);
      const code = randomBytes(16).toString('base64url');
      codes.set(hash(code), t + LINK_MS);
      return { code, expires_at: new Date(t + LINK_MS).toISOString() };
    },
    pair,
    pairByCode(code: string, name: string) {
      const e = hash(code), end = codes.get(e);
      codes.delete(e);
      if (!end || end < Date.now()) throw new Refusal(401, 'This code has already been used or has expired. Show a new one.');
      return pair(name);
    },
    /** Id of the phone that presents this token. */
    recognize(token: string): number | null {
      const a = b.one<{ id: number; last_seen_at: string }>('SELECT id, last_seen_at FROM device WHERE hash = ?', hash(token));
      if (!a) return null;
      if (Date.now() - Date.parse(a.last_seen_at) > 60_000) b.run('UPDATE device SET last_seen_at = ? WHERE id = ?', now(), a.id);
      return a.id;
    },
    remove(id: number) { if (!b.run('DELETE FROM device WHERE id = ?', id).changes) throw new Refusal(404, 'Unknown phone.'); },
  };
};
export type Devices = ReturnType<typeof createDevices>;
