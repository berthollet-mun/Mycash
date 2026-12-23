import { useEffect, useState } from 'react';
import { ThemePreference } from '../domain/types.ts';

export function useTheme(initial: ThemePreference = 'system') {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('mycash_theme') as ThemePreference | null;
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore storage errors
    }
    return initial;
  });

  useEffect(() => {
    setThemeState(initial);
  }, [initial]);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const shouldBeDark = theme === 'dark' || (theme === 'system' && media.matches);
      root.classList.toggle('dark', shouldBeDark);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', shouldBeDark ? '#121315' : '#0F2942');
      }
    };

    apply();
    media.addEventListener('change', apply);
    try {
      localStorage.setItem('mycash_theme', theme);
    } catch {
      // ignore
    }
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  return { theme, setTheme: setThemeState };
}
