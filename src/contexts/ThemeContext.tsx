/**
 * ThemeContext — switches the app's design-token palette.
 * Themes are pure CSS variable blocks in index.css, so every module
 * (presenter, podcast, canvas, admin) inherits automatically.
 *
 * `custom` is a user-built theme: pick a light or dark base and a brand hue,
 * and the tokens are derived from it at runtime.
 */
import { createContext, useContext, useEffect, useState } from 'react';

export type AppTheme = 'midnight' | 'emerald' | 'clinical' | 'custom';
export type CustomBase = 'light' | 'dark';

export interface CustomTheme {
  base: CustomBase;
  /** Brand hue 0-360 */
  hue: number;
  /** Brand saturation 0-100 */
  saturation: number;
}

export const DEFAULT_CUSTOM: CustomTheme = { base: 'light', hue: 187, saturation: 72 };

/** Light-mode themes drop the global `dark` class so shadcn dark: variants stop applying. */
const LIGHT_THEMES: AppTheme[] = ['clinical'];

export const THEMES: { id: AppTheme; label: string; description: string; swatch: string[] }[] = [
  { id: 'clinical', label: 'Clinical Teal', description: 'Clean white with teal and clinical blue — bright, professional', swatch: ['#ffffff', '#eef5f8', '#0f8ea0', '#1372d6'] },
  { id: 'midnight', label: 'Midnight Blue', description: 'Deep navy with electric blue accents', swatch: ['#0a0f1a', '#132033', '#3b82f6', '#818cf8'] },
  { id: 'emerald', label: 'Emerald Prestige', description: 'Deep emerald with soft gold — quiet luxury', swatch: ['#052e24', '#064e3b', '#0d7a5f', '#c9a84c'] },
  { id: 'custom', label: 'Custom', description: 'Pick your own base and brand colour', swatch: ['#ffffff', '#e6eef2', '#0f8ea0', '#7c5cff'] },
];

const STORAGE_KEY = 'inkd.theme';
const CUSTOM_KEY = 'inkd.theme.custom';

interface Ctx {
  theme: AppTheme;
  setTheme: (t: AppTheme) => void;
  custom: CustomTheme;
  setCustom: (c: CustomTheme) => void;
}
const ThemeCtx = createContext<Ctx>({
  theme: 'clinical',
  setTheme: () => {},
  custom: DEFAULT_CUSTOM,
  setCustom: () => {},
});

function readCustom(): CustomTheme {
  if (typeof window === 'undefined') return DEFAULT_CUSTOM;
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEY);
    if (!raw) return DEFAULT_CUSTOM;
    const parsed = JSON.parse(raw) as Partial<CustomTheme>;
    return {
      base: parsed.base === 'dark' ? 'dark' : 'light',
      hue: Number.isFinite(parsed.hue) ? Math.min(360, Math.max(0, Number(parsed.hue))) : DEFAULT_CUSTOM.hue,
      saturation: Number.isFinite(parsed.saturation)
        ? Math.min(100, Math.max(10, Number(parsed.saturation)))
        : DEFAULT_CUSTOM.saturation,
    };
  } catch {
    return DEFAULT_CUSTOM;
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(() => {
    if (typeof window === 'undefined') return 'clinical';
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return THEMES.some(t => t.id === saved) ? (saved as AppTheme) : 'clinical';
  });
  const [custom, setCustomState] = useState<CustomTheme>(readCustom);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);

    if (theme === 'custom') {
      root.setAttribute('data-base', custom.base);
      root.style.setProperty('--brand-h', String(Math.round(custom.hue)));
      root.style.setProperty('--brand-s', `${Math.round(custom.saturation)}%`);
      root.classList.toggle('dark', custom.base === 'dark');
    } else {
      root.removeAttribute('data-base');
      root.style.removeProperty('--brand-h');
      root.style.removeProperty('--brand-s');
      root.classList.toggle('dark', !LIGHT_THEMES.includes(theme));
    }

    try { window.localStorage.setItem(STORAGE_KEY, theme); } catch { /* private mode */ }
  }, [theme, custom]);

  useEffect(() => {
    try { window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom)); } catch { /* private mode */ }
  }, [custom]);

  return (
    <ThemeCtx.Provider value={{ theme, setTheme: setThemeState, custom, setCustom: setCustomState }}>
      {children}
    </ThemeCtx.Provider>
  );
}

export function useTheme() { return useContext(ThemeCtx); }
