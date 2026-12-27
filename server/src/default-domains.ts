import type { Base } from './database.ts';
import { CODES } from '@cartafol/core/shared/i18n.ts';
import { FICHIERS } from '@cartafol/core/shared/translations.ts';
import type { Langue } from './i18n.ts';

/** Les corrections notées citent le domaine par son nom : elles suivent, pour pouvoir encore être annulées. */
export const renommerDomaine = (b: Base, id: number, nom: string, description: string) => {
  const avant = b.un<{ nom: string }>('SELECT nom FROM domaine WHERE id = ?', id)!.nom;
  b.faire('UPDATE domaine SET nom = ?, description = ? WHERE id = ?', nom, description, id);
  if (avant !== nom) for (const k of ['avant', 'apres']) b.faire(`UPDATE correction SET ${k} = ? WHERE champ = 'domaine' AND champ_id IS NULL AND ${k} = ?`, nom, avant);
};

/** Passe dans une autre langue les domaines et l'espace de départ que personne n'a modifiés. Les documents restent où ils sont. */
export const traduireDepart = (b: Base, vers: Langue) => b.transaction(() => {
  const { domaines, espace } = FICHIERS[vers].depart, autres = CODES.filter((l) => l !== vers).map((l) => FICHIERS[l].depart);
  for (const autre of autres) autre.domaines.forEach(([nom, description], i) => {
    const d = b.un<{ id: number }>('SELECT id FROM domaine WHERE nom = ? AND description = ?', nom, description), [neuf, texte] = domaines[i]!;
    if (d && !b.un('SELECT 1 FROM domaine WHERE nom = ? AND id <> ?', neuf, d.id)) renommerDomaine(b, d.id, neuf, texte);
  });
  if (!b.un('SELECT 1 FROM espace WHERE nom = ?', espace)) b.faire('UPDATE espace SET nom = ? WHERE protege = 1 AND nom IN (SELECT value FROM json_each(?))', espace, JSON.stringify(autres.map((d) => d.espace)));
});
