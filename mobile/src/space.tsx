import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import type { Espace } from '../../core/src/shared/contract.ts';
import { LIRE_ESPACES } from './document.ts';
import { t } from './logic/i18n.ts';
import { retenirEspace } from './native/api.ts';
import { Bouton, C, Pastille, Texte, Titre } from './ui.tsx';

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
    <Modal visible={!!question} transparent animationType="fade" statusBarTranslucent onRequestClose={() => finir(null)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(15,21,19,0.55)' }}><Pressable accessible={false} importantForAccessibility="no" onPress={() => finir(null)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        <View accessibilityViewIsModal style={{ maxHeight: '80%', padding: 22, gap: 16, borderRadius: 20, backgroundColor: C.fond }}><Titre taille={22}>{t('Dans quel espace ?')}</Titre>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>{question?.espaces.map((e) => <Bouton key={e.id} genre="contour" titre={e.nom} onPress={() => { retenirEspace(e.id); finir({ espace: e.id }); }} />)}</ScrollView>
          <Bouton genre="nu" petit titre={t('Annuler')} onPress={() => finir(null)} /></View></View>
    </Modal></Contexte.Provider>;
};
