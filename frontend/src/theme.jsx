import { createContext, useContext, useEffect, useLayoutEffect, useState, useCallback } from 'react';

// 3-state theme: 'auto' follows the clock, 'light'/'dark' are forced.
const KEY = 'ft-theme';
const NIGHT_START = 19; // 19:00 -> dark
const DAY_START = 7;    // 07:00 -> light
const MODES = ['auto', 'light', 'dark'];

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
  const [mode, updateMode] = useState(() => {
    try {
      const stored = localStorage.getItem(KEY);
      return MODES.includes(stored) ? stored : 'auto';
    } catch (error) {
      console.warn('Unable to read the saved appearance preference.', error);
      return 'auto';
    }
  });
  const [effective, setEffective] = useState(() => resolve(mode));

  // Apply to <html data-theme> before paint to avoid a flash.
  useLayoutEffect(() => {
    const eff = resolve(mode);
    setEffective(eff);
    document.documentElement.dataset.theme = eff;
    try { localStorage.setItem(KEY, mode); } catch (error) {
      console.warn('Unable to save the appearance preference on this device.', error);
    }
  }, [mode]);

  // Schedule the local clock boundary and catch up after a suspended tab resumes.
  useEffect(() => {
    if (mode !== 'auto') return;
    let timer;
    const tick = () => {
      clearTimeout(timer);
      const eff = timeTheme();
      setEffective(eff);
      document.documentElement.dataset.theme = eff;
      const now = new Date();
      const nextHour = new Date(now);
      nextHour.setHours(now.getHours() + 1, 0, 0, 0);
      timer = setTimeout(tick, nextHour.getTime() - now.getTime());
    };
    const onVisible = () => { if (!document.hidden) tick(); };
    tick();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
    };
  }, [mode]);

  const setMode = useCallback((next) => {
    if (!MODES.includes(next)) throw new Error(`Unsupported appearance mode: ${next}`);
    updateMode(next);
  }, []);

  const cycle = useCallback(() => {
    updateMode((m) => (m === 'auto' ? 'light' : m === 'light' ? 'dark' : 'auto'));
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
