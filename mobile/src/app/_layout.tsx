import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, tidyKept } from '../native/api.ts';
import { useLanguage } from '../native/language.ts';
import { watch } from '../native/uploads.ts';
import { useServerLink } from '../native/link.ts';
import { SpaceProvider } from '../space.tsx';
import { C, ToastProvider, useTheme } from '../ui.tsx';

// Offline, the copy kept on the phone is read: never suspend requests.
const client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always', staleTime: 5000, retry: (n, e) => n < 1 && e instanceof ApiError && e.code >= 500 }, mutations: { networkMode: 'always' } } });
onlineManager.setEventListener((notify) => { const l = Network.addNetworkStateListener((e) => notify(!!e.isConnected)); return () => l.remove(); });
focusManager.setEventListener((notify) => { const l = AppState.addEventListener('change', (e) => notify(e === 'active')); return () => l.remove(); });

export default function Root() {
  const l = useServerLink(), language = useLanguage(), dark = useTheme();
  useEffect(() => { tidyKept(); return watch(); }, []);
  // Another server: nothing of the previous one stays. Not on launch, and never with client.clear(): it drops the requests the screens have just made, and they stay empty.
  const token = useRef(l?.token);
  useEffect(() => { if (token.current === l?.token) return; token.current = l?.token; client.removeQueries({ type: 'inactive' }); void client.resetQueries(); }, [l?.token]);
  // The server writes its questions and errors in the language of the request.
  useEffect(() => { void client.invalidateQueries(); }, [language]);
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><QueryClientProvider client={client}><ToastProvider><SpaceProvider>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.background } }}>
      <Stack.Protected guard={!!l}>
        <Stack.Screen name="index" /><Stack.Screen name="batch" /><Stack.Screen name="upload/[id]" /><Stack.Screen name="document/[id]" /><Stack.Screen name="edit/[id]" /><Stack.Screen name="read/[id]" options={{ animation: 'fade' }} /><Stack.Screen name="search" /><Stack.Screen name="settings" />
      </Stack.Protected>
      <Stack.Screen name="link" />
    </Stack>
  </SpaceProvider></ToastProvider></QueryClientProvider></SafeAreaProvider></GestureHandlerRootView>;
}
