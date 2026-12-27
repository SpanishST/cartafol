import { setTimeout as attendre } from 'node:timers/promises';
import { z } from 'zod';
import { additionner, MoteurIndisponible, ReponseInvalide, RIEN, type Demande, type Moteur, type Usage } from './engine.ts';
import { msg } from './messages.ts';
import { ErreurTraduisible, type Message } from './shared/i18n.ts';

export type Raisonnement = 'none' | 'low' | 'medium' | 'high';
export type Appel = { route: string; modele: string; usage: Usage; erreur: string | null };
type Service = { url: string; cle: string };
export type Options = Service & {
  modele: string;
  /** Pour les demandes sans image. Par défaut, le même. */
  modeleTexte?: string;
  raisonnement: Raisonnement;
  /** Sans `service`, les embeddings passent par le même que le reste. */
  embeddings: { id: string; dimensions: number; service?: Service | undefined };
  /** Appelé avant chaque requête : lever BudgetAtteint pour tout arrêter. */
  avant?: () => void;
  /** Appelé après chaque requête, réussie ou non. */
  apres?: (a: Appel) => void;
  pauseMs?: number;
};

type Reponse = {
  error?: { code?: number; message?: string };
  choices?: { finish_reason?: string; message?: { content?: string | null }; error?: { code?: number; message?: string } }[];
  data?: { index: number; embedding: number[] }[];
  usage?: { cost?: number; prompt_tokens?: number; completion_tokens?: number };
};

const REESSAYER = new Set([408, 429, 500, 502, 503, 504, 529]);
/** Compte, clé, crédit ou réglage à corriger : le document n'est pas en cause. */
const ATTENDRE = new Set([401, 402, 403, 404]);

// Uniquement des fournisseurs déclarés sans conservation des données.
const PRIVE = { zdr: true, data_collection: 'deny' };
const estOpenRouter = (url: string) => /(^|\.)openrouter\.ai$/.test(new URL(url).hostname);

export const creerOpenRouter = (o: Options): Moteur => {
  const pauseMs = o.pauseMs ?? 2000;

  const appeler = async (route: string, modele: string, corps: object, service: Service = o): Promise<{ r: Reponse; usage: Usage }> => {
    const aPart = service !== o;
    if (!service.cle) throw new MoteurIndisponible(aPart ? msg('Clé du service de recherche absente : saisissez-la dans Cartafol, page Moteur IA.') : msg('Clé OpenRouter absente : saisissez-la dans Cartafol, page Moteur IA.'));
    for (let essai = 1; ; essai++) {
      o.avant?.();
      const debut = performance.now();
      let code = 0, message = '', usage = RIEN, pause = pauseMs * 2 ** (essai - 1);
      try {
        const http = await fetch(service.url + route, {
          method: 'POST',
          headers: { Authorization: `Bearer ${service.cle}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: modele, ...corps }),
          signal: AbortSignal.timeout(180_000),
        });
        const r = (await http.json()) as Reponse;
        usage = { cout: r.usage?.cost ?? 0, entree: r.usage?.prompt_tokens ?? 0, sortie: r.usage?.completion_tokens ?? 0, ms: Math.round(performance.now() - debut) };
        // OpenRouter peut répondre 200 avec une erreur dans le corps.
        const err = r.error ?? r.choices?.[0]?.error;
        if (http.ok && !err) { o.apres?.({ route, modele, usage, erreur: null }); return { r, usage }; }
        code = err?.code ?? http.status;
        message = err?.message ?? http.statusText;
        const apres = Number(http.headers.get('retry-after'));
        if (apres > 0) pause = Math.min(apres * 1000, 60_000);
      } catch (e) {
        code = 503;
        const cause = e instanceof Error ? (e.cause as { code?: string } | undefined)?.code : undefined;
        message = `${e instanceof Error ? e.message : e}${cause ? ` (${cause})` : ''}`;
      }
      const erreur = `erreur ${code} : ${message}`, montree = msg(aPart ? 'Service de recherche, erreur {code} : {detail}' : 'OpenRouter, erreur {code} : {detail}', { code, detail: message });
      o.apres?.({ route, modele, usage: { ...usage, ms: Math.round(performance.now() - debut) }, erreur });
      if (ATTENDRE.has(code)) throw new MoteurIndisponible(montree);
      if (!REESSAYER.has(code)) throw new ErreurTraduisible(montree);
      if (essai >= 4) throw new MoteurIndisponible(montree);
      await attendre(pause);
    }
  };

  return {
    /** Sortie conforme au schéma, ou une seule relance avec l'erreur, puis ReponseInvalide. */
    async demander<T>({ nom, schema, consigne, texte, images = [] }: Demande<T>) {
      // Certains fournisseurs refusent les bornes que Zod ajoute aux entiers.
      const { $schema: _, ...json } = z.toJSONSchema(schema, { override: ({ jsonSchema }) => { delete jsonSchema.minimum; delete jsonSchema.maximum; } }) as Record<string, unknown>;
      const messages: object[] = [
        { role: 'system', content: consigne },
        { role: 'user', content: [{ type: 'text', text: texte }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${i.toString('base64')}` } }))] },
      ];
      let total = RIEN;
      for (let essai = 1; ; essai++) {
        const { r, usage } = await appeler('/chat/completions', images.length ? o.modele : o.modeleTexte || o.modele, {
          messages,
          max_tokens: 32_000,
          reasoning: { effort: o.raisonnement },
          response_format: { type: 'json_schema', json_schema: { name: nom, strict: true, schema: json } },
          // Sans require_parameters, un fournisseur peut ignorer le schéma en silence.
          provider: { ...PRIVE, require_parameters: true },
        });
        total = additionner(total, usage);
        const choix = r.choices?.[0];
        const brut = choix?.message?.content ?? '';
        let erreur: string, montree: Message;
        if (choix?.finish_reason === 'length') { erreur = 'réponse coupée, trop longue'; montree = msg('réponse coupée, trop longue'); }
        else {
          try {
            const lu = schema.safeParse(JSON.parse(brut));
            if (lu.success) return { valeur: lu.data, usage: total };
            erreur = z.prettifyError(lu.error); montree = { m: erreur };
          } catch { erreur = "ce n'est pas du JSON valide"; montree = msg('ce n’est pas du JSON valide'); }
        }
        if (essai === 2) throw new ReponseInvalide(msg('Réponse invalide après une relance : {erreur}', { erreur: montree }), total);
        messages.push({ role: 'assistant', content: brut || '(vide)' }, { role: 'user', content: `Réponse refusée : ${erreur}. Renvoie uniquement le JSON complet et corrigé.` });
      }
    },

    async vectoriser(textes) {
      const { id, dimensions, service } = o.embeddings;
      // « provider » est propre à OpenRouter : d'autres services, comme OpenAI, refusent un paramètre inconnu.
      const prive = !service || estOpenRouter(service.url) ? { provider: PRIVE } : {};
      const vecteurs: Float32Array[] = [];
      let total = RIEN;
      for (let i = 0; i < textes.length; i += 32) {
        const lot = textes.slice(i, i + 32);
        const { r, usage } = await appeler('/embeddings', id, { input: lot, dimensions, encoding_format: 'float', ...prive }, service);
        total = additionner(total, usage);
        const data = [...(r.data ?? [])].sort((a, b) => a.index - b.index);
        if (data.length !== lot.length) throw new ErreurTraduisible(msg('Embeddings : {n} vecteurs reçus pour {total} textes.', { n: data.length, total: lot.length }));
        for (const d of data) {
          if (d.embedding.length < dimensions) throw new ErreurTraduisible(msg('Embeddings : {n} dimensions reçues, {attendues} attendues.', { n: d.embedding.length, attendues: dimensions }));
          // Si le fournisseur ignore « dimensions », on garde les premières : Qwen3 Embedding est prévu pour cela.
          vecteurs.push(Float32Array.from(d.embedding.slice(0, dimensions)));
        }
      }
      return { vecteurs, usage: total };
    },
  };
};
