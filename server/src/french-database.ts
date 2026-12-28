import type { DatabaseSync } from 'node:sqlite';
import { INDEX_TABLES } from '@cartafol/core/search.ts';

/**
 * Until version 8, the tables, the columns and the stored values had French names. This file is the only place that still knows them:
 * it moves everything to the current schema, inside the transaction of its caller, with foreign keys turned off.
 * The names on the left are the French ones. A table or a column that an older version did not have yet is skipped: the schema has a default.
 */
const TABLES: [from: string, to: string, columns: string][] = [
  ['domaine', 'category', 'id nom=name description ordre=position protege=built_in'],
  ['emetteur', 'sender', 'id nom=name cle=key'],
  ['espace', 'space', 'id nom=name protege=built_in'],
  ['envoi', 'upload', 'id recu_le=received_at coupes=splits erreur=error:message espace_id=space_id'],
  ['fichier', 'file', 'id envoi_id=upload_id ordre=position sha256 nom=name chemin=path prepare=prepared pages'],
  ['document', 'document', 'id envoi_id=upload_id cree_le=created_at titre=title description type domaine_id=category_id domaine_manuel=category_manual emetteur_id=sender_id date etat=status:word raisons=reasons:reasons dates_possibles=possible_dates espace_id=space_id'],
  ['page', 'page', 'id envoi_id=upload_id fichier_id=file_id numero=number image contenu=content debut=starts_document document_id rang=position photo'],
  ['champ', 'field', 'id document_id cle=key nature=kind:word valeur=value page citation=quote probleme=problem:problem'],
  ['correction', 'correction', 'id document_id emetteur_id=sender_id champ=field avant=before apres=after faite_le=made_at champ_id=field_id probleme=problem:problem raisons=reasons:reasons'],
  ['passage', 'passage', 'id document_id page texte=text indexe=indexed'],
  ['tache', 'task', 'id type:word cible=target etat=status:task essais=attempts attentes=waits prochaine=next_at erreur=error:message'],
  ['appel', 'api_call', 'id fait_le=called_at route modele=model cout=cost entree=input_tokens sortie=output_tokens ms erreur=error'],
  ['reglage', 'setting', 'cle=key:word valeur=value'],
  ['session', 'session', 'empreinte=hash vue_le=last_seen_at'],
  ['appareil', 'device', 'id nom=name empreinte=hash relie_le=linked_at vu_le=last_seen_at'],
  ['agent', 'agent', 'id nom=name empreinte=hash modifier=can_edit cree_le=created_at vu_le=last_seen_at'],
  ['telegram_compte', 'telegram_account', 'chat_id nom=name relie_le=linked_at langue=language espace_id=space_id'],
  // The counter shown in the chat has buttons with the old codes: without its number, the bot sends a new one.
  ['telegram_lot', 'telegram_batch', 'chat_id envoi_id=upload_id mode:word'],
  ['telegram_page', 'telegram_page', 'chat_id message_id nom=name chemin=path compressee=compressed'],
  ['telegram_envoi', 'telegram_upload', 'envoi_id=upload_id chat_id messages compressee=compressed statut=status_message attente=waiting_reason annonce=announced'],
  ['telegram_message', 'telegram_message', 'chat_id message_id role:word cible=target:target'],
];

/** Fixed values, whatever the column. */
const WORDS: Record<string, string> = {
  en_cours: 'reading', classe: 'filed', a_verifier: 'to_review',
  montant: 'amount', autre: 'other',
  classement: 'classification', indexation: 'indexing',
  dossier: 'folder', decoupe: 'split', recherche: 'search', motdepasse: 'password',
};
const TASK_STATUSES: Record<string, string> = { a_faire: 'todo', en_cours: 'running' };
/** What a correction was about, when it was not one of the fields read by the AI. */
const CORRECTED: Record<string, string> = { titre: 'title', domaine: 'category', espace: 'space', emetteur: 'sender' };
const REASONS: Record<string, string> = { 'date peu lisible': 'date hard to read', 'date du document impossible': 'impossible document date', 'émetteur non reconnu': 'sender not recognised' };
const PROBLEMS: Record<string, string> = {
  'sans citation': 'no quote', 'citation introuvable': 'quote not found', 'date impossible': 'impossible date',
  'montant mal formé': 'malformed amount', 'montant absent de la citation': 'amount missing from the quote',
};
const FAILED = 'classement impossible';

/** Errors kept with an upload or a task, to be translated when they are shown. */
const MESSAGES: Record<string, string> = {
  'PDF de {n} pages, le maximum est {max}.': 'This PDF has {n} pages, the maximum is {max}.',
  'PDF protégé par un mot de passe.': 'This PDF is protected by a password.',
  'PDF illisible.': 'This PDF cannot be read.',
  'Format non pris en charge. Utilisez JPEG, PNG, WebP ou PDF.': 'Unsupported format. Use JPEG, PNG, WebP or PDF.',
  'Image illisible.': 'This image cannot be read.',
  'Clé OpenRouter absente : saisissez-la dans Cartafol, page Moteur IA.': 'No OpenRouter key: enter it in Cartafol, on the AI engine page.',
  'Plafond mensuel de {max} $ atteint. Il se change dans Cartafol, page Moteur IA.': 'Monthly limit of ${max} reached. You can change it in Cartafol, on the AI engine page.',
  'OpenRouter, erreur {code} : {detail}': 'OpenRouter, error {code}: {detail}',
  'Clé du service de recherche absente : saisissez-la dans Cartafol, page Moteur IA.': 'No key for the search service: enter it in Cartafol, on the AI engine page.',
  'Service de recherche, erreur {code} : {detail}': 'Search service, error {code}: {detail}',
  'réponse coupée, trop longue': 'the answer was cut off, too long',
  'ce n’est pas du JSON valide': 'it is not valid JSON',
  'Réponse invalide après une relance : {erreur}': 'Invalid answer after a second try: {error}',
  'Embeddings : {n} vecteurs reçus pour {total} textes.': 'Embeddings: {n} vectors received for {total} texts.',
  'Embeddings : {n} dimensions reçues, {attendues} attendues.': 'Embeddings: {n} dimensions received, {expected} expected.',
};
const PARAMETERS: Record<string, string> = { erreur: 'error', attendues: 'expected' };

type Message = { m: string; p?: Record<string, unknown> };
const isMessage = (x: unknown): x is Message => typeof x === 'object' && x !== null && typeof (x as Message).m === 'string';
const parse = (t: string): unknown => { try { return JSON.parse(t); } catch { return null; } };
const convertMessage = ({ m, p }: Message): Message => ({
  m: MESSAGES[m] ?? m,
  ...(p ? { p: Object.fromEntries(Object.entries(p).map(([k, v]) => [PARAMETERS[k] ?? k, isMessage(v) ? convertMessage(v) : v])) } : {}),
});
/** "clé : problème" becomes "clé: problem". The key comes from the document and stays as it is. */
const convertReason = (r: string) => {
  if (r.startsWith(FAILED)) return `classification failed${r.slice(FAILED.length).replace(/^ : /, ': ')}`;
  const i = r.lastIndexOf(' : '), problem = i < 0 ? undefined : PROBLEMS[r.slice(i + 3)];
  return REASONS[r] ?? (problem ? `${r.slice(0, i)}: ${problem}` : r);
};
const CONVERSIONS: Record<string, (v: string) => string> = {
  word: (v) => WORDS[v] ?? v,
  task: (v) => TASK_STATUSES[v] ?? v,
  problem: (v) => PROBLEMS[v] ?? v,
  reasons: (v) => JSON.stringify((JSON.parse(v) as string[]).map(convertReason)),
  message: (v) => { const x = parse(v); return isMessage(x) ? JSON.stringify(convertMessage(x)) : v; },
  target: (v) => { const x = parse(v) as { q?: string; choisis?: number[] } | null; return typeof x?.q === 'string' ? JSON.stringify({ q: x.q, chosen: x.choisis ?? [] }) : v; },
  corrected: (v) => CORRECTED[v] ?? v,
};

export const convertFrenchDatabase = (db: DatabaseSync, schema: string) => {
  for (const [name, f] of Object.entries(CONVERSIONS)) db.function(`convert_${name}`, { deterministic: true }, (v) => (typeof v === 'string' ? f(v) : v));
  const names = (sql: string, ...p: string[]) => db.prepare(sql).all(...p).map((x) => x.name as string);
  const known = new Set(names("SELECT name FROM sqlite_schema WHERE type = 'table'")), moved = TABLES.filter(([from]) => known.has(from));

  // The old tables step aside: some have the same name in both schemas, and so do their indexes.
  for (const [from] of moved) {
    for (const name of names("SELECT name FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL AND tbl_name = ?", from)) db.exec(`DROP INDEX ${name}`);
    db.exec(`ALTER TABLE ${from} RENAME TO french_${from}`);
  }
  db.exec(schema);

  for (const [from, to, columns] of moved) {
    const present = new Set(names('SELECT name FROM pragma_table_info(?)', `french_${from}`));
    const pairs = columns.split(' ').map((c) => { const [names = '', conversion] = c.split(':'), [old = '', fresh = old] = names.split('='); return { old, fresh, conversion }; }).filter((c) => present.has(c.old));
    db.exec(`INSERT INTO ${to} (${pairs.map((c) => c.fresh).join(', ')}) SELECT ${pairs.map((c) => (c.conversion ? `convert_${c.conversion}(${c.old})` : c.old)).join(', ')} FROM french_${from}`);
  }
  db.exec('UPDATE correction SET field = convert_corrected(field) WHERE field_id IS NULL');
  // Before version 7, there were no spaces.
  if (!db.prepare('SELECT 1 FROM space').get()) db.exec("INSERT INTO space (name, built_in) VALUES ('Par défaut', 1); UPDATE upload SET space_id = 1; UPDATE document SET space_id = 1;");
  // Numbers that were already used must not come back, even those of deleted rows.
  for (const [from, to] of moved) {
    const last = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(`french_${from}`)?.seq;
    if (last !== undefined) { db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(to); db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(to, last); }
  }

  // The search index: computing the vectors again would cost money.
  const model = db.prepare("SELECT value FROM setting WHERE key = 'embeddings'").get()?.value;
  if (known.has('mots') && known.has('sens') && typeof model === 'string') {
    db.exec(INDEX_TABLES((JSON.parse(model) as { dimensions: number }).dimensions));
    db.exec('INSERT INTO words (rowid, text) SELECT rowid, texte FROM mots; INSERT INTO meaning (id, v) SELECT id, v FROM sens;');
  }
  for (const name of ['mots', 'sens']) if (known.has(name)) db.exec(`DROP TABLE ${name}`);
  for (const [from] of moved) db.exec(`DROP TABLE french_${from}`);
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length) throw new Error(`The database could not be converted, ${broken.length} broken references. Nothing was changed.`);
};
