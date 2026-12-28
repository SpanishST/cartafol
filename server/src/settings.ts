import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Database } from './database.ts';
import type { Config } from './config.ts';

export const EDITABLE = ['CARTAFOL_LANGUAGE', 'OPENROUTER_URL', 'OPENROUTER_API_KEY', 'MODEL', 'TEXT_MODEL', 'REASONING', 'SEARCH_MODEL', 'SEARCH_URL', 'SEARCH_LOCAL_MODEL', 'SEARCH_API_KEY', 'MONTHLY_BUDGET', 'TELEGRAM_TOKEN', 'TELEGRAM_DELETE_PHOTOS'] as const;
type Key = (typeof EDITABLE)[number];
export type Settings = Pick<Config, Key>;
const SECRETS = new Set<Key>(['OPENROUTER_API_KEY', 'SEARCH_API_KEY', 'TELEGRAM_TOKEN']);

/** Settings of the interface. They win over .env; secrets are encrypted with a key kept outside the database. */
export const createSettings = (b: Database, config: Config) => {
  const file = path.join(config.CARTAFOL_DATA, 'secret-key');
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32), { mode: 0o600 });
  const key = fs.readFileSync(file);

  const encrypt = (t: string) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); };
  const decrypt = (t: string) => { const o = Buffer.from(t, 'base64'), d = createDecipheriv('aes-256-gcm', key, o.subarray(0, 12)); d.setAuthTag(o.subarray(12, 28)); return Buffer.concat([d.update(o.subarray(28)), d.final()]).toString('utf8'); };

  const unreadable: string[] = [];
  const load = (): Config => {
    const found: Record<string, unknown> = {};
    unreadable.length = 0;
    for (const { key: k, value } of b.all<{ key: string; value: string }>("SELECT substr(key, 3) key, value FROM setting WHERE key LIKE 'r:%'")) {
      // Lost key, after a partial restore for example: the setting has to be typed again, the rest works.
      try { found[k] = JSON.parse(SECRETS.has(k as Key) ? decrypt(value) : value); } catch { unreadable.push(k); }
    }
    return { ...config, ...found };
  };
  let current = load();
  return {
    read: () => current,
    unreadable: () => [...unreadable],
    /** null erases the setting: the value from .env, or the default one, applies again. */
    update(p: { [K in Key]?: Settings[K] | null | undefined }) {
      b.transaction(() => {
        for (const k of EDITABLE) {
          const v = p[k];
          if (v === undefined) continue;
          if (v === null) { b.run('DELETE FROM setting WHERE key = ?', `r:${k}`); continue; }
          const text = JSON.stringify(v);
          b.run('INSERT INTO setting VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', `r:${k}`, SECRETS.has(k) ? encrypt(text) : text);
        }
      });
      current = load();
    },
  };
};
export type SettingsStore = ReturnType<typeof createSettings>;
