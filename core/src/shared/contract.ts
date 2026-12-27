import type { Langue } from './i18n.ts';

/** Ce que l’API renvoie. Partagé par l’interface web et l’app, sans dépendance. */
export type Resume = { id: number; titre: string; description: string; type: string; domaine: string | null; /** Absent s'il n'y a qu'un espace. */ espace: string | null; espace_id: number; emetteur: string | null; date: string | null; etat: 'en_cours' | 'classe' | 'a_verifier'; raisons: string[]; pages: number; ajoute_le: string; envoi: string; premiere_page: number; montant: string | null };
export type Champ = { id: number; cle: string; nature: 'date' | 'montant' | 'reference' | 'autre'; valeur: string; page: number | null; citation: string | null; probleme: string | null };
export type Question = { sorte: 'classement' | 'date' | 'emetteur' | 'champ' | 'libre'; question: string; detail: string; champ: number | null; choix: { libelle: string; valeur: string }[] };
export type Fiche = Resume & { champs: Champ[]; contenu: { id: number; page: number; contenu: string; fichier: number; recadree: boolean }[]; question: Question | null; corrections?: number[] };
export type Modification = { titre?: string; description?: string; domaine?: string; espace?: number; emetteur?: string; date?: string | null; champs?: { id: number; valeur: string }[]; verifie?: true };
export type Envoi = { id: string | null; etat: 'en_cours' | 'termine' | 'echec' | 'doublon'; erreur: string | null; attente: string | null; pages: number; pages_lues: number; documents: Resume[]; noms: string[]; doublons?: { nom: string; envoi: string | null }[] };
export type Domaine = { id: number; nom: string; description: string; protege: number; documents: number };
export type Espace = { id: number; nom: string; protege: number; documents: number };
export type Candidat = Pick<Resume, 'id' | 'titre' | 'emetteur' | 'domaine' | 'premiere_page'>;
export type Reglages = { langue: Langue; url: string; cle: string | null; modele: string; modele_texte: string; raisonnement: 'none' | 'low' | 'medium' | 'high'; modele_recherche: string; /** Vide : le même service que pour lire les documents. */ url_recherche: string; cle_recherche: string | null; plafond: number; depense: number; index: { total: number; faits: number }; a_ressaisir: string[] };
export type Essai = { ok: false; erreur: string } | { ok: true; titre: string; domaine: string; montant_lu: boolean; date_lue: boolean; secondes: number; cout: number; erreur_recherche: string | null };
export type Telegram = { actif: boolean; etat: 'arrete' | 'connexion' | 'connecte' | 'injoignable' | 'refuse'; bot: string | null; comptes: { id: number; nom: string; relie_le: string }[]; effacer: boolean };
export type Session = { configure: boolean; connecte: boolean; /** Faux tant que personne n’a choisi la langue des fiches. */ langue_choisie: boolean };
export type Appareils = { appareils: { id: number; nom: string; relie_le: string; vu_le: string }[]; adresses: string[] };
/** Agent IA relié par MCP. */
export type Agent = { id: number; nom: string; modifier: boolean; cree_le: string; /** null tant qu'il ne s'est pas connecté. */ vu_le: string | null };
export type Trouve = { page: number; extrait: string; document: Resume };
