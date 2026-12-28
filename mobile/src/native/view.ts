import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { isView, type ListView } from '../../../core/src/shared/views.ts';

const KEY = 'view';
let view: ListView = (() => { try { const v = SecureStore.getItem(KEY); return isView(v) ? v : 'preview'; } catch { return 'preview'; } })();
const listeners = new Set<() => void>(), listen = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const changeView = (v: ListView) => { view = v; SecureStore.setItem(KEY, v); for (const f of listeners) f(); };
/** The view chosen on this phone, the same in every list. */
export const useView = () => useSyncExternalStore(listen, () => view);
