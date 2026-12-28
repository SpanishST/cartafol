import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { connectLanguage, pickLanguage, isLanguage, type Language } from '../../../core/src/shared/i18n.ts';
import { LOCALES } from '../../../core/src/shared/translations.ts';

const KEY = 'language';
const listeners = new Set<() => void>();
const fromPhone = (): Language => pickLanguage(Intl.DateTimeFormat().resolvedOptions().locale) ?? 'en';
const readChoice = () => { try { const l = SecureStore.getItem(KEY); return isLanguage(l) ? l : null; } catch { return null; } };
let choice = readChoice(), current: Language = choice ?? fromPhone();
const set = (l: Language) => { if (l === current) return; current = l; for (const f of listeners) f(); };
connectLanguage(() => current, LOCALES);
// Without a choice in the app, it follows the language of the phone, which can change between two launches.
AppState.addEventListener('change', (e) => { if (e === 'active' && !choice) set(fromPhone()); });

export const changeLanguage = (l: Language) => { choice = l; SecureStore.setItem(KEY, l); set(l); };
/** Call it in every screen that can stay open during a language change. */
export const useLanguage = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => current);
