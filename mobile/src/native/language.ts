import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { brancherLangue, choisirLangue, estLangue, type Langue } from '../../../core/src/shared/i18n.ts';
import { FICHIERS } from '../../../core/src/shared/translations.ts';

const CLE = 'langue';
const ecouteurs = new Set<() => void>();
const duTelephone = (): Langue => choisirLangue(Intl.DateTimeFormat().resolvedOptions().locale) ?? 'en';
const lireChoix = () => { try { const l = SecureStore.getItem(CLE); return estLangue(l) ? l : null; } catch { return null; } };
let choix = lireChoix(), actuelle: Langue = choix ?? duTelephone();
const poser = (l: Langue) => { if (l === actuelle) return; actuelle = l; for (const f of ecouteurs) f(); };
brancherLangue(() => actuelle, FICHIERS);
// Sans choix dans l'app, elle suit la langue du téléphone, qui peut changer entre deux ouvertures.
AppState.addEventListener('change', (e) => { if (e === 'active' && !choix) poser(duTelephone()); });

export const changerLangue = (l: Langue) => { choix = l; SecureStore.setItem(CLE, l); poser(l); };
/** À appeler dans chaque écran qui peut rester ouvert pendant un changement de langue. */
export const useLangue = () => useSyncExternalStore((f) => { ecouteurs.add(f); return () => { ecouteurs.delete(f); }; }, () => actuelle);
