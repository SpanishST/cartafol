// Petit client pour essayer le serveur avant l'arrivée du web et de Telegram.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { langue } from '@cartafol/core/shared/i18n.ts';
import { raison } from '@cartafol/core/shared/text.ts';
import { chargerEnv, lireConfig } from './config.ts';
import { enClair, enLangue, langueSysteme, t } from './i18n.ts';
import { montrerLien } from './link.ts';

type Doc = { id: number; titre: string; description: string; domaine: string | null; espace: string | null; emetteur: string | null; date: string | null; pages: number; etat: string; raisons: string[] };
type Champ = { cle: string; valeur: string; probleme: string | null };
type Envoi = { id: string | null; etat: string; erreur: string | null; attente: string | null; pages: number; pages_lues: number; documents: Doc[]; doublons?: { nom: string }[] };

chargerEnv();
const principal = async () => {
  const config = lireConfig();
  const base = `http://127.0.0.1:${config.PORT}`;
  const jeton = () => {
    if (config.CARTAFOL_TOKEN) return config.CARTAFOL_TOKEN;
    try { return fs.readFileSync(path.join(config.CARTAFOL_DATA, 'token.txt'), 'utf8').trim(); } catch { throw new Error(t('Jeton introuvable : lancez d’abord « npm start ».')); }
  };
  const api = async <T>(url: string, init: RequestInit = {}): Promise<T> => {
    const r = await fetch(base + url, { ...init, headers: { Authorization: `Bearer ${jeton()}`, 'Accept-Language': langue() } }).catch(() => { throw new Error(t('Le serveur ne répond pas sur {adresse}. Lancez « npm start » dans un autre terminal.', { adresse: base })); });
    if (r.status === 204) return undefined as T;
    const corps = await r.json() as T & { erreur?: string };
    if (!r.ok) throw new Error(corps.erreur ?? t('Erreur {code}', { code: r.status }));
    return corps;
  };
  const montrer = (d: Doc) => {
    console.log(`\n[${d.id}] ${d.titre}`);
    console.log(`    ${[d.domaine, d.espace, d.emetteur, d.date, t('{n} page|{n} pages', { n: d.pages })].filter(Boolean).join(' · ')}`);
    if (d.description) console.log(`    ${d.description}`);
    if (d.raisons.length) console.log(`    ${t('À vérifier : {raisons}', { raisons: d.raisons.map(raison).join(', ') })}`);
  };

  const [mot = '', ...suite] = process.argv.slice(2), args = suite.filter((a) => !a.startsWith('--space=')), voulu = suite.find((a) => a.startsWith('--space='))?.slice(8) ?? process.env.npm_config_space, ALIAS: Record<string, string> = { send: 'envoyer', search: 'chercher', show: 'voir', link: 'relier', accounts: 'comptes', unlink: 'delier', forget: 'oublier' }, commande = ALIAS[mot] ?? mot;
  /** Le numéro de l'espace demandé par « --space=Nom ». Sans « -- » devant, npm garde l'option pour lui et la met dans l'environnement. */
  const espace = async () => {
    if (voulu === undefined) return null;
    const tous = await api<{ id: number; nom: string }[]>('/api/espaces'), e = tous.find((x) => x.nom.toLowerCase() === voulu.toLowerCase());
    if (!e) throw new Error(t('Espace inconnu : {nom}. Vos espaces : {espaces}.', { nom: voulu, espaces: tous.map((x) => x.nom).join(', ') }));
    return String(e.id);
  };
  if (commande === 'envoyer' && args.length) {
    const f = new FormData(), dans = await espace();
    if (dans) f.append('espace', dans);
    // npm lance ce programme à la racine du projet : repartir du dossier de l'utilisateur.
    for (const a of args) { const p = path.resolve(process.env.INIT_CWD ?? '.', a); if (!fs.existsSync(p)) throw new Error(t('Fichier introuvable : {fichier}', { fichier: p })); f.append('fichiers', await fs.openAsBlob(p), path.basename(p)); }
    let e = await api<Envoi>('/api/envois', { method: 'POST', body: f });
    for (const d of e.doublons ?? []) console.log(t('Déjà enregistré : {nom}', { nom: d.nom }));
    const debut = Date.now();
    let dit = '';
    while (e.etat === 'en_cours') {
      const message = e.attente ? t('En attente : {raison}', { raison: e.attente }) : e.pages_lues < e.pages || !e.pages ? t('Lecture…') : t('Classement…');
      if (message !== dit) console.log(dit = message);
      if (e.attente) { console.log(t('L’envoi est gardé, le serveur réessaiera tout seul.')); break; }
      await attendre(500);
      e = await api<Envoi>(`/api/envois/${e.id}`);
    }
    if (e.etat === 'echec') throw new Error(t('Lecture impossible : {erreur}', { erreur: e.erreur ?? '' }));
    if (e.etat === 'termine') { e.documents.forEach(montrer); console.log(`\n${t('Terminé en {duree} s.', { duree: Math.round((Date.now() - debut) / 100) / 10 })}`); }
  } else if (commande === 'chercher' && args.length) {
    const r = await api<{ sens: boolean; resultats: { page: number; document: Doc }[] }>(`/api/recherche?${new URLSearchParams({ q: args.join(' '), espaces: await espace() ?? '' })}`);
    if (!r.sens) console.log(t('Recherche par mots seulement : le modèle de recherche ne répond pas.'));
    if (!r.resultats.length) console.log(t('Aucun document trouvé.'));
    for (const x of r.resultats) montrer(x.document);
  } else if (commande === 'voir' && args.length === 1) {
    const d = await api<Doc & { champs: Champ[]; contenu: { page: number; contenu: string }[] }>(`/api/documents/${encodeURIComponent(args[0]!)}`);
    montrer(d);
    for (const c of d.champs) console.log(`    ${c.probleme ? t('{champ} : {valeur} (à vérifier, {probleme})', { champ: c.cle, valeur: c.valeur, probleme: { m: c.probleme } }) : t('{champ} : {valeur}', { champ: c.cle, valeur: c.valeur })}`);
    for (const p of d.contenu) console.log(`\n--- page ${p.page} ---\n${p.contenu}`);
  } else if (commande === 'relier') {
    await montrerLien((await api<{ lien: string }>('/api/telegram/lien', { method: 'POST' })).lien);
  } else if (commande === 'comptes') {
    const { comptes } = await api<{ comptes: { id: number; nom: string }[] }>('/api/telegram');
    console.log(comptes.map((c) => `${c.id} : ${c.nom}`).join('\n') || t('Aucun compte Telegram relié.'));
  } else if (commande === 'delier' && args.length === 1) {
    await api(`/api/telegram/comptes/${encodeURIComponent(args[0]!)}`, { method: 'DELETE' });
    console.log(t('Compte retiré : le bot ne lui répond plus.'));
  } else if (commande === 'oublier') {
    await api('/api/compte', { method: 'DELETE' });
    console.log(t('Mot de passe effacé. Ouvrez l’interface pour en choisir un nouveau.'));
  } else { console.log(t('Commandes : envoyer <fichiers…> | chercher <mots…> | voir <numéro> | relier | comptes | delier <numéro> | oublier (le mot de passe). Option pour envoyer et chercher : --space=<espace>')); process.exitCode = 1; }
};
await enLangue(langueSysteme(), () => principal().catch((e: unknown) => { console.error(enClair(e)); process.exitCode = 1; }));
