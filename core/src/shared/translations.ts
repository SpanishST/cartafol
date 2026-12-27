import type { Fichier, Langue } from './i18n.ts';
import en from './locales/en.ts';
import fr from './locales/fr.ts';

/** Toutes les langues, pour le serveur et l'app. Le web, lui, ne télécharge que la sienne : ne pas importer ce fichier depuis web/. */
export const FICHIERS: Record<Langue, Fichier> = { fr, en };
