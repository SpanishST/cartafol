import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import type { Liaison } from '../logic/link.ts';

const CLE = 'liaison';
const ecouteurs = new Set<() => void>();
let actuelle: Liaison | null = null;
try { actuelle = JSON.parse(SecureStore.getItem(CLE) ?? 'null') as Liaison | null; } catch { actuelle = null; }

/** Le jeton est gardé dans le coffre du téléphone. */
export const liaison = {
  lire: () => actuelle,
  poser(l: Liaison | null) { actuelle = l; if (l) SecureStore.setItem(CLE, JSON.stringify(l)); else void SecureStore.deleteItemAsync(CLE); for (const f of ecouteurs) f(); },
  ecouter(f: () => void) { ecouteurs.add(f); return () => { ecouteurs.delete(f); }; },
};
export const useLiaison = () => useSyncExternalStore(liaison.ecouter, liaison.lire);
