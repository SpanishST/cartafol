import { useState } from 'react';
import { t } from './i18n.tsx';

declare global { interface Window { /** Defined by public/theme.js. */ applyTheme: (choice: string | null) => void } }

const KEY = 'cartafol.theme', THEMES = { auto: t('Same as device'), light: t('Light##theme'), dark: t('Dark') };
type Theme = keyof typeof THEMES;
const saved = (): Theme => { try { const c = localStorage.getItem(KEY); return c === 'light' || c === 'dark' ? c : 'auto'; } catch { return 'auto'; } };

export const ThemeChoice = ({ id }: { id?: string }) => {
  const [choice, setChoice] = useState(saved);
  const change = (c: Theme) => { setChoice(c); window.applyTheme(c); try { if (c === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, c); } catch { /* private browsing: the choice does not last */ } };
  return <select id={id} value={choice} onChange={(e) => change(e.target.value as Theme)}>{Object.entries(THEMES).map(([c, name]) => <option key={c} value={c}>{name}</option>)}</select>;
};
