import type { Fichier } from '../i18n.ts';

/** Les textes français sont écrits dans le code et servent de clés : ici, seulement les règles et le contenu de départ. */
export default {
  pluriel: (n) => (Math.abs(n) < 2 ? 0 : 1),
  montant: (n, signe) => `${n}\u00a0${signe}`,
  separateurDate: '/',
  jour: (date) => date.replace(/^1 /, '1er '),
  typo: (t) => t.replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»').replace(/ ([?!:;€$])/g, '\u00a0$1'),
  depart: {
    espace: 'Par défaut',
    domaines: [['Logement', 'Bail, énergie, eau, assurance habitation'], ['Santé', 'Ordonnances, remboursements, analyses'], ['Véhicule', 'Entretien, assurance auto, carte grise'],
      ['Banque', 'Relevés, crédits, épargne'], ['Impôts', 'Avis, déclarations, taxes'], ['Travail', 'Contrats, bulletins de paie'], ['Famille', 'État civil, école, garde'],
      ['Achats', "Factures d'achat, garanties, notices"], ['Autre', "Ce qui n'entre nulle part ailleurs"]],
  },
  redaction: { langue: 'français', illisible: '[illisible]', titre: "Facture d'électricité de mars", types: 'facture, contrat, courrier, relevé, attestation, etc.', cles: ['montant total', 'à payer avant le'] },
  textes: {},
} satisfies Fichier;
