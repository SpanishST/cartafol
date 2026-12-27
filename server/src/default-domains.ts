import type { Base } from './database.ts';
import type { Langue } from './i18n.ts';

/** Domaines de départ, dans le même ordre pour chaque langue. La base est créée en français. */
const DOMAINES: Record<Langue, [nom: string, description: string][]> = {
  fr: [['Logement', 'Bail, énergie, eau, assurance habitation'], ['Santé', 'Ordonnances, remboursements, analyses'], ['Véhicule', 'Entretien, assurance auto, carte grise'],
    ['Banque', 'Relevés, crédits, épargne'], ['Impôts', 'Avis, déclarations, taxes'], ['Travail', 'Contrats, bulletins de paie'], ['Famille', 'État civil, école, garde'],
    ['Achats', "Factures d'achat, garanties, notices"], ['Autre', "Ce qui n'entre nulle part ailleurs"]],
  en: [['Housing', 'Lease, energy, water, home insurance'], ['Health', 'Prescriptions, reimbursements, test results'], ['Vehicle', 'Servicing, car insurance, registration'],
    ['Bank', 'Statements, loans, savings'], ['Taxes', 'Notices, returns, duties'], ['Work', 'Contracts, payslips'], ['Family', 'Civil records, school, childcare'],
    ['Purchases', 'Receipts, warranties, manuals'], ['Other', 'Whatever fits nowhere else']],
};

/** Les corrections notées citent le domaine par son nom : elles suivent, pour pouvoir encore être annulées. */
export const renommerDomaine = (b: Base, id: number, nom: string, description: string) => {
  const avant = b.un<{ nom: string }>('SELECT nom FROM domaine WHERE id = ?', id)!.nom;
  b.faire('UPDATE domaine SET nom = ?, description = ? WHERE id = ?', nom, description, id);
  if (avant !== nom) for (const k of ['avant', 'apres']) b.faire(`UPDATE correction SET ${k} = ? WHERE champ = 'domaine' AND champ_id IS NULL AND ${k} = ?`, nom, avant);
};

const ESPACE: Record<Langue, string> = { fr: 'Par défaut', en: 'Default' };

/** Passe dans une autre langue les domaines et l'espace de départ que personne n'a modifiés. Les documents restent où ils sont. */
export const traduireDepart = (b: Base, vers: Langue) => b.transaction(() => {
  for (const l of Object.keys(DOMAINES) as Langue[]) if (l !== vers) DOMAINES[l].forEach(([nom, description], i) => {
    const d = b.un<{ id: number }>('SELECT id FROM domaine WHERE nom = ? AND description = ?', nom, description), [neuf, texte] = DOMAINES[vers][i]!;
    if (d && !b.un('SELECT 1 FROM domaine WHERE nom = ? AND id <> ?', neuf, d.id)) renommerDomaine(b, d.id, neuf, texte);
  });
  if (!b.un('SELECT 1 FROM espace WHERE nom = ?', ESPACE[vers])) b.faire(`UPDATE espace SET nom = ?1 WHERE protege = 1 AND nom IN (${Object.values(ESPACE).map((n) => `'${n}'`).join(', ')})`, ESPACE[vers]);
});
