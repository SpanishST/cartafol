import type { Fichier, Langue } from './i18n.ts';
import de from './locales/de.ts';
import en from './locales/en.ts';
import es from './locales/es.ts';
import fr from './locales/fr.ts';
import gl from './locales/gl.ts';
import it from './locales/it.ts';

/** Toutes les langues, pour le serveur et l'app. Le web, lui, ne télécharge que la sienne : ne pas importer ce fichier depuis web/. */
export const FICHIERS: Record<Langue, Fichier> = { fr, en, es, gl, it, de };
