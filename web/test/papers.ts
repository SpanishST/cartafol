import { RIEN, type Moteur } from '@cartafol/core/engine.ts';
import type { Browser } from 'playwright-core';
import sharp from 'sharp';

/** Des papiers inventés. Le numéro de page est caché dans la couleur d'un coin : le faux modèle s'en sert pour « lire ». */
type Papier = { texte: string; debut: boolean };
export const PAPIERS: Record<number, Papier> = {
  1: { debut: true, texte: '# Électricité du Val\n\nFacture du 18 mars 2026, contrat 7741-203\n\n| Poste | Montant |\n|---|---|\n| Abonnement | 14,10 € |\n| Consommation, 312 kWh | 70,10 € |\n\n**Total à payer 84,20 €**\n\nÀ régler avant le 4 avril 2026' },
  2: { debut: false, texte: '## Détail de la consommation\n\nRelevé du 14 janvier : 20 114 kWh\n\nRelevé du 15 mars : 20 426 kWh' },
  3: { debut: true, texte: '# Maison Verdier\n\nCertificat de garantie du lave-linge, contrat n° 40-218\n\nAcheté le 9 janvier 2026\n\nPrix 449,00 €' },
  4: { debut: false, texte: '## Étendue de la garantie\n\nPièces et main-d’œuvre couvertes pendant 24 mois.' },
  5: { debut: true, texte: '# Docteur Anne Marchal\n\nLe [illisible] février 2026\n\nParacétamol 1 g, trois fois par jour pendant cinq jours' },
  6: { debut: true, texte: '# Agence des Tilleuls\n\nQuittance de loyer de mars 2026\n\nLoyer et charges : 712,00 €' },
  7: { debut: true, texte: '# Relevé de compte\n\nAu 31 mars 2026\n\nSolde créditeur 1 284,55 €' },
  8: { debut: true, texte: '# Garage Perrin\n\nFacture du 2 février 2026\n\nVidange et filtres, total 139,90 €' },
};
const champ = (cle: string, nature: 'date' | 'montant' | 'reference', valeur: string, citation: string) => ({ cle, nature, valeur, page: 1, citation });
const CLASSEMENTS: [RegExp, object][] = [
  [/Électricité du Val/, { titre: 'Facture d’électricité de mars', description: 'Consommation du 14 janvier au 15 mars, à régler avant le 4 avril.', type: 'facture', domaine: 'Logement', emetteur: 'Électricité du Val', date_document: '2026-03-18', dates_possibles: [], champs: [champ('montant total', 'montant', '84.20', 'Total à payer 84,20 €'), champ('à payer avant le', 'date', '2026-04-04', 'À régler avant le 4 avril 2026'), champ('numéro de contrat', 'reference', '7741-203', 'contrat 7741-203')] }],
  [/Verdier/, { titre: 'Garantie du lave-linge', description: 'Pièces et main-d’œuvre couvertes deux ans.', type: 'garantie', domaine: 'Achats', emetteur: 'Maison Verdier', date_document: '2026-01-09', dates_possibles: [], champs: [champ('prix', 'montant', '494.00', 'Prix 449,00 €')] }],
  [/Marchal/, { titre: 'Ordonnance de paracétamol', description: 'Traitement de cinq jours.', type: 'ordonnance', domaine: 'Santé', emetteur: 'Docteur Anne Marchal', date_document: '', dates_possibles: ['2026-02-11', '2026-02-17'], champs: [] }],
  [/Tilleuls/, { titre: 'Quittance de loyer de mars', description: 'Loyer et charges payés pour mars.', type: 'quittance', domaine: 'Logement', emetteur: 'Agence des Tilleuls', date_document: '2026-03-31', dates_possibles: [], champs: [champ('loyer et charges', 'montant', '712.00', 'Loyer et charges : 712,00 €')] }],
  [/Relevé de compte/, { titre: 'Relevé de compte de mars', description: 'Solde à la fin du mois.', type: 'relevé', domaine: 'Banque', emetteur: '', date_document: '2026-03-31', dates_possibles: [], champs: [champ('solde', 'montant', '1284.55', 'Solde créditeur 1 284,55 €')] }],
  [/Garage Perrin/, { titre: 'Révision de la voiture', description: 'Vidange et changement des filtres.', type: 'facture', domaine: 'Autre', emetteur: 'Garage Perrin', date_document: '2026-02-02', dates_possibles: [], champs: [champ('montant total', 'montant', '139.90', 'total 139,90 €')] }],
];

export const dessiner = async (nav: Browser): Promise<Record<number, Buffer>> => {
  const page = await nav.newPage({ viewport: { width: 900, height: 1240 } }), images: Record<number, Buffer> = {};
  for (const [n, { texte }] of Object.entries(PAPIERS)) {
    const html = texte.split('\n').filter((l) => l && !/^\|-/.test(l)).map((l) => (l.startsWith('# ') ? `<h1>${l.slice(2)}</h1>` : l.startsWith('## ') ? `<h2>${l.slice(3)}</h2>` : l.startsWith('|') ? `<p class="l">${l.split('|').slice(1, 3).map((x) => `<span>${x}</span>`).join('')}</p>` : `<p>${l.replaceAll('**', '').replace('[illisible]', '<s>&nbsp;14&nbsp;</s>')}</p>`)).join('');
    await page.setContent(`<style>body{margin:0;padding:110px 90px;font:24px/1.7 Georgia;background:#fdfdfb}h1{font-size:42px}.l{display:flex;justify-content:space-between;border-bottom:1px solid #999}s{background:#333;color:#333}i{position:fixed;left:0;top:0;width:60px;height:60px;background:rgb(${Number(n) * 20},0,0)}</style><i></i>${html}`);
    images[Number(n)] = await page.screenshot({ type: 'jpeg', quality: 90 });
  }
  await page.close();
  return images;
};

const AXES = [/électric|courant|énergie/i, /lave-linge|machine à laver|garantie/i, /ordonnance|médicament|santé/i, /loyer|quittance/i, /compte|banque/i, /voiture|garage|vidange/i, /facture/i];
export const fauxModele = () => {
  const m = {
    lent: 0, panne: '',
    /** Nom des domaines dans une autre langue. */
    noms: {} as Record<string, string>,
    async demander(d) {
      await new Promise((r) => setTimeout(r, m.lent));
      if (m.panne) throw new Error(m.panne);
      const lire = async (jpeg: Buffer) => {
        const { channels: [r, g] } = await sharp(await sharp(jpeg).extract({ left: 5, top: 5, width: 20, height: 20 }).toBuffer()).stats();
        const p = g!.mean > 60 ? PAPIERS[1]! : PAPIERS[Math.round(r!.mean / 20)]!; // sans coin : la facture d'exemple des réglages
        return { contenu: p.texte, debut_document: p.debut, coins: p === PAPIERS[7] ? [[100, 60], [900, 60], [900, 940], [100, 940]].map(([x, y]) => ({ x, y })) : [] }; // le relevé est recadré
      };
      const v = d.nom === 'extraction' ? { pages: await Promise.all(d.images!.map(lire)) }
        : d.nom === 'tri' ? { documents: JSON.parse(d.texte).documents.filter((x: { titre: string }) => /voiture/.test(x.titre)).map((x: { id: number }) => x.id) }
          : ((c) => ({ ...c, domaine: m.noms[c.domaine] ?? c.domaine }))(CLASSEMENTS.find(([r]) => r.test(d.texte))![1] as { domaine: string });
      return { valeur: d.schema.parse(v), usage: RIEN };
    },
    async vectoriser(textes) { return { vecteurs: textes.map((t) => Float32Array.from([0.2, ...AXES.map((a) => (a.test(t) ? 1 : 0))])), usage: RIEN }; },
  } as Moteur & { lent: number; panne: string; noms: Record<string, string> };
  return m;
};
