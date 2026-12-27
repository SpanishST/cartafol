import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Espace } from '../../core/src/shared/contract.ts';
import { LIRE_ESPACES } from './document.ts';
import { t } from './logic/i18n.ts';
import { retenirEspace } from './native/api.ts';
import { Bouton, Pastille, Question, Texte } from './ui.tsx';

/** Les espaces à toucher, dans l'écran des pages prêtes et la correction. */
export const ChoixEspace = ({ espaces, choisi, choisir }: { espaces: Espace[]; choisi: number | null; choisir: (id: number) => void }) => <View style={{ gap: 8 }}><Texte gras taille={15}>{t('Espace')}</Texte>
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{espaces.map((e) => <Pastille key={e.id} titre={e.nom} actif={e.id === choisi} onPress={() => choisir(e.id)} />)}</View></View>;

type Reponse = { espace: number | null } | null;
const Contexte = createContext<() => Promise<Reponse>>(async () => ({ espace: null }));
/** Demande l'espace d'un envoi qui part sans passer par un écran. Rend null si l'utilisateur renonce ; ne demande rien s'il n'y a qu'un espace. */
export const useDemanderEspace = () => useContext(Contexte);
export const FournisseurEspace = ({ children }: { children: ReactNode }) => {
  const client = useQueryClient(), [question, poser] = useState<{ espaces: Espace[]; repondre: (r: Reponse) => void } | null>(null);
  const demander = async (): Promise<Reponse> => {
    // Serveur muet et rien en mémoire : l'envoi ne doit pas attendre, il ira dans l'espace par défaut.
    const espaces = await Promise.race([client.ensureQueryData(LIRE_ESPACES).catch(() => []), new Promise<Espace[]>((r) => { setTimeout(() => r([]), 5000); })]);
    return espaces.length < 2 ? { espace: null } : new Promise((repondre) => poser({ espaces, repondre }));
  };
  const finir = (r: Reponse) => { question?.repondre(r); poser(null); };
  return <Contexte.Provider value={demander}>{children}
    <Question ouverte={!!question} titre={t('Dans quel espace ?')} fermer={() => finir(null)}>{question?.espaces.map((e) => <Bouton key={e.id} genre="contour" titre={e.nom} onPress={() => { retenirEspace(e.id); finir({ espace: e.id }); }} />)}</Question></Contexte.Provider>;
};
