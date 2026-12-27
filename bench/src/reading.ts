import { classer, extraire, PAGES_PAR_APPEL, type Classe, type PageLue } from '@cartafol/core/harness.ts';
import { additionner, BudgetAtteint, RIEN, type Usage } from '@cartafol/core/engine.ts';
import { creerOpenRouter } from '@cartafol/core/openrouter.ts';
import { config, type Modele } from './config.ts';

export type Lecture = Classe & { pages: PageLue[]; usage: Usage };

/** Dépense de ce lancement, tous modèles confondus. */
export const depense = { total: 0 };

export const moteurPour = (m: Modele) => creerOpenRouter({
  url: config.url, cle: config.cle, modele: m.id, raisonnement: m.raisonnement, embeddings: config.modeles.embeddings,
  pauseMs: Number(process.env.BENCH_PAUSE_MS ?? 2000),
  avant: () => { if (depense.total >= config.budget) throw new BudgetAtteint(`Plafond de ${config.budget} $ atteint. Augmentez BENCH_BUDGET pour continuer, les résultats obtenus sont gardés.`); },
  apres: (a) => { depense.total += a.usage.cout; },
});

/** Même parcours que le serveur, pour un seul document. */
export const lire = async (m: Modele, images: Buffer[]): Promise<Lecture> => {
  const moteur = moteurPour(m);
  const pages: PageLue[] = [];
  let usage = RIEN;
  for (let i = 0; i < images.length; i += PAGES_PAR_APPEL) {
    const lot = await extraire(moteur, images.slice(i, i + PAGES_PAR_APPEL), pages.at(-1)?.contenu ?? null);
    pages.push(...lot.pages);
    usage = additionner(usage, lot.usage);
  }
  const c = await classer(moteur, pages.map((p) => p.contenu), config.domaines);
  return { ...c.valeur, pages, usage: additionner(usage, c.usage) };
};
