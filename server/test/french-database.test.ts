import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import * as sqliteVec from 'sqlite-vec';
import { openDatabase } from '../src/database.ts';
import { DIM, fakeEngine, start, tempDir, vector } from './helpers.ts';

const cleanup: (() => unknown)[] = [];
after(async () => { for (const f of cleanup) await f(); });
const steps = fs.readFileSync(path.join(import.meta.dirname, 'french-schema.sql'), 'utf8').split(/^-- VERSION \d+$/m).slice(1);
const MODEL = JSON.stringify({ id: 'qwen/qwen3-embedding-8b', dimensions: DIM });

/** A database as the French versions left it, with something in every table. */
const frenchDatabase = (version: number) => {
  const dir = tempDir(), db = new DatabaseSync(path.join(dir, 'cartafol.db'), { allowExtension: true });
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  sqliteVec.load(db);
  for (const s of steps.slice(0, version)) db.exec(s);
  db.exec(`PRAGMA user_version = ${version};
    INSERT INTO emetteur VALUES (3, 'Énergie du Val', 'energie du val');
    INSERT INTO envoi (id, recu_le, coupes) VALUES ('u1', '2026-01-01T00:00:00.000Z', '[1,2]');
    INSERT INTO envoi (id, recu_le, erreur) VALUES ('u2', '2026-01-02T00:00:00.000Z', '{"m":"PDF de {n} pages, le maximum est {max}.","p":{"n":900,"max":500}}'), ('u3', '2026-01-03T00:00:00.000Z', 'ancien message');
    INSERT INTO fichier (id, envoi_id, ordre, sha256, nom, chemin, prepare, pages) VALUES (4, 'u1', 1, 'abc', 'a.jpg', 'originals/a.jpg', 1, 1);
    INSERT INTO document (id, envoi_id, cree_le, titre, domaine_id, domaine_manuel, emetteur_id, date, etat, raisons, dates_possibles) VALUES
      (5, 'u1', '2026-01-01', 'Facture', 1, 1, 3, '2026-03-18', 'a_verifier', '["prix : HT : montant absent de la citation","date peu lisible","classement impossible : clé : absente"]', '["2026-01-02"]'), (6, 'u1', '2026-01-01', '', NULL, 0, NULL, NULL, 'en_cours', '[]', '[]'), (9, 'u1', '2026-01-01', 'Effacé', 2, 0, 3, NULL, 'classe', '[]', '[]');
    INSERT INTO page (id, envoi_id, fichier_id, numero, image, contenu, debut, document_id, rang) VALUES (7, 'u1', 4, 1, 'pages/a.jpg', 'Total 84,20 €', 1, 5, 1);
    INSERT INTO champ VALUES (8, 5, 'prix : HT', 'montant', '48.20', 1, 'Total 84,20 €', 'montant absent de la citation'), (9, 5, 'contrat', 'autre', 'X', NULL, NULL, NULL);
    INSERT INTO correction (id, document_id, champ, avant, apres, faite_le, champ_id, probleme, raisons) VALUES (1, 5, 'domaine', 'Santé', 'Logement', '2026-01-02', NULL, NULL, '["émetteur non reconnu"]'), (2, 5, 'titre', '1', '2', '2026-01-02', 9, 'citation introuvable', NULL);
    INSERT INTO passage VALUES (10, 5, 1, 'Facture électricité', 1);
    INSERT INTO tache (type, cible, etat, essais, attentes, prochaine, erreur) VALUES ('classement', '6', 'en_cours', 1, 2, 3, '{"m":"Réponse invalide après une relance : {erreur}","p":{"erreur":{"m":"réponse coupée, trop longue"}}}'), ('indexation', '5', 'a_faire', 0, 0, 0, NULL);
    INSERT INTO appel (fait_le, route, modele, cout, entree, sortie, ms) VALUES ('2026-01-01', '/embeddings', 'm', 0.5, 1, 2, 3);
    INSERT INTO reglage VALUES ('motdepasse', 'a:b'), ('embeddings', '${MODEL}'), ('r:MONTHLY_BUDGET', '7');
    INSERT INTO telegram_compte (chat_id, nom, relie_le) VALUES (77, 'Ana', '2026-01-01');
    INSERT INTO telegram_lot VALUES (77, 'u9', 'dossier', 12);
    INSERT INTO telegram_page VALUES (77, 13, 'p.jpg', 'inbox/p.jpg', 1);
    INSERT INTO telegram_envoi (envoi_id, chat_id, messages, statut, annonce) VALUES ('u1', 77, '[1]', 14, 1);
    INSERT INTO telegram_message VALUES (77, 15, 'recherche', '{"q":"machine","choisis":[1]}'), (77, 16, 'decoupe', 'u1'), (77, 17, 'document', '5');
    DELETE FROM document WHERE id = 9;
    CREATE VIRTUAL TABLE mots USING fts5(texte, tokenize = 'unicode61 remove_diacritics 2');
    CREATE VIRTUAL TABLE sens USING vec0(id INTEGER PRIMARY KEY, v FLOAT[${DIM}] distance_metric=cosine);
    INSERT INTO mots (rowid, texte) VALUES (10, 'Facture électricité');`);
  db.prepare('INSERT INTO sens (id, v) VALUES (?, ?)').run(10n, new Uint8Array(Float32Array.from(vector('power')).buffer));
  if (version >= 3) db.exec("INSERT INTO session VALUES ('s', '2026-01-01')");
  if (version >= 4) db.exec("INSERT INTO appareil VALUES (1, 'Pixel', 'h', '2026-01-01', '2026-01-02')");
  if (version >= 7) db.exec("INSERT INTO espace (id, nom) VALUES (4, 'Pro'); DELETE FROM espace WHERE id = 4; INSERT INTO espace (id, nom) VALUES (2, 'Maison'); UPDATE document SET espace_id = CASE id WHEN 5 THEN 2 ELSE 1 END");
  if (version >= 8) db.exec("INSERT INTO agent (nom, empreinte, modifier, cree_le) VALUES ('Claude', 'x', 1, '2026-01-01')");
  db.close();
  return dir;
};
const schemaOf = (dir: string) => { const db = new DatabaseSync(path.join(dir, 'cartafol.db')); try { return db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'words%' AND name NOT LIKE 'meaning%' AND sql IS NOT NULL ORDER BY type, name").all().map((x) => ({ ...x })); } finally { db.close(); } };

test('a French database moves to the English schema, whatever its version, without losing anything', () => {
  const fresh = tempDir();
  cleanup.push(() => fs.rmSync(fresh, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  openDatabase(fresh).close();
  for (const version of [2, 6, 7, 8]) {
    const dir = frenchDatabase(version), b = openDatabase(dir), rows = (sql: string) => b.all<object>(sql).map((x) => Object.values(x));
    assert.equal(b.wasFrench, true);
    assert.deepEqual(rows('SELECT id, title, category_id, category_manual, sender_id, date, status, possible_dates FROM document'), [[5, 'Facture', 1, 1, 3, '2026-03-18', 'to_review', '["2026-01-02"]'], [6, '', null, 0, null, null, 'reading', '[]']]);
    assert.deepEqual(JSON.parse(b.one<{ reasons: string }>('SELECT reasons FROM document WHERE id = 5')!.reasons), ['prix : HT: amount missing from the quote', 'date hard to read', 'classification failed: clé : absente']);
    assert.deepEqual(rows('SELECT id, key, kind, value, quote, problem FROM field'), [[8, 'prix : HT', 'amount', '48.20', 'Total 84,20 €', 'amount missing from the quote'], [9, 'contrat', 'other', 'X', null, null]]);
    assert.deepEqual(rows('SELECT id, field, before, after, field_id, problem, reasons FROM correction'), [[1, 'category', 'Santé', 'Logement', null, null, '["sender not recognised"]'], [2, 'titre', '1', '2', 9, 'quote not found', null]]);
    assert.deepEqual(rows('SELECT id, splits, error FROM upload'), [['u1', '[1,2]', null], ['u2', null, '{"m":"This PDF has {n} pages, the maximum is {max}.","p":{"n":900,"max":500}}'], ['u3', null, 'ancien message']]);
    assert.deepEqual(rows('SELECT type, target, status, attempts, waits, next_at, error FROM task'), [['classification', '6', 'running', 1, 2, 3, '{"m":"Invalid answer after a second try: {error}","p":{"error":{"m":"the answer was cut off, too long"}}}'], ['indexing', '5', 'todo', 0, 0, 0, null]]);
    assert.deepEqual(rows('SELECT id, upload_id, file_id, number, image, content, starts_document, document_id, position, photo FROM page'), [[7, 'u1', 4, 1, 'pages/a.jpg', 'Total 84,20 €', 1, 5, 1, null]]);
    assert.deepEqual(rows('SELECT called_at, cost, input_tokens, output_tokens, ms FROM api_call'), [['2026-01-01', 0.5, 1, 2, 3]]);
    assert.deepEqual(rows('SELECT key, value FROM setting ORDER BY key'), [['embeddings', MODEL], ['password', 'a:b'], ['r:MONTHLY_BUDGET', '7']]);
    assert.deepEqual(rows('SELECT mode, status_message FROM telegram_batch'), [['folder', null]]);
    assert.deepEqual(rows('SELECT message_id, role, target FROM telegram_message'), [[15, 'search', '{"q":"machine","chosen":[1]}'], [16, 'split', 'u1'], [17, 'document', '5']]);
    assert.deepEqual(rows('SELECT name FROM space ORDER BY id'), version >= 7 ? [['Par défaut'], ['Maison']] : [['Par défaut']]);
    assert.deepEqual(rows('SELECT space_id FROM document ORDER BY id'), version >= 7 ? [[2], [1]] : [[1], [1]]);
    assert.equal(b.one<{ n: number }>('SELECT count(*) n FROM device')!.n, version >= 4 ? 1 : 0);
    // The index is moved, not computed again, and the numbers of deleted rows do not come back.
    b.matchIndex(JSON.parse(MODEL));
    assert.deepEqual(rows("SELECT rowid FROM words WHERE words MATCH 'electricite'"), [[10]]);
    assert.deepEqual(rows('SELECT id, indexed FROM meaning JOIN passage USING (id)'), [[10, 1]]);
    b.run("INSERT INTO document (upload_id, created_at) VALUES ('u1', '')");
    assert.equal(b.one<{ n: number }>('SELECT max(id) n FROM document')!.n, 10);
    b.close();
    assert.deepEqual(schemaOf(dir), schemaOf(fresh), `same schema from version ${version}`);
    const again = openDatabase(dir);
    assert.equal(again.wasFrench, false);
    again.close();
  }
});

test('a French database keeps French as the language of its records', async () => {
  const dir = frenchDatabase(8), s = await start(dir, fakeEngine());
  try {
    assert.equal((await s.api('GET', '/api/settings')).body.language, 'fr');
    assert.equal((await s.api('GET', '/api/categories')).body[0].name, 'Logement');
    assert.deepEqual((await s.api('GET', '/api/documents/5')).body.space, 'Maison');
  } finally { await s.close(); }
});

test('a conversion that fails changes nothing', () => {
  const dir = frenchDatabase(8), file = path.join(dir, 'cartafol.db');
  let db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = OFF; UPDATE page SET fichier_id = 99");
  db.close();
  assert.throws(() => openDatabase(dir), /broken references/);
  db = new DatabaseSync(file);
  assert.equal(db.prepare('PRAGMA user_version').get()!.user_version, 8);
  assert.equal(db.prepare('SELECT count(*) n FROM domaine').get()!.n, 9);
  db.close();
});
