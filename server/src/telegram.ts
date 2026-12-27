import { randomBytes } from 'node:crypto';
import { setTimeout as attendre } from 'node:timers/promises';
import { comprendreCorrection } from '@cartafol/core/correction.ts';
import { ILLISIBLE, type Domaine } from '@cartafol/core/harness.ts';
import { reconnaitre } from '@cartafol/core/images.ts';
import { MoteurIndisponible, type Moteur } from '@cartafol/core/engine.ts';
import { choisirLangue, estLangue, langue, MENU_LANGUES } from '@cartafol/core/shared/i18n.ts';
import { basculerEspace, espacesValides } from '@cartafol/core/shared/spaces.ts';
import { jour } from '@cartafol/core/shared/text.ts';
import { Bot, GrammyError, HttpError, InputFile, type Context } from 'grammy';
import type { Base } from './database.ts';
import type { Config } from './config.ts';
import { espaceOuDefaut, espaces, maintenant } from './documents.ts';
import { enClair, enLangue, t, type Langue } from './i18n.ts';
import { Refus, type Operations } from './operations.ts';
import { chercher, extrait } from './search.ts';
import type { Stockage } from './storage.ts';
import type { File, Journal } from './tasks.ts';
import { bouton, boutonsEspaces, carte, clavierCorriger, clavierDocument, couper, enDocuments, enPages, gras, h, parLignes, question, range, type Clavier } from './telegram-messages.ts';

const RECU_MAX = 20 * 1024 * 1024, ENVOI_MAX = 50 * 1024 * 1024;
const LIEN_MS = 60 * 60_000;
/** Le menu du bot. Telegram n'accepte que des lettres sans accent : en français les commandes françaises, partout ailleurs les anglaises. Les deux marchent toujours. */
const commandes = () => ([['chercher', 'search', 'Retrouver un document'], ['ajouter', 'add', 'Envoyer un long dossier'], ['derniers', 'recent', 'Voir les derniers classés'], ['verifier', 'review', 'Répondre aux questions'], ['langue', 'language', 'Changer de langue'], ['aide', 'help', 'Comprendre le bot']] as const)
  .map(([fr, en, description]) => ({ command: langue() === 'fr' ? fr : en, description: t(description) }));
const aide = () => t('Envoyez-moi une photo, un album ou un PDF, je le range.\nPour retrouver un document, écrivez ce que vous cherchez.\nPour corriger, répondez à mon message, par exemple « range-le dans Logement ».\n\n/ajouter : envoyer un long dossier en plusieurs fois\n/derniers : revoir les derniers documents\n/verifier : répondre aux questions en attente\n/langue : changer de langue\n\nPour un texte en petits caractères, envoyez la photo comme fichier : elle garde toute sa netteté.');

type Lot = { chat_id: number; envoi_id: string; mode: 'auto' | 'dossier'; statut: number | null };
type Suivi = { envoi_id: string; chat_id: number; messages: string; compressee: number; statut: number | null; attente: string | null };

export const creerTelegram = (c: { b: Base; stockage: Stockage; moteur: Moteur; file: File; ops: Operations; config: Config & { TELEGRAM_TOKEN: string }; effacer: () => boolean; langue: () => Langue; journal: Journal }) => {
  const { b, stockage, moteur, file, ops, config, journal } = c;
  const bot = new Bot(config.TELEGRAM_TOKEN, { client: { apiRoot: config.TELEGRAM_URL } });
  let arrete = false;
  const langueDe = (chat: number): Langue => { const l = b.un<{ langue: string | null }>('SELECT langue FROM telegram_compte WHERE chat_id = ?', chat)?.langue; return estLangue(l) ? l : c.langue(); };
  /** Dans la langue de cette conversation. */
  const pour = <T>(chat: number, f: () => T): T => enLangue(langueDe(chat), f);
  const fin = new AbortController();
  let etat: 'connexion' | 'connecte' | 'injoignable' | 'refuse' = 'connexion';

  // Trop de messages d'un coup : Telegram dit combien de secondes attendre.
  // grammY réessaie sans rien dire quand le réseau manque : le journal doit le signaler, une fois par panne.
  let coupe = false;
  bot.api.config.use(async (suite, methode, corps, signal) => {
    for (let essai = 1; ; essai++) {
      const r = await suite(methode, corps, signal).catch((e: unknown) => {
        // Le message d'origine contient l'adresse, donc le jeton : ne garder que le code.
        if (!coupe && !arrete && !signal?.aborted) journal.warn({ code: (e instanceof HttpError && (e.error as { code?: string } | null)?.code) || 'inconnu' }, 'Telegram est injoignable, nouveaux essais en cours');
        coupe = true;
        etat = 'injoignable';
        throw e;
      });
      if (coupe) { coupe = false; etat = 'connecte'; journal.info({}, 'Telegram répond de nouveau'); }
      const pause = r.ok ? 0 : r.parameters?.retry_after ?? 0;
      if (r.ok || r.error_code !== 429 || pause > 60 || essai === 4 || arrete) return r;
      await attendre(pause * 1000);
    }
  });

  // Travaux longs : ils ne doivent pas bloquer la réception des photos suivantes.
  const enCours = new Set<Promise<void>>();
  const enFond = (f: () => Promise<unknown>, chat?: number) => {
    const p: Promise<void> = (async () => {
      try { await (chat === undefined ? f() : pour(chat, f)); } catch (e) {
        if (arrete) return;
        if (chat !== undefined) await bot.api.sendMessage(chat, h(pour(chat, () => excuse(e))), { parse_mode: 'HTML' }).catch(() => {});
        if (!(e instanceof Refus)) journal.warn({ raison: String(e) }, 'erreur telegram');
      }
    })().finally(() => enCours.delete(p));
    enCours.add(p);
  };
  const excuse = (e: unknown) => e instanceof Refus ? enClair(e) : e instanceof MoteurIndisponible ? t('Le modèle ne répond pas pour l’instant. Réessayez plus tard, ou utilisez les boutons.') : t('Je n’ai pas réussi. Réessayez, le détail est dans le journal du serveur.');

  // --- Messages
  const retenir = (chat: number, message: number, role: 'document' | 'decoupe' | 'recherche', cible: string | number) => b.faire('INSERT INTO telegram_message (chat_id, message_id, role, cible) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET role = excluded.role, cible = excluded.cible', chat, message, role, String(cible));
  const dire = async (chat: number, texte: string, o: { clavier?: Clavier; document?: number; repondreA?: number | undefined; discret?: boolean } = {}) => {
    const m = await bot.api.sendMessage(chat, texte, { parse_mode: 'HTML', disable_notification: o.discret ?? false,
      ...(o.clavier ? { reply_markup: { inline_keyboard: o.clavier } } : {}), ...(o.repondreA ? { reply_parameters: { message_id: o.repondreA, allow_sending_without_reply: true } } : {}) });
    if (o.document !== undefined) retenir(chat, m.message_id, 'document', o.document);
    return m.message_id;
  };
  const effacer = async (chat: number, ids: number[]) => { for (let i = 0; i < ids.length; i += 100) await bot.api.deleteMessages(chat, ids.slice(i, i + 100)).catch(() => {}); };

  const fiche = (id: number) => { const d = ops.document(id); return question(d) ?? { texte: carte(d), clavier: clavierDocument(d) }; };
  const resteAVerifier = (sauf = 0) => b.un<{ id: number }>("SELECT id FROM document WHERE etat = 'a_verifier' AND id <> ? ORDER BY id LIMIT 1", sauf)?.id;
  const montrer = (chat: number, id: number, o: { note?: string; repondreA?: number | undefined } = {}) => { const f = fiche(id); return dire(chat, f.texte + (o.note ? `\n\n${o.note}` : ''), { clavier: f.clavier, document: id, repondreA: o.repondreA }); };

  const envoyerPdf = async (chat: number, id: number) => {
    await bot.api.sendChatAction(chat, 'upload_document').catch(() => {});
    const { nom, contenu } = await ops.pdf(id), d = ops.document(id);
    if (contenu.length > ENVOI_MAX) throw new Refus(413, 'Ce PDF dépasse 50 Mo, la limite de Telegram. Ouvrez-le depuis Cartafol.');
    const m = await bot.api.sendDocument(chat, new InputFile(contenu, nom), { caption: carte(d), parse_mode: 'HTML', reply_markup: { inline_keyboard: clavierDocument(d, { pdf: false }) } });
    retenir(chat, m.message_id, 'document', id);
  };

  const liste = (lignes: { id: number; titre: string; detail: string; citation?: string }[]) => ({
    texte: lignes.map((l, i) => `${gras(`${i + 1}. ${couper(l.titre, 90)}`)}\n${h(l.detail)}${l.citation ? `\n<i>${h(t('« {citation} »', { citation: l.citation }))}</i>` : ''}`).join('\n\n'),
    clavier: parLignes(lignes.map((l, i) => bouton(t('Ouvrir {i}', { i: i + 1 }), `ouv:${l.id}`)), 3),
  });

  /** Cherche dans les espaces choisis, tous si aucun ne l'est. S'il y en a plusieurs, des boutons sous le résultat permettent de changer. */
  const resultat = async (q: string, demandes: number[]) => {
    const tous = espaces(b), choisis = espacesValides(demandes, tous.map((e) => e.id));
    const { resultats } = await chercher(b, moteur, q, { limite: 3, espaces: ops.filtreEspaces(choisis) });
    const filtres = tous.length > 1 ? parLignes([bouton(`${choisis.length ? '' : '✓ '}${t('Tous les espaces')}`, 'che:0'), ...boutonsEspaces(tous, choisis, 'che')], 3) : [];
    if (!resultats.length) return { choisis, texte: choisis.length ? h(t('Je n’ai rien trouvé dans {espaces}.', { espaces: tous.filter((e) => choisis.includes(e.id)).map((e) => e.nom).join(', ') })) : t('Je n’ai rien trouvé. Essayez avec d’autres mots.'), clavier: filtres };
    const l = liste(resultats.map((r) => { const d = ops.document(r.document); return { id: d.id, titre: d.titre, detail: t('{domaine}, page {page}', { domaine: [d.domaine, d.espace].filter(Boolean).join(', '), page: r.page }), citation: extrait(r.extrait, q) }; }));
    return { choisis, texte: l.texte, clavier: [...l.clavier, ...filtres] };
  };
  const noterRecherche = (chat: number, message: number, q: string, choisis: number[]) => retenir(chat, message, 'recherche', JSON.stringify({ q, choisis }));
  const rechercheDe = (chat: number, message: number) => { const n = b.un<{ cible: string }>("SELECT cible FROM telegram_message WHERE chat_id = ? AND message_id = ? AND role = 'recherche'", chat, message)?.cible; return n ? JSON.parse(n) as { q: string; choisis: number[] } : null; };
  const rechercher = async (chat: number, demande: string) => {
    await bot.api.sendChatAction(chat, 'typing').catch(() => {});
    const q = demande.slice(0, 500), r = await resultat(q, []);
    noterRecherche(chat, await dire(chat, r.texte, { clavier: r.clavier }), q, r.choisis);
  };
  const derniers = async (chat: number) => {
    const ids = b.tous<{ id: number }>("SELECT id FROM document WHERE etat <> 'en_cours' ORDER BY id DESC LIMIT 5");
    if (!ids.length) { await dire(chat, t('Aucun document pour l’instant. Envoyez-moi une photo.')); return; }
    const l = liste(ids.map(({ id }) => { const d = ops.document(id); return { id, titre: d.titre, detail: [d.domaine, d.espace, d.emetteur, d.date && jour(d.date), d.etat === 'a_verifier' && t('à vérifier')].filter(Boolean).join(', ') }; }));
    await dire(chat, l.texte, { clavier: l.clavier });
  };
  const verifier = async (chat: number, sauf = 0) => { const id = resteAVerifier(sauf); if (id) await montrer(chat, id); else await dire(chat, t('Rien à vérifier.')); };

  const domaines = () => b.tous<Domaine & { id: number }>('SELECT id, nom, description FROM domaine ORDER BY ordre, id');
  const corrigerParEcrit = async (chat: number, id: number, phrase: string) => {
    const tous = domaines(), direct = tous.find((d) => d.nom.toLowerCase() === phrase.trim().toLowerCase());
    const espace = direct ? undefined : espaces(b).find((e) => e.nom.toLowerCase() === phrase.trim().toLowerCase().replace(/^(espace|space) /, ''));
    if (!direct && !espace) await bot.api.sendChatAction(chat, 'typing').catch(() => {});
    const p = direct ? { domaine: direct.nom } : espace ? { espace: espace.id } : await comprendreCorrection(moteur, ops.document(id), phrase.slice(0, 500), tous);
    if (!p) { await dire(chat, t('Je n’ai pas compris la correction. Écrivez par exemple « la date est le 12 mars 2026 » ou « range-le dans Logement ».')); return; }
    const [correction] = ops.corriger(id, p);
    const f = fiche(id);
    await dire(chat, `${correction ? t('C’est corrigé.') : t('C’était déjà le cas.')}\n\n${f.texte}`, { document: id, clavier: [...(correction ? [[bouton(t('Annuler cette correction'), `und:${correction}`)]] : []), ...f.clavier] });
  };

  // --- Réception des pages
  const minuteries = new Map<number, NodeJS.Timeout>();
  const stopper = (chat: number) => { clearTimeout(minuteries.get(chat)); minuteries.delete(chat); };
  const lotDe = (chat: number) => b.un<Lot>('SELECT * FROM telegram_lot WHERE chat_id = ?', chat);
  const pagesDuLot = (chat: number) => b.tous<{ message_id: number; nom: string; chemin: string; compressee: number }>('SELECT * FROM telegram_page WHERE chat_id = ? ORDER BY message_id', chat);
  const ouvrirLot = (chat: number, mode: Lot['mode']) => b.faire("INSERT INTO telegram_lot (chat_id, envoi_id, mode) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET mode = CASE WHEN mode = 'dossier' THEN mode ELSE excluded.mode END", chat, crypto.randomUUID(), mode);
  const fermerLot = async (chat: number) => { const chemins = pagesDuLot(chat).map((p) => p.chemin); b.faire('DELETE FROM telegram_lot WHERE chat_id = ?', chat); for (const x of chemins) await stockage.supprimer(x); };

  /** Retire les pages traitées. Une photo arrivée entre-temps reste, dans un nouveau lot. */
  const terminerLot = async (chat: number, pages: { message_id: number; chemin: string }[]) => {
    b.transaction(() => {
      for (const p of pages) b.faire('DELETE FROM telegram_page WHERE chat_id = ? AND message_id = ?', chat, p.message_id);
      if (b.un('SELECT 1 FROM telegram_page WHERE chat_id = ?', chat)) b.faire("UPDATE telegram_lot SET envoi_id = ?, mode = 'auto', statut = NULL WHERE chat_id = ?", crypto.randomUUID(), chat);
      else b.faire('DELETE FROM telegram_lot WHERE chat_id = ?', chat);
    });
    for (const p of pages) await stockage.supprimer(p.chemin);
  };

  /** L'espace où iront les pages : le dernier choisi dans cette conversation. */
  const espaceDe = (chat: number) => espaceOuDefaut(b, b.un<{ espace_id: number | null }>('SELECT espace_id FROM telegram_compte WHERE chat_id = ?', chat)?.espace_id);
  /** Ce que dit le compteur, et ses boutons. S'il y a plusieurs espaces, celui de l'envoi se voit et se change ici. */
  const compteur = (chat: number, lot: Lot) => {
    const n = pagesDuLot(chat).length, auto = lot.mode === 'auto', tous = espaces(b), choisi = espaceDe(chat);
    const suite = auto ? t('Une autre page ? Envoyez-la. Sinon, touchez « Terminé ».') : t('Envoyez la suite, puis touchez « Terminé ».');
    const vers = tous.length > 1 ? `\n${t('Espace : {espace}', { espace: gras(tous.find((e) => e.id === choisi)!.nom) })}` : '';
    const texte = (n ? `${gras(t('{n} fichier reçu|{n} fichiers reçus', { n }))}\n${suite}` : t('Envoyez vos pages, en plusieurs fois si besoin. Je les lis quand vous touchez « Terminé ».')) + vers;
    const clavier: Clavier = auto ? [[bouton(t('Ajouter une page'), 'lot:plus'), bouton(t('Terminé'), 'lot:fin')], [bouton(t('Tout annuler'), 'lot:non')]] : [...(n ? [[bouton(t('Terminé'), 'lot:fin')], [bouton(t('Retirer le dernier'), 'lot:moins'), bouton(t('Tout annuler'), 'lot:non')]] : [[bouton(t('Annuler'), 'lot:non')]])];
    return { texte, clavier: [...(tous.length > 1 ? parLignes(boutonsEspaces(tous, [choisi], 'lot:esp'), 2) : []), ...clavier] };
  };
  /** Le compteur reste en bas de la conversation. Rien n'est lu avant « Terminé ». */
  const compter = async (chat: number) => {
    const lot = lotDe(chat);
    if (!lot || (lot.mode === 'auto' && !pagesDuLot(chat).length)) return;
    const { texte, clavier } = compteur(chat, lot), m = await dire(chat, texte, { discret: true, clavier });
    // Le lot a pu partir pendant l'envoi de ce message : il n'a plus rien à proposer.
    const garde = b.faire('UPDATE telegram_lot SET statut = ? WHERE chat_id = ? AND envoi_id = ?', m, chat, lot.envoi_id).changes;
    await effacer(chat, [...(lot.statut ? [lot.statut] : []), ...(garde ? [] : [m])]);
  };
  const armer = (chat: number, secondes: number, f: (chat: number) => Promise<void>) => {
    stopper(chat);
    minuteries.set(chat, setTimeout(() => { minuteries.delete(chat); enFond(() => f(chat), chat); }, secondes * 1000));
  };
  /** Sans ce message, les photos resteraient en attente sans que personne le sache : insister si le réseau manque. */
  const demander = async (chat: number) => {
    try { await compter(chat); } catch (e) { if (e instanceof GrammyError) throw e; if (!arrete && !minuteries.has(chat)) armer(chat, 30, demander); }
  };
  /** Après un court silence, demande s'il y a une autre page. Des PDF seuls sont complets : ils sont lus aussitôt, sauf s'il faut choisir un espace. */
  const programmer = (chat: number) => {
    stopper(chat);
    const lot = lotDe(chat);
    if (!lot || arrete) return;
    const complet = lot.mode === 'auto' && espaces(b).length === 1 && pagesDuLot(chat).every((p) => p.chemin.endsWith('.pdf'));
    armer(chat, complet ? config.TELEGRAM_WAIT_SECONDS : Math.min(1, config.TELEGRAM_WAIT_SECONDS), complet ? lancer : demander);
  };

  const lancements = new Set<number>();
  const lancer = async (chat: number) => {
    if (lancements.has(chat)) return; // « Terminé » touché deux fois
    lancements.add(chat);
    try { await lire(chat); } finally { lancements.delete(chat); }
    if (lotDe(chat)) programmer(chat);
  };
  const lire = async (chat: number) => {
    stopper(chat);
    const lot = lotDe(chat), pages = pagesDuLot(chat);
    if (!lot || !pages.length) return;
    const reception = ops.recevoir(), refuses: string[] = [];
    try {
      for (const p of pages) try { await reception.ajouter(p.nom, await stockage.lire(p.chemin)); } catch (e) { if (!(e instanceof Refus)) throw e; refuses.push(enClair(e)); }
      for (const r of refuses) await dire(chat, h(r));
      if (refuses.length === pages.length) { await terminerLot(chat, pages); return; }
      const r = reception.terminer(lot.envoi_id, null, espaceDe(chat));
      if (r.envoi) {
        const deja = r.doublons.length ? ` ${t('{n} fichier déjà connu, ignoré.|{n} fichiers déjà connus, ignorés.', { n: r.doublons.length })}` : '';
        const n = pages.length - refuses.length - r.doublons.length;
        const m = await dire(chat, t('Je lis votre document…|Je lis vos {n} fichiers…', { n: Math.max(n, 1) }) + deja, { discret: true }).catch(() => null);
        // Le suivi est noté avant de fermer le lot : après une coupure, le lot repart et retrouve le même envoi.
        b.faire('INSERT OR IGNORE INTO telegram_envoi (envoi_id, chat_id, messages, compressee, statut) VALUES (?, ?, ?, ?, ?)', r.envoi, chat, JSON.stringify(pages.map((p) => p.message_id)), Number(pages.some((p) => p.compressee)), m);
      }
      await terminerLot(chat, pages);
      if (lot.statut) await effacer(chat, [lot.statut]);
      if (r.envoi) annoncer();
      else await dejaRecu(chat, [...new Set(r.doublons.map((d) => d.envoi).filter((x) => x !== null))]);
    } finally { await reception.nettoyer(); }
  };
  const dejaRecu = async (chat: number, envois: string[]) => {
    for (const id of envois) {
      const e = ops.etatEnvoi(id);
      if (e.etat !== 'termine') { await dire(chat, e.etat === 'echec' ? h(t('Je l’ai déjà reçu, mais je n’ai pas pu le lire : {erreur}', { erreur: e.erreur! })) : t('Je l’ai déjà reçu, la lecture est en cours.'), e.etat === 'echec' ? { clavier: clavierEchec(id) } : {}); continue; }
      await dire(chat, t('Je l’ai déjà.'));
      for (const d of e.documents.slice(0, 3)) await montrer(chat, d.id);
    }
  };
  const clavierEchec = (id: string): Clavier => [[bouton(t('Réessayer'), `env:${id}:re`), bouton(t('Supprimer'), `env:${id}:sup`)]];

  const telecharger = async (fichier: string): Promise<Buffer> => {
    for (let essai = 1; ; essai++) {
      try {
        const { file_path } = await bot.api.getFile(fichier);
        const r = await fetch(`${config.TELEGRAM_URL}/file/bot${config.TELEGRAM_TOKEN}/${file_path}`, { signal: AbortSignal.timeout(60_000) });
        if (!r.ok) throw new Error(`téléchargement refusé, code ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
      } catch (e) { if (essai === 3 || arrete) throw e; await attendre(1000 * essai); }
    }
  };

  // --- Résultats à annoncer
  const annoncerUn = async (s: Suivi) => {
    const e = ops.etatEnvoi(s.envoi_id), chat = s.chat_id;
    if (e.etat === 'en_cours') {
      if (e.attente && e.attente !== s.attente && s.statut) {
        b.faire('UPDATE telegram_envoi SET attente = ? WHERE envoi_id = ?', e.attente, s.envoi_id);
        await bot.api.editMessageText(chat, s.statut, h(t('C’est bien reçu et gardé. La lecture attend et reprendra toute seule : {raison}', { raison: couper(e.attente, 300) })), { parse_mode: 'HTML' }).catch(() => {});
      }
      return;
    }
    const messages = JSON.parse(s.messages) as number[];
    const efface = c.effacer() && e.etat === 'termine', repondreA = efface ? undefined : messages[0];
    if (e.etat === 'echec') await dire(chat, `${gras(t('Je n’ai pas pu lire cet envoi.'))}\n${h(couper(e.erreur!, 300))}`, { clavier: clavierEchec(e.id), repondreA });
    else {
      const flou = s.compressee && e.documents.some((d) => ops.document(d.id).contenu.some((p) => ILLISIBLE.test(p.contenu)));
      const note = flou ? t('Des passages sont illisibles. Pour plus de netteté, renvoyez la photo comme fichier.') : '';
      if (e.documents.length === 1) await montrer(chat, e.documents[0]!.id, { note, repondreA });
      else {
        const montres = e.documents.slice(0, 20), l = parLignes(montres.map((d, i) => bouton(t('Voir le {i}', { i: i + 1 }), `ouv:${d.id}`)), 3);
        const lignes = montres.map((d, i) => `${i + 1}. ${t('{titre}, {pages}, dans {domaine}', { titre: h(couper(d.titre, 90)), pages: enPages(d.pages), domaine: gras(d.domaine ?? '') })}${d.etat === 'a_verifier' ? `, ${t('à vérifier')}` : ''}`);
        if (e.documents.length > 20) lignes.push(t('et {n} autre|et {n} autres', { n: e.documents.length - 20 }));
        await dire(chat, `${gras(t('{documents} trouvés dans vos {pages}', { documents: enDocuments(e.documents.length), pages: enPages(e.pages) }))}\n${lignes.join('\n')}${note ? `\n\n${note}` : ''}`,
          { repondreA, clavier: [...l, ...(e.documents.some((d) => d.etat === 'a_verifier') ? [[bouton(t('Répondre aux questions'), 'sui:0')]] : []), [bouton(t('Mal séparés ?'), `sep:${montres[0]!.id}`)]] });
      }
    }
    b.faire("UPDATE telegram_envoi SET annonce = 1, attente = NULL, statut = NULL, messages = CASE WHEN ? THEN '[]' ELSE messages END WHERE envoi_id = ?", Number(efface), s.envoi_id);
    await effacer(chat, [...(s.statut ? [s.statut] : []), ...(efface ? messages : [])]);
  };
  let annonce = false, encore = false, rappel: NodeJS.Timeout | undefined;
  /** Un seul passage à la fois. Ce qui n'a pas pu partir est retenté plus tard. */
  const annoncer = () => {
    if (arrete) return;
    if (annonce) { encore = true; return; }
    annonce = true;
    enFond(async () => {
      let rate = false;
      do {
        encore = false;
        for (const s of b.tous<Suivi>('SELECT * FROM telegram_envoi WHERE annonce = 0')) {
          if (arrete) break;
          try { await pour(s.chat_id, () => annoncerUn(s)); } catch (e) {
            // Compte bloqué ou conversation supprimée : inutile d'insister.
            if (e instanceof GrammyError && [400, 403].includes(e.error_code)) b.faire('UPDATE telegram_envoi SET annonce = 1 WHERE envoi_id = ?', s.envoi_id); else rate = true;
            journal.warn({ envoi: s.envoi_id, raison: String(e) }, 'annonce telegram impossible');
          }
        }
      } while (encore && !arrete);
      annonce = false;
      clearTimeout(rappel);
      if (rate && !arrete) rappel = setTimeout(annoncer, 30_000);
    });
  };
  /** Le résultat d'une nouvelle lecture sera annoncé dans cette conversation. */
  const suivre = async (chat: number, envoi: string, texte: string) => {
    const m = await dire(chat, texte, { discret: true }).catch(() => null);
    b.faire('INSERT INTO telegram_envoi (envoi_id, chat_id, statut) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET chat_id = excluded.chat_id, statut = excluded.statut, annonce = 0, attente = NULL', envoi, chat, m);
    annoncer();
  };
  const recouper = async (chat: number, envoi: string, coupes: number[]) => { ops.recouper(envoi, coupes); await suivre(chat, envoi, t('Je reclasse ces pages…')); };

  // --- Liaison
  const liens = new Map<string, number>();
  const creerLien = () => {
    for (const [code, fin] of liens) if (fin < Date.now()) liens.delete(code);
    const code = randomBytes(16).toString('base64url');
    liens.set(code, Date.now() + LIEN_MS);
    return { lien: `https://t.me/${bot.botInfo.username}?start=${code}`, expire: new Date(Date.now() + LIEN_MS).toISOString() };
  };
  const menu = (chat: number) => bot.api.setMyCommands(pour(chat, commandes), { scope: { type: 'chat', chat_id: chat } }).catch(() => {});

  // --- Filtre : rien ne passe pour un groupe ou un compte inconnu, pas même une réponse.
  bot.use(async (ctx, suite) => {
    if (ctx.chat?.type !== 'private' || ctx.from?.id !== ctx.chat.id) return;
    const chat = ctx.chat.id;
    const code = /^\/start (\S+)$/.exec(ctx.message?.text ?? '')?.[1];
    if (code && (liens.get(code) ?? 0) > Date.now()) {
      liens.delete(code);
      b.faire('INSERT INTO telegram_compte (chat_id, nom, relie_le, langue) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET nom = excluded.nom', chat, [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' '), maintenant(), choisirLangue(ctx.from.language_code));
      journal.info({ compte: chat }, 'compte telegram relié');
      await menu(chat);
      await pour(chat, () => dire(chat, `${gras(t('Votre compte est relié.'))}\n${h(aide())}`));
      return;
    }
    if (b.un('SELECT 1 FROM telegram_compte WHERE chat_id = ?', chat)) await pour(chat, suite);
  });

  // --- Photos et fichiers
  bot.on(['message:photo', 'message:document'], async (ctx) => {
    const chat = ctx.chat.id, photo = ctx.message.photo?.at(-1), doc = ctx.message.document, f = photo ?? doc!;
    if ((f.file_size ?? 0) > RECU_MAX) { await dire(chat, t('Ce fichier dépasse 20 Mo, la limite de Telegram pour les bots. Envoyez-le en plusieurs parties.'), { repondreA: ctx.msgId }); return; }
    stopper(chat);
    try {
      const contenu = await telecharger(f.file_id);
      const nom = doc?.file_name ?? `photo-${ctx.msgId}.jpg`, format = reconnaitre(contenu);
      if (!format) { await dire(chat, h(t('{nom} : format non pris en charge. Utilisez JPEG, PNG, WebP ou PDF.', { nom })), { repondreA: ctx.msgId }); return; }
      const chemin = `inbox/${chat}-${ctx.msgId}.${format}`;
      await stockage.ecrire(chemin, contenu);
      b.transaction(() => {
        ouvrirLot(chat, 'auto');
        b.faire('INSERT OR REPLACE INTO telegram_page (chat_id, message_id, nom, chemin, compressee) VALUES (?, ?, ?, ?, ?)', chat, ctx.msgId, nom, chemin, Number(!!photo));
      });
    } catch (e) {
      journal.warn({ raison: String(e) }, 'fichier telegram non reçu');
      await dire(chat, t('Je n’ai pas pu récupérer ce fichier. Renvoyez-le.'), { repondreA: ctx.msgId });
    } finally { programmer(chat); }
  });

  // --- Commandes et texte
  bot.command(['start', 'aide', 'help'], (ctx) => dire(ctx.chat.id, h(aide())));
  bot.command(['langue', 'language'], (ctx) => dire(ctx.chat.id, h(t('Dans quelle langue dois-je vous répondre ?')), { clavier: Array.from({ length: Math.ceil(MENU_LANGUES.length / 3) }, (_, i) => MENU_LANGUES.slice(i * 3, i * 3 + 3).map((l) => bouton(l.nom, `lan:${l.code}`))) }));
  bot.command(['ajouter', 'add'], async (ctx) => { stopper(ctx.chat.id); ouvrirLot(ctx.chat.id, 'dossier'); await compter(ctx.chat.id); });
  bot.command(['chercher', 'search'], async (ctx) => { const q = ctx.match.trim(); if (q) enFond(() => rechercher(ctx.chat.id, q), ctx.chat.id); else await dire(ctx.chat.id, t('Écrivez simplement ce que vous cherchez, par exemple « garantie du lave-linge ».')); });
  bot.command(['derniers', 'recent'], (ctx) => derniers(ctx.chat.id));
  bot.command(['verifier', 'review'], (ctx) => verifier(ctx.chat.id));
  bot.on('message:text', async (ctx) => {
    const chat = ctx.chat.id, texte = ctx.message.text, cite = ctx.message.reply_to_message;
    if (texte.startsWith('/')) { await dire(chat, `${h(t('Je ne connais pas cette commande.'))}\n\n${h(aide())}`); return; }
    const lien = cite && b.un<{ role: string; cible: string }>('SELECT role, cible FROM telegram_message WHERE chat_id = ? AND message_id = ?', chat, cite.message_id);
    if (lien?.role === 'document') enFond(() => corrigerParEcrit(chat, Number(lien.cible), texte), chat);
    else if (lien?.role === 'decoupe') enFond(async () => {
      if (!/^\D*\d+(\D+\d+)*\D*$/.test(texte)) throw new Refus(400, 'Écrivez la première page de chaque document, par exemple « 1, 4 ».');
      await recouper(chat, lien.cible, texte.match(/\d+/g)!.map(Number).filter((n) => n > 0));
    }, chat);
    else enFond(() => rechercher(chat, texte), chat);
  });
  bot.on('message', (ctx) => dire(ctx.chat.id, t('Je sais lire les photos, les PDF et le texte. Envoyez-moi un document, ou écrivez ce que vous cherchez.')));

  // --- Boutons
  /** Remplace le contenu du message touché, qu'il s'agisse d'un texte ou d'un PDF légendé. */
  const remplacer = async (ctx: Context, texte: string, clavier: Clavier) => {
    const o = { parse_mode: 'HTML' as const, reply_markup: { inline_keyboard: clavier } };
    try { if (ctx.callbackQuery?.message && 'document' in ctx.callbackQuery.message) await ctx.editMessageCaption({ caption: texte, ...o }); else await ctx.editMessageText(texte, o); }
    catch (e) { if (!(e instanceof GrammyError && e.description.includes('not modified'))) throw e; }
  };
  const menuSeul = (ctx: Context, clavier: Clavier) => ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: clavier } });

  bot.on('callback_query:data', async (ctx) => {
    const chat = ctx.chat!.id, message = ctx.callbackQuery.message?.message_id, [action = '', x = '', y = '', ...z] = ctx.callbackQuery.data.split(':'), id = Number(x);
    const estPdf = !!ctx.callbackQuery.message && 'document' in ctx.callbackQuery.message;
    let avis: string | undefined;
    /** Après une réponse : la question suivante du même document, sinon sa carte. */
    const rafraichir = async (n = id, note = '') => {
      const f = fiche(n), suivant = ops.document(n).etat === 'classe' && resteAVerifier(n);
      if (message) retenir(chat, message, 'document', n);
      await remplacer(ctx, f.texte + note, [...(ops.document(n).etat === 'classe' && estPdf ? clavierDocument(ops.document(n), { pdf: false }) : f.clavier), ...(suivant ? [[bouton(t('Question suivante'), `sui:${n}`)]] : [])]);
    };
    const actions: Record<string, () => unknown> = {
      ouv: () => { ops.document(id); enFond(() => envoyerPdf(chat, id), chat); },
      cor: () => menuSeul(ctx, clavierCorriger(id, ops.etatEnvoi(ops.document(id).envoi).pages > 1)),
      ret: () => menuSeul(ctx, estPdf ? clavierDocument(ops.document(id), { pdf: false }) : fiche(id).clavier),
      dom: async () => {
        if (!y) return menuSeul(ctx, [...parLignes(domaines().filter((d) => d.nom !== ops.document(id).domaine).map((d) => bouton(d.nom, `dom:${id}:${d.id}`)), 2), [bouton(t('Annuler'), `ret:${id}`)]]);
        const d = domaines().find((k) => k.id === Number(y));
        if (!d) throw new Refus(404, 'Ce domaine n’existe plus.');
        ops.corriger(id, { domaine: d.nom });
        avis = t('Rangé dans {domaine}', { domaine: d.nom });
        await rafraichir();
      },
      esp: async () => {
        const d = ops.document(id);
        if (!y) return menuSeul(ctx, [...parLignes(boutonsEspaces(espaces(b).filter((e) => e.id !== d.espace_id), [], `esp:${id}`), 2), [bouton(t('Annuler'), `ret:${id}`)]]);
        ops.corriger(id, { espace: Number(y) });
        const n = ops.document(id);
        avis = range(n.domaine ?? '', n.espace);
        await rafraichir();
      },
      che: async () => {
        const note = rechercheDe(chat, message ?? 0);
        if (!note) { avis = t('Refaites cette recherche, je l’ai oubliée.'); return; }
        const { q, choisis } = note, tous = espaces(b).map((e) => e.id);
        const voulus = id && tous.includes(id) ? basculerEspace(espacesValides(choisis, tous), id, tous) : [];
        // Noté avant de chercher : deux boutons touchés vite s'ajoutent.
        noterRecherche(chat, message!, q, voulus);
        enFond(async () => {
          const r = await resultat(q, voulus);
          if (rechercheDe(chat, message!)?.choisis.join() === voulus.join()) await remplacer(ctx, r.texte, r.clavier);
        }, chat);
      },
      ecr: async () => {
        const d = ops.document(id);
        const m = await bot.api.sendMessage(chat, `${gras(couper(d.titre, 120))}\n${h(t('Que faut-il corriger ? Par exemple « la date est le 12 mars 2026 », « l’émetteur est Garage Perrin » ou « range-le dans Logement ».'))}`, { parse_mode: 'HTML', reply_markup: { force_reply: true, input_field_placeholder: t('Votre correction') } });
        retenir(chat, m.message_id, 'document', id);
      },
      sep: async () => {
        const envoi = ops.document(id).envoi, { pages, documents } = ops.etatEnvoi(envoi);
        const m = await dire(chat, `${gras(t('Cet envoi compte {pages}, en {documents}.', { pages: enPages(pages), documents: enDocuments(documents.length) }))}\n${h(t('Répondez à ce message avec la première page de chaque document, par exemple « 1, 4 ». Vos corrections sur ces documents seront à refaire.'))}`,
          { clavier: [...(documents.length > 1 ? [[bouton(t('Un seul document'), `cut:${envoi}:un`)]] : []), ...(documents.length < pages ? [[bouton(t('Un document par page'), `cut:${envoi}:page`)]] : [])] });
        retenir(chat, m, 'decoupe', envoi);
      },
      cut: async () => { const n = ops.etatEnvoi(x).pages; await recouper(chat, x, y === 'un' ? [] : Array.from({ length: n }, (_, i) => i + 1)); if (message) await effacer(chat, [message]); },
      sup: async () => {
        if (y !== 'oui') return menuSeul(ctx, [[bouton(t('Supprimer pour de bon'), `sup:${id}:oui`)], [bouton(t('Annuler'), `ret:${id}`)]]);
        const { titre } = ops.document(id);
        await ops.supprimer(id);
        await remplacer(ctx, h(t('Supprimé : {titre}', { titre: couper(titre, 120) })), []);
      },
      und: async () => { const n = ops.annuler(id); avis = t('Correction annulée'); await rafraichir(n); },
      dat: () => { ops.corriger(id, { date: y || null }); return rafraichir(); },
      emi: () => { ops.corriger(id, { emetteur: '' }); return rafraichir(); },
      cha: () => { const c = ops.document(id).champs.find((k) => k.id === Number(y)); if (!c) throw new Refus(404, 'Ce champ n’existe plus.'); ops.corriger(id, { champs: [{ id: c.id, valeur: z[0] ?? c.valeur }] }); return rafraichir(); },
      ver: () => { ops.corriger(id, { verifie: true }); return rafraichir(); },
      rec: async () => { const { envoi } = ops.document(id); ops.reclasser(id); await suivre(chat, envoi, t('Je réessaie…')); if (message) await effacer(chat, [message]); },
      sui: () => verifier(chat, id),
      env: async () => {
        if (y === 're') { ops.relancerEnvoi(x); await suivre(chat, x, t('Je réessaie…')); if (message) await effacer(chat, [message]); }
        else { await ops.supprimerEnvoi(x); await remplacer(ctx, t('Envoi supprimé.'), []); }
      },
      lan: async () => {
        if (!estLangue(x)) return;
        b.faire('UPDATE telegram_compte SET langue = ? WHERE chat_id = ?', x, chat);
        await menu(chat);
        await pour(chat, () => remplacer(ctx, h(aide()), []));
      },
      lot: async () => {
        const lot = lotDe(chat);
        if (!lot) { avis = t('Ce dossier est déjà parti.'); return; }
        if (x === 'fin') enFond(() => lancer(chat), chat);
        else if (x === 'plus') { stopper(chat); ouvrirLot(chat, 'dossier'); await compter(chat); }
        else if (x === 'esp') {
          if (!espaces(b).some((e) => e.id === Number(y))) throw new Refus(404, 'Cet espace n’existe plus.');
          b.faire('UPDATE telegram_compte SET espace_id = ? WHERE chat_id = ?', Number(y), chat);
          const { texte, clavier } = compteur(chat, lot);
          await remplacer(ctx, texte, clavier);
        }
        else if (x === 'moins') { const p = pagesDuLot(chat).at(-1); if (p) { b.faire('DELETE FROM telegram_page WHERE chat_id = ? AND message_id = ?', chat, p.message_id); await stockage.supprimer(p.chemin); } await compter(chat); }
        else { stopper(chat); await fermerLot(chat); await remplacer(ctx, t('Dossier annulé, rien n’a été gardé.'), []); }
      },
    };
    try { await actions[action]?.(); } catch (e) {
      avis = couper(excuse(e), 190);
      if (!(e instanceof Refus)) journal.warn({ raison: String(e), action }, 'bouton telegram');
    }
    await ctx.answerCallbackQuery(avis ? { text: avis } : {}).catch(() => {});
  });

  bot.catch(({ error }) => { if (!arrete) journal.warn({ raison: String(error) }, 'erreur telegram'); });

  /** Se connecte et reste à l'écoute. Une panne de réseau ou un ancien serveur encore allumé ne l'arrêtent pas. */
  const ecouter = async (pret: () => void) => {
    while (!arrete) {
      try {
        await bot.init(fin.signal as Parameters<typeof bot.init>[0]);
        if (arrete) return;
        etat = 'connecte';
        journal.info({ bot: bot.botInfo.username }, 'connecté à Telegram');
        pret();
        for (const { chat_id } of b.tous<{ chat_id: number }>('SELECT chat_id FROM telegram_compte')) await menu(chat_id);
        for (const l of b.tous<Lot>('SELECT * FROM telegram_lot WHERE statut IS NULL')) programmer(l.chat_id);
        annoncer();
        await bot.start({ allowed_updates: ['message', 'callback_query'] });
      } catch (e) {
        if (arrete) return;
        if (e instanceof GrammyError && [401, 404].includes(e.error_code)) { etat = 'refuse'; journal.warn({}, 'Telegram refuse le jeton : vérifiez-le. Le bot est arrêté, le reste fonctionne.'); return; }
        journal.warn({ raison: String(e) }, 'Telegram ne répond pas, nouvel essai dans 10 s');
        await attendre(10_000, undefined, { ref: false });
      }
    }
  };

  let boucle: Promise<void> | undefined;
  return {
    /** `relier` reçoit un lien au premier démarrage, quand aucun compte n'est relié. */
    demarrer(relier: (lien: string) => void) {
      file.ecouter(annoncer);
      let dit = false;
      boucle = ecouter(() => { if (!dit && !b.un('SELECT 1 FROM telegram_compte')) relier(creerLien().lien); dit = true; });
    },
    etat: () => ({ etat, bot: bot.isInited() ? bot.botInfo.username : null }),
    lien() { if (!bot.isInited()) throw new Refus(503, 'Le bot n’est pas connecté à Telegram, voir le journal du serveur.'); return creerLien(); },
    async delier(chat: number) { stopper(chat); await fermerLot(chat); b.faire('DELETE FROM telegram_compte WHERE chat_id = ?', chat); await bot.api.deleteMyCommands({ scope: { type: 'chat', chat_id: chat } }).catch(() => {}); },
    async arreter() {
      arrete = true;
      fin.abort();
      for (const chat of minuteries.keys()) stopper(chat);
      clearTimeout(rappel);
      const delai = attendre(5000, undefined, { ref: false });
      if (bot.isRunning()) await Promise.race([bot.stop().catch(() => {}), delai]);
      await Promise.race([Promise.allSettled([...enCours]), delai]);
      await Promise.race([boucle, delai]);
    },
  };
};
export type Telegram = ReturnType<typeof creerTelegram>;
