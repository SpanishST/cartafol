import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Erreur, rangerGardes } from '../native/api.ts';
import { useLangue } from '../native/language.ts';
import { surveiller } from '../native/uploads.ts';
import { useLiaison } from '../native/link.ts';
import { FournisseurEspace } from '../space.tsx';
import { C, FournisseurAvis } from '../ui.tsx';

// Hors ligne, on lit la copie gardée sur le téléphone : ne jamais suspendre les demandes.
const client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always', staleTime: 5000, retry: (n, e) => n < 1 && e instanceof Erreur && e.code >= 500 }, mutations: { networkMode: 'always' } } });
onlineManager.setEventListener((dire) => { const l = Network.addNetworkStateListener((e) => dire(!!e.isConnected)); return () => l.remove(); });
focusManager.setEventListener((dire) => { const l = AppState.addEventListener('change', (e) => dire(e === 'active')); return () => l.remove(); });

export default function Racine() {
  const l = useLiaison(), langue = useLangue();
  useEffect(() => { rangerGardes(); return surveiller(); }, []);
  useEffect(() => { client.clear(); }, [l?.jeton]);
  // Le serveur écrit ses questions et ses erreurs dans la langue de la demande.
  useEffect(() => { void client.invalidateQueries(); }, [langue]);
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><QueryClientProvider client={client}><FournisseurAvis><FournisseurEspace>
    <StatusBar style="dark" />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.fond } }}>
      <Stack.Protected guard={!!l}>
        <Stack.Screen name="index" /><Stack.Screen name="batch" /><Stack.Screen name="upload/[id]" /><Stack.Screen name="document/[id]" /><Stack.Screen name="edit/[id]" /><Stack.Screen name="read/[id]" options={{ animation: 'fade' }} /><Stack.Screen name="search" /><Stack.Screen name="settings" />
      </Stack.Protected>
      <Stack.Screen name="link" />
    </Stack>
  </FournisseurEspace></FournisseurAvis></QueryClientProvider></SafeAreaProvider></GestureHandlerRootView>;
}
