// The documents in another folder than the database: a network share, that can go away.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { EngineUnavailable } from '@cartafol/core/engine.ts';
import { openDatabase } from '../src/database.ts';
import { DIM, fakeEngine, photos, start, tempDir, until } from './helpers.ts';

const erase = (d: string) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const list = (d: string) => fs.readdirSync(d).sort();

test('the documents go to their own folder, and Cartafol does not start without them', async () => {
  const data = tempDir(), parent = tempDir(), share = path.join(parent, 'share'), away = path.join(parent, 'away'), env = { CARTAFOL_FILES: share };
  let s = await start(data, fakeEngine(), DIM, env);
  try {
    const { body } = await s.send(await photos(1, 2, 3));
    await s.idle();
    const { id } = (await s.api('GET', `/api/uploads/${body.id}`)).body.documents[0];
    assert.deepEqual(list(share), ['originals', 'pages']);
    assert.ok(!list(data).some((f) => ['originals', 'pages', 'inbox'].includes(f)), 'nothing next to the database');
    assert.ok(list(data).includes('cartafol.db'));
    await s.close();

    fs.renameSync(share, away);
    await assert.rejects(start(data, fakeEngine(), DIM, env), /documents are not in .*share/);
    erase(share);
    fs.renameSync(away, share);

    s = await start(data, fakeEngine(), DIM, env);
    assert.equal((await s.api('GET', `/api/documents/${id}`)).code, 200);
    assert.equal((await s.api('GET', `/api/documents/${id}/pdf`)).code, 200);
  } finally { await s.close(); erase(data); erase(parent); }
});

test('a share that goes away while reading: the upload waits, however long, then finishes', async () => {
  const data = tempDir(), parent = tempDir(), share = path.join(parent, 'share'), away = path.join(parent, 'away'), engine = fakeEngine();
  const s = await start(data, engine, DIM, { CARTAFOL_FILES: share });
  try {
    // The pages are ready, then the share goes away while the model is not answering: the next attempts cannot read them.
    let gone = false;
    engine.before = (name) => { if (name === 'extraction' && !gone) { gone = true; fs.renameSync(share, away); throw new EngineUnavailable('not now'); } };
    const { body } = await s.send(await photos(1, 2, 3));
    await until(() => (s.db.one<{ waits: number }>('SELECT waits FROM task')?.waits ?? 0) >= 5);
    assert.match(s.db.one<{ error: string }>('SELECT error FROM task')!.error, /cannot be reached/);
    const refused = await s.send(await photos(4));
    assert.equal(refused.code, 503);
    assert.match(refused.body.error, /documents folder cannot be reached/);
    assert.equal(fs.existsSync(share), false, 'the folder is not created again');
    fs.renameSync(away, share);
    await s.idle();
    assert.equal((await s.api('GET', `/api/uploads/${body.id}`)).body.status, 'done');
  } finally { await s.close(); erase(data); erase(parent); }
});

test('a locked database says what to do', () => {
  const dir = tempDir(), other = new DatabaseSync(path.join(dir, 'cartafol.db'));
  try {
    other.exec('CREATE TABLE x (y); BEGIN EXCLUSIVE');
    assert.throws(() => openDatabase(dir), /is locked.*network share.*CARTAFOL_FILES/);
  } finally { other.close(); erase(dir); }
});
