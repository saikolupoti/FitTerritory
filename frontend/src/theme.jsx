import { createContext, useContext, useEffect, useLayoutEffect, useState, useCallback } from 'react';

// 3-state theme: 'auto' follows the clock, 'light'/'dark' are forced.
const KEY = 'ft-theme';
const NIGHT_START = 19; // 19:00 -> dark
const DAY_START = 7;    // 07:00 -> light

// Resolve what 'auto' means right now based on local time.
export function timeTheme(d = new Date()) {
  const h = d.getHours();
  return h >= NIGHT_START || h < DAY_START ? 'dark' : 'light';
}

function resolve(mode) {
  return mode === 'auto' ? timeTheme() : mode;
}

const ThemeCtx = createContext(null);

export function ThemeProvider({ children }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; }
  });
  const [effective, setEffective] = useState(() => resolve(mode));

  // Apply to <html data-theme> before paint to avoid a flash.
  useLayoutEffect(() => {
    const eff = resolve(mode);
    setEffective(eff);
    document.documentElement.dataset.theme = eff;
    try { localStorage.setItem(KEY, mode); } catch { /* ignore */ }
  }, [mode]);

  // While in 'auto', re-check every 5 min so the theme flips at dawn/dusk.
  useEffect(() => {
    if (mode !== 'auto') return;
    const tick = () => {
      const eff = timeTheme();
      setEffective(eff);
      document.documentElement.dataset.theme = eff;
    };
    const id = setInterval(tick, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [mode]);

  const cycle = useCallback(() => {
    setMode((m) => (m === 'auto' ? 'light' : m === 'light' ? 'dark' : 'auto'));
  }, []);

  return (
    <ThemeCtx.Provider value={{ mode, effective, setMode, cycle }}>
      {children}
    </ThemeCtx.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
