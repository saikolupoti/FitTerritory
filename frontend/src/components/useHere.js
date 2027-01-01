import { useCallback, useEffect, useRef, useState } from 'react';
import { lastPlace, locationProblem, watchMe } from '../location';

const GOOD_METERS = 50, USEFUL_METERS = 1000, LOOK_MS = 20_000, WAIT_MS = 1500;
const useful = (fix) => (fix && fix.accuracy <= USEFUL_METERS ? fix : null);

// Where the person is, for Home. It never asks for permission by itself: only when they already
// allowed it, or press the button that calls `ask`. `settled` means there is no need to wait longer.
export default function useHere() {
  const [here, setHere] = useState(() => useful(lastPlace()));
  const [settled, setSettled] = useState(Boolean(here));
  const [canAsk, setCanAsk] = useState(false);
  const [problem, setProblem] = useState('');
  const stopRef = useRef(() => {});

  const look = useCallback(() => {
    stopRef.current();
    setCanAsk(false); setProblem('');
    let shown = null;
    const stop = watchMe((fix) => {
      if (useful(fix) && (!shown || fix.accuracy <= shown.accuracy / 2)) { shown = fix; setHere(fix); setSettled(true); }
      if (fix.accuracy <= GOOD_METERS) end();
    }, (error) => { setProblem(locationProblem(error)); setCanAsk(error?.code !== 1); setSettled(true); end(); });
    const waiting = window.setTimeout(() => setSettled(true), WAIT_MS);
    const limit = window.setTimeout(() => end(), LOOK_MS);
    // watchMe can report a problem before it has returned.
    function end() { window.clearTimeout(limit); window.setTimeout(() => stop?.(), 0); }
    stopRef.current = () => { window.clearTimeout(waiting); window.clearTimeout(limit); stop(); };
  }, []);

  useEffect(() => {
    let active = true;
    const ask = () => { if (active) { setCanAsk(true); setSettled(true); } };
    if (!navigator.permissions?.query) ask();
    else navigator.permissions.query({ name: 'geolocation' }).then(({ state }) => {
      if (!active) return;
      if (state === 'granted') look(); else ask();
    }, ask);
    return () => { active = false; stopRef.current(); };
  }, [look]);

  return { here, settled, canAsk: canAsk && !here, problem: here ? '' : problem, ask: look };
}
