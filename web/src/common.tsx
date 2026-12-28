import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { send, read, type Space } from './api.ts';
import { t } from './i18n.tsx';
import { toggleSpace, validSpaces } from '../../core/src/shared/spaces.ts';
import { typeset } from '../../core/src/shared/text.ts';

const SHAPES = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  check: <path d="M5 12.5l4.500 4.500L19 7.500" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  files: <><path d="M8 3h8l4 4v10H8z" /><path d="M8 7H4v14h12v-4" /></>,
  flag: <path d="M6 21V4h11l-2.500 4L17 12H6" />,
  chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9.500 3v3M14.500 3v3M9.500 18v3M14.500 18v3M3 9.500h3M3 14.500h3M18 9.500h3M18 14.500h3" /></>,
  chat: <path d="M4 5h16v11.500h-9L6.500 20v-3.500H4z" />,
  upload: <path d="M12 16V5M7.500 9L12 4.500 16.500 9M5 19.500h14" />,
  user: <><circle cx="12" cy="8.500" r="4" /><path d="M4.500 20c1-3.800 4-5.500 7.500-5.500s6.500 1.700 7.500 5.500" /></>,
  phone: <><rect x="7" y="3" width="10" height="18" rx="2.500" /><path d="M11 18h2" /></>,
  spaces: <><rect x="3.500" y="5" width="7.500" height="14" rx="1.500" /><rect x="13" y="5" width="7.500" height="14" rx="1.500" /></>,
  plug: <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.500 6h.01M4.500 12h.01M4.500 18h.01" /></>,
  sliders: <><path d="M4 7h9.500M18.500 7H20M4 17h1.500M10.500 17H20" /><circle cx="16" cy="7" r="2.500" /><circle cx="8" cy="17" r="2.500" /></>,
  preview: <><rect x="4" y="4.500" width="6" height="6" rx="1" /><rect x="4" y="13.500" width="6" height="6" rx="1" /><path d="M13.500 6h7M13.500 9h4.500M13.500 15h7M13.500 18h4.500" /></>,
  grid: <><rect x="4" y="4" width="6.500" height="6.500" rx="1" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
};
export type IconName = keyof typeof SHAPES;
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round">{SHAPES[name]}</svg>;

export const Thumbnail = ({ page, size = 'small' }: { page: number; size?: 'mini' | 'small' | 'medium' | 'large' }) => <img className={`thumbnail ${size}`} src={`/api/pages/${page}/image?width=${size === 'large' ? 480 : 160}`} alt="" loading="lazy" />;

/** Sets the title of the tab. */
export const usePage = (title: string) => {
  useEffect(() => { document.title = title === 'Cartafol' ? title : `${title} · Cartafol`; }, [title]);
};

export const Field = ({ label, help, error, children }: { label: string; help?: ReactNode; error?: string | null; children: (p: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }) => ReactNode }) => {
  const id = useId(), helpId = help || error ? `${id}-help` : undefined;
  return <div className="field"><label htmlFor={id}>{label}</label>{children({ id, 'aria-describedby': helpId, 'aria-invalid': error ? true : undefined })}{helpId && <div id={helpId} className={error ? 'error' : 'muted'}>{error ? typeset(error) : typeof help === 'string' ? typeset(help) : help}</div>}</div>;
};
export const Notice = ({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'good' }) => <div role={tone === 'error' ? 'alert' : 'status'} className={`notice ${tone}`}>{typeof children === 'string' ? typeset(children) : children}</div>;
/** Returns false if the browser refuses. The modern clipboard needs HTTPS, which is rare at home. */
export const copyText = async (text: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(text); return true; } catch { const z = document.createElement('textarea'); z.value = text; document.body.append(z); z.select(); const ok = document.execCommand('copy'); z.remove(); return ok; }
};
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const Dialog = ({ title, close, large, children }: { title: string; close: () => void; large?: boolean; children: ReactNode }) => {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-labelledby={id} className={large ? 'wide' : ''} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="dialog"><div className="row between"><h2 id={id}>{title}</h2><button type="button" className="round" aria-label={t('Close')} onClick={close}><Icon name="close" /></button></div>{children}</div>
  </dialog>;
};

// --- Short messages at the bottom of the screen
type Toast = { id: number; text: string; action?: { label: string; run: () => void }; error?: boolean };
const ToastContext = createContext<(a: Omit<Toast, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toast, set] = useState<Toast | null>(null), number = useRef(0);
  useEffect(() => { if (!toast) return; const m = setTimeout(() => set(null), toast.action || toast.error ? 9000 : 5000); return () => clearTimeout(m); }, [toast]);
  return <ToastContext.Provider value={(a) => set({ ...a, id: ++number.current })}>{children}
    <div className="toast" role="status" aria-live="polite">{toast && <div key={toast.id} className={toast.error ? 'failed' : ''}><span>{typeset(toast.text)}</span>{toast.action && <button type="button" onClick={() => { toast.action!.run(); set(null); }}>{toast.action.label}</button>}<button type="button" className="round" aria-label={t('Close this message')} onClick={() => set(null)}><Icon name="close" size={18} /></button></div>}</div>
  </ToastContext.Provider>;
};

// --- Spaces: nothing shows them while there is only one
const SPACES = { queryKey: ['spaces'], queryFn: read<Space[]>('/api/spaces') };
export const useSpaces = () => useQuery(SPACES);
/** Reads "spaces=1,3" from an address. */
export const spacesIn = (search: string): number[] => (new URLSearchParams(search).get('spaces') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
export const SpaceFilter = ({ chosen, change }: { chosen: number[]; change: (n: number[]) => void }) => {
  const { data } = useSpaces(), all = data?.map((e) => e.id) ?? [], valid = validSpaces(chosen, all);
  // A deleted space can remain in a bookmarked address.
  const lost = !!data && valid.length !== chosen.length;
  useEffect(() => { if (lost) change(valid); });
  if (!data || data.length < 2) return null;
  return <div role="group" aria-label={t('Filter by space')} className="filters spaces"><button type="button" aria-pressed={!valid.length} onClick={() => change([])}>{t('All spaces')}</button>{data.map((e) => <button key={e.id} type="button" aria-pressed={valid.includes(e.id)} onClick={() => change(toggleSpace(valid, e.id, all))}>{e.name}</button>)}</div>;
};

// --- Adding files, with the button or by drag and drop
const AddContext = createContext<{ add: (f: File[]) => void; busy: boolean }>({ add: () => {}, busy: false });
export const AddProvider = ({ children }: { children: ReactNode }) => {
  const [busy, setBusy] = useState(false), [hovering, setHovering] = useState(false), toast = useToast(), client = useQueryClient();
  const [toFile, setToFile] = useState<File[]>([]), spaces = useSpaces();
  const add = async (files: File[]) => {
    if (!files.length) return;
    const all = await client.ensureQueryData(SPACES).catch(() => []);
    if (all.length > 1) setToFile((before) => [...before, ...files]); else await dispatch(files, null);
  };
  const dispatch = async (files: File[], space: number | null) => {
    setToFile([]);
    setBusy(true);
    const b = await send(files, space);
    setBusy(false);
    void client.invalidateQueries({ queryKey: ['uploads'] });
    const sentences = [b.received ? t('{n} file received, reading in progress.|{n} files received, reading in progress.', { n: b.received }) : '', b.duplicates.length ? t('Already saved: {names}.', { names: b.duplicates.join(', ') }) : '', ...b.errors];
    toast({ text: sentences.filter(Boolean).join(' '), error: b.errors.length > 0 });
  };
  const current = useRef(add); current.current = add;
  useEffect(() => {
    let n = 0;
    const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (files(e)) { n++; setHovering(true); } }, leave = (e: DragEvent) => { if (files(e) && --n <= 0) { n = 0; setHovering(false); } };
    const pass = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); n = 0; setHovering(false); void current.current([...(e.dataTransfer?.files ?? [])]); };
    addEventListener('dragenter', enter); addEventListener('dragleave', leave); addEventListener('dragover', pass); addEventListener('drop', drop);
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', pass); removeEventListener('drop', drop); };
  }, []);
  return <AddContext.Provider value={{ add: (f) => void add(f), busy }}>{children}
    {toFile.length > 0 && <Dialog title={t('Which space?')} close={() => setToFile([])}><p>{toFile.length > 1 ? t('{n} files to sort.', { n: toFile.length }) : toFile[0]!.name}</p><div className="choice">{spaces.data?.map((e) => <button key={e.id} type="button" className="button outline" onClick={() => void dispatch(toFile, e.id)}>{e.name}</button>)}</div></Dialog>}
    {hovering && <div className="dropzone" aria-hidden="true"><div><Icon name="upload" size={40} />{t('Drop your files to add them')}</div></div>}</AddContext.Provider>;
};
export const AddButton = ({ className = 'outline' }: { className?: string }) => {
  const { add, busy } = useContext(AddContext), ref = useRef<HTMLInputElement>(null);
  return <><input ref={ref} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
    <button type="button" className={`button top ${className}`} disabled={busy} onClick={() => ref.current?.click()}><Icon name="upload" />{busy ? t('Sending…') : t('Add a file')}</button></>;
};
