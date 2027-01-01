import { useEffect, useState } from 'react';

// The map library is most of the app's code. Only the parts that draw a map load it, so every
// other screen appears without waiting for it.
function separate(load, path) {
  let Loaded = null;
  const fetch = () => load().then((module) => { Loaded = module.default; });

  if (window.location.pathname === path) fetch().catch(() => {}); // opened directly: start now, Part reports problems

  // Not React's lazy and Suspense: those hold a page back for up to half a second once a
  // placeholder has been shown.
  function Part({ waiting, ...props }) {
    const [, setReady] = useState(Boolean(Loaded));
    const [error, setError] = useState(null);
    useEffect(() => {
      if (Loaded) return;
      let active = true;
      fetch().then(() => { if (active) setReady(true); },
        (problem) => { if (active) setError(Object.assign(problem, { notLoaded: true })); });
      return () => { active = false; };
    }, []);
    if (error) throw error; // handled by LoadGuard
    return Loaded ? <Loaded {...props} /> : waiting;
  }
  return [Part, fetch];
}

export const [MapView, fetchMapView] = separate(() => import('./pages/MapView.jsx'), '/map');
export const [Record, fetchRecord] = separate(() => import('./pages/Record.jsx'), '/record');
export const [PreviewMap, fetchPreview] = separate(() => import('./components/PreviewMap.jsx'));

// Fetch them while the phone is idle: Map opens at once, and a walk can be started without signal.
export function fetchMapPages() {
  const fetchAll = () => [fetchMapView, fetchRecord, fetchPreview].forEach((get) => get().catch(() => {})); // asked for again when opened
  const idle = window.requestIdleCallback;
  const id = window.setTimeout(() => (idle ? idle(fetchAll, { timeout: 3000 }) : fetchAll()), 1500);
  return () => window.clearTimeout(id);
}
