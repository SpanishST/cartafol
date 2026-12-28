import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

/** The same colours as web/src/style.css. */
const LIGHT = {
  background: '#EEF1F0', surface: '#FFFFFF', dialog: '#EEF1F0', reader: '#DCE2E0', ink: '#14201C', onInk: '#FFFFFF', grey: '#52605B', line: '#D3DBD8', border: '#7F8C87',
  /** `accent` for text or a line, `filled` under white text. */
  accent: '#2438B8', accentSoft: '#E2E6FA', filled: '#2438B8', highlighted: '#FFE45C',
  red: '#A3261B', danger: '#A3261B', failedBackground: '#FBE9E7', failed: '#7A1B12', goodBackground: '#DDF1E6',
  /** Background of the reader, dark in both themes. */
  dark: '#0F1513',
};
const NIGHT: typeof LIGHT = {
  background: '#0F1513', surface: '#1A2220', dialog: '#1A2220', reader: '#232C29', ink: '#E6ECE9', onInk: '#0F1513', grey: '#A3B0AB', line: '#2F3A36', border: '#74827C',
  accent: '#AAB6FF', accentSoft: '#28315F', filled: '#4656DC', highlighted: '#4F4509',
  red: '#FFA79C', danger: '#B5382B', failedBackground: '#451A15', failed: '#FFC9C1', goodBackground: '#12392A',
  dark: '#0F1513',
};

const KEY = 'theme', NATIVE = { auto: 'auto', light: 'light', dark: 'dark' } as const;
export type Theme = keyof typeof NATIVE;
const readChoice = (): Theme => { try { const c = SecureStore.getItem(KEY); return c === 'light' || c === 'dark' ? c : 'auto'; } catch { return 'auto'; } };
let choice = readChoice();
// Tell Android too: its dialogs, keyboard and bars follow.
if (choice !== 'auto') Appearance.setColorScheme(NATIVE[choice]);
const isDark = () => (choice === 'auto' ? Appearance.getColorScheme() === 'dark' : choice === 'dark');
let dark = isDark();
/** The current colours. Read them while rendering, never in a StyleSheet: they change with the theme. */
export const C = { ...(dark ? NIGHT : LIGHT) };

const listeners = new Set<() => void>(), listen = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const refresh = () => { dark = isDark(); Object.assign(C, dark ? NIGHT : LIGHT); for (const f of listeners) f(); };
Appearance.addChangeListener(refresh);

export const changeTheme = (c: Theme) => { choice = c; SecureStore.setItem(KEY, c); Appearance.setColorScheme(NATIVE[c]); refresh(); };
/** Call it in every screen: `C` changes without telling React. Returns true in dark mode. */
export const useTheme = () => useSyncExternalStore(listen, () => dark);
export const useThemeChoice = () => useSyncExternalStore(listen, () => choice);
