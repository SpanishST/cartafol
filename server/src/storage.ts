import fs from 'node:fs/promises';
import path from 'node:path';

/** Fichiers rangés sous le dossier de données. La base ne contient que des chemins relatifs. */
export const creerStockage = (racine: string) => {
  const absolu = (relatif: string) => {
    const p = path.resolve(racine, relatif);
    if (!p.startsWith(path.resolve(racine) + path.sep)) throw new Error('Chemin hors du dossier de données.');
    return p;
  };
  /** Une opération à la fois par fichier : deux envois du même papier peuvent arriver ensemble. */
  const enCours = new Map<string, Promise<unknown>>();
  const chacunSonTour = <T>(cible: string, faire: () => Promise<T>): Promise<T> => {
    const p = (enCours.get(cible) ?? Promise.resolve()).then(faire, faire), fini = () => { if (enCours.get(cible) === p) enCours.delete(cible); };
    enCours.set(cible, p);
    p.then(fini, fini);
    return p;
  };
  /** Windows refuse un instant de remplacer un fichier qu'un autre programme lit, l'antivirus par exemple. */
  const renommer = async (de: string, vers: string) => {
    for (let essai = 1; ; essai++) {
      try { return await fs.rename(de, vers); }
      catch (e) { if (essai === 6 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e; await new Promise((ok) => setTimeout(ok, 20 * essai)); }
    }
  };
  return {
    absolu,
    lire: (relatif: string) => fs.readFile(absolu(relatif)),
    /** Écrit à côté, force l'écriture sur le disque, puis renomme : jamais de fichier à moitié écrit. */
    ecrire: (relatif: string, contenu: Buffer) => { const cible = absolu(relatif); return chacunSonTour(cible, async () => {
      const provisoire = `${cible}.${crypto.randomUUID()}.tmp`;
      await fs.mkdir(path.dirname(cible), { recursive: true });
      const f = await fs.open(provisoire, 'w');
      try {
        try { await f.writeFile(contenu); await f.sync(); } finally { await f.close(); }
        await renommer(provisoire, cible);
      } catch (e) { await fs.rm(provisoire, { force: true }).catch(() => {}); throw e; }
    }); },
    /** `si` est demandé au dernier moment : le fichier a pu redevenir utile pendant l'attente. */
    supprimer: (relatif: string, si: () => boolean = () => true) => { const cible = absolu(relatif); return chacunSonTour(cible, async () => { if (si()) await fs.rm(cible, { force: true }); }); },
  };
};
export type Stockage = ReturnType<typeof creerStockage>;
