import fs from 'node:fs';
import path from 'node:path';
import { classer, extraire } from '@cartafol/core/harness.ts';
import { MoteurIndisponible, ReponseInvalide, type Moteur } from '@cartafol/core/engine.ts';
import { question } from '@cartafol/core/search.ts';
import { choisirPour, type Resume } from '@cartafol/core/sorting.ts';
import { CODES, messageDErreur } from '@cartafol/core/shared/i18n.ts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { Espaces, Numero, valider } from './api.ts';
import type { Base } from './database.ts';
import { renommerDomaine, traduireDepart } from './default-domains.ts';
import { domaineParNom, espaces } from './documents.ts';
import { enClair, t } from './i18n.ts';
import { dessiner } from './link.ts';
import { Refus, type Operations } from './operations.ts';
import { chercherParSens } from './search.ts';
import type { GestionReglages } from './settings.ts';
import type { File } from './tasks.ts';
import type { Telegram } from './telegram.ts';

export type Services = { b: Base; moteur: Moteur; file: File; ops: Operations; reglages: GestionReglages; telegram: () => Telegram | null; changerTelegram: () => Promise<void>; accorderIndex: (forcer?: boolean) => void };
export const depenseDuMois = (b: Base) => b.un<{ s: number }>('SELECT coalesce(sum(cout), 0) s FROM appel WHERE fait_le >= ?', new Date().toISOString().slice(0, 7))!.s;

const JETON_BOT = /^\d+:[\w-]{30,}$/;

export const routesAdmin = (app: FastifyInstance, { b, moteur, file, ops, reglages, telegram, changerTelegram, accorderIndex }: Services) => {
  // --- Domaines
  const Domaine = z.strictObject({ nom: z.string().trim().min(1).max(60), description: z.string().trim().min(1).max(500) });
  /** Le nombre de documents ne compte que ces espaces. */
  const domaines = (dans: string | null = null) => b.tous("SELECT o.id, o.nom, o.description, o.protege, (SELECT count(*) FROM document WHERE domaine_id = o.id AND etat <> 'en_cours' AND (?1 IS NULL OR espace_id IN (SELECT value FROM json_each(?1)))) documents FROM domaine o ORDER BY o.ordre, o.id", dans);
  const unique = (nom: string, sauf = 0) => { const d = domaineParNom(b, nom); if (d && d.id !== sauf) throw new Refus(409, 'Le domaine « {nom} » existe déjà.', { nom }); };
  const existe = (id: number) => { const d = b.un<{ protege: number; nom: string; description: string }>('SELECT protege, nom, description FROM domaine WHERE id = ?', id); if (!d) throw new Refus(404, 'Domaine inconnu.'); return d; };
  app.get('/api/domaines', async (req) => domaines(ops.filtreEspaces(valider(z.object({ espaces: Espaces }), req.query).espaces)));
  app.post('/api/domaines', async (req, rep) => {
    const { documents, ...d } = valider(Domaine.extend({ documents: z.array(z.int()).default([]) }), req.body);
    unique(d.nom);
    b.faire('INSERT INTO domaine (nom, description, ordre) SELECT ?, ?, coalesce(max(ordre), 0) + 1 FROM domaine WHERE protege = 0', d.nom, d.description);
    // Un document supprimé ou relu entre-temps ne bloque pas les autres.
    for (const id of documents) try { ops.corriger(id, { domaine: d.nom }); } catch (e) { if (!(e instanceof Refus)) throw e; }
    rep.code(201);
    return domaines();
  });
  /** Documents déjà rangés ailleurs qui iraient mieux dans le domaine décrit. Rien n'est déplacé. */
  app.post('/api/domaines/candidats', async (req) => {
    const d = valider(Domaine, req.body);
    const ids = await chercherParSens(b, moteur, question(`${d.nom} : ${d.description}`), 20);
    const resumes = ids.map((id) => { const { titre, description, emetteur, domaine } = ops.document(id); return { id, titre, description, emetteur, domaine } satisfies Resume; });
    const choisis = await choisirPour(moteur, d, resumes);
    return choisis.map((id) => { const { titre, emetteur, domaine, premiere_page } = ops.document(id); return { id, titre, emetteur, domaine, premiere_page }; });
  });
  app.patch('/api/domaines/:id', async (req) => {
    const { id } = valider(Numero, req.params), d = valider(Domaine.partial(), req.body);
    const avant = existe(id), { protege } = avant;
    if (d.nom !== undefined) { if (protege && domaineParNom(b, d.nom)?.id !== id) throw new Refus(409, 'Ce domaine ne peut pas être renommé.'); unique(d.nom, id); }
    b.transaction(() => renommerDomaine(b, id, d.nom ?? avant.nom, d.description ?? avant.description));
    return domaines();
  });
  app.delete('/api/domaines/:id', async (req) => {
    const { id } = valider(Numero, req.params), { remplacement } = valider(z.object({ remplacement: z.string() }), req.query);
    if (existe(id).protege) throw new Refus(409, 'Ce domaine ne peut pas être supprimé.');
    const cible = ops.idDomaine(remplacement);
    if (cible === id) throw new Refus(400, 'Choisissez un autre domaine de remplacement.');
    b.transaction(() => { b.faire('UPDATE document SET domaine_id = ? WHERE domaine_id = ?', cible, id); b.faire('DELETE FROM domaine WHERE id = ?', id); });
    return domaines();
  });

  // --- Espaces : des documents tenus à part, par exemple personnels et professionnels. Les domaines sont communs.
  const Espace = z.strictObject({ nom: z.string().trim().min(1).max(40) });
  const listeEspaces = () => { const n = new Map(b.tous<{ id: number; n: number }>("SELECT espace_id id, count(*) n FROM document WHERE etat <> 'en_cours' GROUP BY espace_id").map((x) => [x.id, x.n])); return espaces(b).map((e) => ({ ...e, documents: n.get(e.id) ?? 0 })); };
  const espaceLibre = (nom: string, sauf = 0) => { const e = b.un<{ id: number }>('SELECT id FROM espace WHERE nom = ?', nom); if (e && e.id !== sauf) throw new Refus(409, 'L’espace « {nom} » existe déjà.', { nom }); };
  const espace = (id: number) => { const e = espaces(b).find((x) => x.id === id); if (!e) throw new Refus(404, 'Cet espace n’existe plus.'); return e; };
  app.get('/api/espaces', async () => listeEspaces());
  app.post('/api/espaces', async (req, rep) => { const { nom } = valider(Espace, req.body); espaceLibre(nom); b.faire('INSERT INTO espace (nom) VALUES (?)', nom); rep.code(201); return listeEspaces(); });
  app.patch('/api/espaces/:id', async (req) => { const { id } = espace(valider(Numero, req.params).id), { nom } = valider(Espace, req.body); espaceLibre(nom, id); b.faire('UPDATE espace SET nom = ? WHERE id = ?', nom, id); return listeEspaces(); });
  /** Ses documents passent dans `remplacement`, ainsi que les envois en cours et les conversations Telegram qui le visaient. */
  app.delete('/api/espaces/:id', async (req) => {
    const { id, protege } = espace(valider(Numero, req.params).id), cible = espace(valider(z.object({ remplacement: z.coerce.number().int() }), req.query).remplacement).id;
    if (protege) throw new Refus(409, 'L’espace par défaut ne peut pas être supprimé.');
    if (cible === id) throw new Refus(400, 'Choisissez un autre espace de remplacement.');
    b.transaction(() => { for (const table of ['document', 'envoi', 'telegram_compte']) b.faire(`UPDATE ${table} SET espace_id = ? WHERE espace_id = ?`, cible, id); b.faire('DELETE FROM espace WHERE id = ?', id); });
    return listeEspaces();
  });

  // --- Moteur IA
  const voir = () => {
    const c = reglages.lire(), i = b.un<{ total: number; faits: number }>('SELECT count(*) total, coalesce(sum(indexe), 0) faits FROM passage')!;
    return { langue: c.CARTAFOL_LANGUAGE ?? 'fr' as const, url: c.OPENROUTER_URL, cle: c.OPENROUTER_API_KEY ? c.OPENROUTER_API_KEY.slice(-4) : null, modele: c.MODEL, modele_texte: c.TEXT_MODEL, raisonnement: c.REASONING, modele_recherche: c.SEARCH_MODEL, url_recherche: c.SEARCH_URL ?? '', cle_recherche: c.SEARCH_URL && c.SEARCH_API_KEY ? c.SEARCH_API_KEY.slice(-4) : null, plafond: c.MONTHLY_BUDGET, depense: depenseDuMois(b), index: i, a_ressaisir: reglages.illisibles() };
  };
  app.get('/api/reglages', async () => voir());
  app.patch('/api/reglages', async (req) => {
    const modele = z.string().trim().min(1, 'indiquez un modèle').max(200);
    const adresse = z.url({ protocol: /^https?$/, error: 'adresse invalide' }).transform((u) => u.replace(/\/+$/, '')), cle = z.string().trim().min(1).max(500);
    const p = valider(z.strictObject({
      langue: z.enum(CODES).optional(),
      url: adresse.optional(), cle: cle.optional(), modele: modele.optional(), modele_texte: z.string().trim().max(200).optional(),
      raisonnement: z.enum(['none', 'low', 'medium', 'high']).optional(), modele_recherche: modele.optional(), url_recherche: z.literal('').or(adresse).optional(), cle_recherche: cle.optional(), plafond: z.number().nonnegative().max(10_000).optional(),
    }), req.body);
    // Ne jamais envoyer une clé enregistrée à une nouvelle adresse sans qu'elle soit ressaisie.
    if (p.url !== undefined && p.url !== reglages.lire().OPENROUTER_URL && !p.cle && reglages.lire().OPENROUTER_API_KEY) throw new Refus(400, 'Saisissez aussi la clé de ce nouveau service.');
    if (p.url_recherche && p.url_recherche !== reglages.lire().SEARCH_URL && !p.cle_recherche) throw new Refus(400, 'Saisissez aussi la clé de ce nouveau service.');
    reglages.modifier({ CARTAFOL_LANGUAGE: p.langue, OPENROUTER_URL: p.url, OPENROUTER_API_KEY: p.cle, MODEL: p.modele, TEXT_MODEL: p.modele_texte, REASONING: p.raisonnement, SEARCH_MODEL: p.modele_recherche, SEARCH_URL: p.url_recherche, SEARCH_API_KEY: p.url_recherche === '' ? null : p.cle_recherche, MONTHLY_BUDGET: p.plafond });
    if (p.langue) traduireDepart(b, p.langue);
    accorderIndex();
    file.reprendre();
    return voir();
  });
  app.post('/api/reglages/index', async () => { accorderIndex(true); file.reprendre(); return voir(); });
  const essayerRecherche = () => moteur.vectoriser(['essai']).then(() => null, (e: Error) => enClair(e));
  app.post('/api/reglages/tester-recherche', async () => ({ erreur: await essayerRecherche() }));
  /** Lit la facture d'exemple avec les réglages enregistrés, sans rien garder. */
  app.post('/api/reglages/tester', async () => {
    const debut = performance.now(), avant = depenseDuMois(b), langueFiches = reglages.lire().CARTAFOL_LANGUAGE ?? 'fr';
    try {
      const { pages } = await extraire(moteur, [fs.readFileSync(path.join(import.meta.dirname, 'sample.jpg'))], null, langueFiches);
      const { valeur } = await classer(moteur, pages.map((p) => p.contenu), b.tous<{ nom: string; description: string }>('SELECT nom, description FROM domaine ORDER BY ordre, id'), [], langueFiches);
      const lecture = { ok: true as const, titre: valeur.titre, domaine: valeur.domaine, montant_lu: valeur.champs.some((c) => c.valeur === '84.20' && !c.probleme), date_lue: valeur.date === '2026-03-18', secondes: (performance.now() - debut) / 1000, cout: depenseDuMois(b) - avant };
      return { ...lecture, erreur_recherche: await essayerRecherche() };
    } catch (e) {
      if (e instanceof Error) return { ok: false as const, erreur: e instanceof ReponseInvalide ? t('Le modèle ne respecte pas le format demandé. {detail}', { detail: messageDErreur(e) }) : e instanceof MoteurIndisponible ? enClair(e) : t('Le service a refusé la demande. {detail}', { detail: messageDErreur(e) }) };
      throw e;
    }
  });
  /** Modèles capables de lire des images, pour aider à la saisie. */
  app.get('/api/reglages/modeles', async () => {
    try {
      const r = await fetch(`${reglages.lire().OPENROUTER_URL}/models`, { signal: AbortSignal.timeout(8000) });
      const { data } = await r.json() as { data: { id: string; architecture?: { input_modalities?: string[] } }[] };
      return data.filter((m) => m.architecture?.input_modalities?.includes('image') ?? true).map((m) => m.id).sort();
    } catch { return []; }
  });

  // --- Telegram
  const comptes = () => b.tous<{ id: number; nom: string; relie_le: string }>('SELECT chat_id id, nom, relie_le FROM telegram_compte ORDER BY relie_le');
  const etatTelegram = () => { const t = telegram(); return { actif: !!t, ...(t?.etat() ?? { etat: 'arrete' as const, bot: null }), comptes: comptes(), effacer: reglages.lire().TELEGRAM_DELETE_PHOTOS === 'yes' }; };
  app.get('/api/telegram', async () => etatTelegram());
  app.patch('/api/telegram', async (req) => { const { effacer } = valider(z.strictObject({ effacer: z.boolean() }), req.body); reglages.modifier({ TELEGRAM_DELETE_PHOTOS: effacer ? 'yes' : 'no' }); return etatTelegram(); });
  app.put('/api/telegram/jeton', async (req) => {
    const { jeton } = valider(z.strictObject({ jeton: z.string().trim() }), req.body), c = reglages.lire();
    if (jeton && !JETON_BOT.test(jeton)) throw new Refus(400, 'Ce n’est pas un jeton de bot. Il ressemble à 123456:ABC-DEF…');
    if (jeton.split(':')[0] !== (c.TELEGRAM_TOKEN ?? '').split(':')[0] && b.un('SELECT 1 FROM telegram_page')) throw new Refus(409, 'Des photos reçues par Telegram attendent encore « Terminé ». Finissez ou annulez ce dossier avant de changer de bot.');
    if (jeton) {
      const r = await fetch(`${c.TELEGRAM_URL}/bot${jeton}/getMe`, { signal: AbortSignal.timeout(10_000) }).catch(() => { throw new Refus(502, 'Telegram est injoignable depuis ce serveur.'); });
      if (r.status === 401 || r.status === 404) throw new Refus(400, 'Telegram ne reconnaît pas ce jeton.');
      if (!r.ok) throw new Refus(400, 'Telegram a répondu par une erreur {code}.', { code: r.status });
    }
    reglages.modifier({ TELEGRAM_TOKEN: jeton });
    await changerTelegram();
    return etatTelegram();
  });
  app.post('/api/telegram/lien', async () => {
    const t = telegram();
    if (!t) throw new Refus(409, 'Aucun bot n’est réglé : collez d’abord son jeton, page Telegram.');
    const l = t.lien();
    return { ...l, qr: await dessiner(l.lien) };
  });
  app.delete('/api/telegram/comptes/:id', async (req) => {
    const { id } = valider(Numero, req.params), t = telegram();
    if (!b.un('SELECT 1 FROM telegram_compte WHERE chat_id = ?', id)) throw new Refus(404, 'Compte inconnu.');
    if (t) await t.delier(id); else b.faire('DELETE FROM telegram_compte WHERE chat_id = ?', id);
    return comptes();
  });
};
