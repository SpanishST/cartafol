import fs from 'node:fs/promises';
import path from 'node:path';

/** Fichiers rangés sous le dossier de données. La base ne contient que des chemins relatifs. */
export const creerStockage = (racine: string) => {
  const absolu = (relatif: string) => {
    const p = path.resolve(racine, relatif);
    if (!p.startsWith(path.resolve(racine) + path.sep)) throw new Error('Chemin hors du dossier de données.');
    return p;
  };
  return {
    absolu,
    lire: (relatif: string) => fs.readFile(absolu(relatif)),
    /** Écrit à côté, force l'écriture sur le disque, puis renomme : jamais de fichier à moitié écrit. */
    async ecrire(relatif: string, contenu: Buffer) {
      const cible = absolu(relatif), provisoire = `${cible}.${crypto.randomUUID()}.tmp`;
      await fs.mkdir(path.dirname(cible), { recursive: true });
      const f = await fs.open(provisoire, 'w');
      try { await f.writeFile(contenu); await f.sync(); } finally { await f.close(); }
      await fs.rename(provisoire, cible);
    },
    supprimer: (relatif: string) => fs.rm(absolu(relatif), { force: true }),
  };
};
export type Stockage = ReturnType<typeof creerStockage>;
