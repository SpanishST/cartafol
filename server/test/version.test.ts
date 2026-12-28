import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { VERSION } from '../src/version.ts';
import { fakeEngine, start, tempDir } from './helpers.ts';

test('the server, the web interface and the Android app carry the same version', () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../..', f), 'utf8'));
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  const lock = read('package-lock.json'), mobileLock = read('mobile/package-lock.json');
  assert.deepEqual([lock.version, lock.packages[''].version, read('mobile/package.json').version, read('mobile/app.json').expo.version, mobileLock.version, mobileLock.packages[''].version], Array(6).fill(VERSION), 'change it with npm version');
});

test('the version is given to those who are signed in, not to strangers', async () => {
  const dir = tempDir(), s = await start(dir, fakeEngine());
  try {
    assert.equal((await s.api('GET', '/api/status')).body.version, VERSION);
    for (const url of ['/api/health', '/api/session']) assert.ok(!(await s.app.inject({ url })).body.includes(VERSION), url);
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
