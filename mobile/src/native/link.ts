import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import type { ServerLink } from '../logic/link.ts';

const KEY = 'serverLink';
const listeners = new Set<() => void>();
let current: ServerLink | null = null;
try { current = JSON.parse(SecureStore.getItem(KEY) ?? 'null') as ServerLink | null; } catch { current = null; }

/** The token is kept in the phone's secure storage. */
export const serverLink = {
  read: () => current,
  set(l: ServerLink | null) { current = l; if (l) SecureStore.setItem(KEY, JSON.stringify(l)); else void SecureStore.deleteItemAsync(KEY); for (const f of listeners) f(); },
  listen(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
};
export const useServerLink = () => useSyncExternalStore(serverLink.listen, serverLink.read);
