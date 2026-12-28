import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Category, Space, Details, Change } from '../../core/src/shared/contract.ts';
import { t } from './logic/i18n.ts';
import { call, keep, readCopy, readOrKept, messageOf } from './native/api.ts';
import { useToast } from './ui.tsx';

export const useDocument = (id: number) => useQuery({ queryKey: ['document', id], queryFn: () => readOrKept<Details>(`document-${id}`, `/api/documents/${id}`), refetchInterval: (q) => (q.state.data?.status === 'reading' ? 1500 : false) });
/** A kept list comes back as an object, with an extra "offline". */
type Kept<T> = { list: T[]; offline: boolean };
const readList = async <T extends object>(name: string, path: string): Promise<Kept<T>> => { const { offline, ...items } = await readOrKept<Record<string, T>>(name, path); return { list: Object.values(items) as T[], offline: !!offline }; };
type State<T> = { state: { data?: Kept<T> | undefined } };
/** A list that came from the copy may be out of date: it is asked for again by each screen, then every five seconds, until the server answers. It happens without any cut: Android pauses the app while the gallery is open, and the answer is then given up. */
const FRESH = { staleTime: <T>(q: State<T>) => (q.state.data?.offline ? 0 : 5000), refetchInterval: <T>(q: State<T>) => (q.state.data?.offline ? 5000 : false as const) };
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => readList<Category>('categories', '/api/categories'), select: (d) => d.list, ...FRESH });
export const SPACES_QUERY = { queryKey: ['spaces'], queryFn: () => readList<Space>('spaces', '/api/spaces'), staleTime: FRESH.staleTime<Space> };
/** The spaces, or an empty list when there is only one: there is then nothing to show. The copy on the phone is used while waiting for the server. */
export const useSpaces = (): Space[] => { const { data } = useQuery({ ...SPACES_QUERY, select: (d) => d.list, ...FRESH, placeholderData: () => { const list = readCopy<Space[]>('spaces'); return list ? { list, offline: true } : undefined; } }); return data && data.length > 1 ? data : []; };

/** Corrects, updates what is shown, and offers to undo when a single value has changed. */
export const useCorrect = (id: number) => {
  const client = useQueryClient(), toast = useToast();
  const apply = (n: Details) => { keep(n); client.setQueryData(['document', id], n); for (const k of ['documents', 'categories', 'search', 'upload']) void client.invalidateQueries({ queryKey: [k] }); };
  const correct = async (m: Change, text: string): Promise<Details | null> => {
    try {
      const n = await call<Details>('PATCH', `/api/documents/${id}`, m), c = n.corrections;
      apply(n);
      toast(c?.length === 1 ? { text, action: { title: t('Undo'), run: () => void call<Details>('POST', `/api/corrections/${c[0]!}/undo`).then(apply).catch((e) => toast({ text: messageOf(e) })) } } : { text });
      return n;
    } catch (e) { toast({ text: messageOf(e) }); return null; }
  };
  return { correct, apply };
};
