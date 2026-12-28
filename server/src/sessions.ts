import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Database } from './database.ts';
import { Refusal } from './operations.ts';

const LIFETIME_DAYS = 90;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const hashPassword = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) => { scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))); });

/** A single password for the web interface, and sessions kept as hashes. */
export const createSessions = (b: Database) => {
  const secret = () => b.one<{ value: string }>("SELECT value FROM setting WHERE key = 'password'")?.value;
  const attempts = new Map<string, { n: number; end: number }>();

  const write = async (password: string, isNew: boolean) => {
    if (password.length < 8) throw new Refusal(400, 'Choose at least 8 characters.');
    const salt = randomBytes(16), h = await hashPassword(password, salt), value = `${salt.toString('base64')}:${h.toString('base64')}`;
    const { changes } = isNew ? b.run("INSERT OR IGNORE INTO setting VALUES ('password', ?)", value) : b.run("UPDATE setting SET value = ? WHERE key = 'password'", value);
    if (!changes) throw new Refusal(409, 'A password already exists.');
  };
  const check = async (password: string, ip: string) => {
    const e = attempts.get(ip);
    if (e && e.n >= 5 && e.end > Date.now()) throw new Refusal(429, 'Too many attempts. Wait one minute.');
    // Counted before the computation: attempts sent at the same time do not slip through.
    attempts.set(ip, { n: (e && e.end > Date.now() ? e.n : 0) + 1, end: Date.now() + 60_000 });
    if (attempts.size > 1000) for (const [k, v] of attempts) if (v.end < Date.now()) attempts.delete(k);
    const [salt, h] = (secret() ?? '').split(':').map((x) => Buffer.from(x, 'base64'));
    if (!salt || !h || !timingSafeEqual(await hashPassword(password, salt), h)) throw new Refusal(401, 'Incorrect password.');
    attempts.delete(ip);
  };
  const open = () => {
    const token = randomBytes(32).toString('base64url');
    b.run("DELETE FROM session WHERE last_seen_at < datetime('now', ?)", `-${LIFETIME_DAYS} days`);
    b.run("INSERT INTO session (hash, last_seen_at) VALUES (?, datetime('now'))", hash(token));
    return token;
  };
  return {
    duration: LIFETIME_DAYS * 86_400,
    configured: () => secret() !== undefined,
    valid(token: string | undefined) {
      if (!token) return false;
      const s = b.one<{ old: number }>("SELECT last_seen_at < datetime('now', '-1 day') old FROM session WHERE hash = ? AND last_seen_at >= datetime('now', ?)", hash(token), `-${LIFETIME_DAYS} days`);
      if (s?.old) b.run("UPDATE session SET last_seen_at = datetime('now') WHERE hash = ?", hash(token));
      return !!s;
    },
    async create(password: string) { await write(password, true); return open(); },
    /** Checks the password without opening a session, to link a phone. */
    check: check,
    async signIn(password: string, ip: string) { await check(password, ip); return open(); },
    /** Changes the password and closes all the other sessions. */
    async change(current: string, next: string, ip: string) { await check(current, ip); await write(next, false); b.run('DELETE FROM session'); return open(); },
    close(token: string | undefined) { if (token) b.run('DELETE FROM session WHERE hash = ?', hash(token)); },
    forget() { b.transaction(() => { b.run("DELETE FROM setting WHERE key = 'password'"); b.run('DELETE FROM session'); }); },
  };
};
export type Sessions = ReturnType<typeof createSessions>;
