import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

/** Where the choice is remembered. public/theme.js reads the same key before the page is drawn. */
export const THEME_KEY = 'report-builder:theme';

const isTheme = (value: unknown): value is Theme => value === 'light' || value === 'dark';

/** What the user chose with the switch, if anything. Storage may be blocked; then nothing is remembered. */
export function savedTheme(storage: Pick<Storage, 'getItem'> | undefined): Theme | undefined {
  try {
    const value = storage?.getItem(THEME_KEY);
    return isTheme(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The theme to show: the user's choice, or else what the system is set to. */
export function resolveTheme(saved: Theme | undefined, systemIsDark: boolean): Theme {
  return saved ?? (systemIsDark ? 'dark' : 'light');
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The app frame's light or dark appearance. Until the user uses the switch the app follows the
 * system; after that the choice is kept on this computer. The report page is paper and never changes.
 */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [saved, setSaved] = useState<Theme | undefined>(() => savedTheme(storage()));
  const [systemIsDark, setSystemIsDark] = useState(() => window.matchMedia(DARK_QUERY).matches);

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => setSystemIsDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (saved) root.setAttribute('data-theme', saved);
    else root.removeAttribute('data-theme');
  }, [saved]);

  const theme = resolveTheme(saved, systemIsDark);
  const toggle = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setSaved(next);
    try {
      storage()?.setItem(THEME_KEY, next);
    } catch {
      // Not remembered, but the switch still works until the page is closed.
    }
  }, [theme]);

  return { theme, toggle };
}
