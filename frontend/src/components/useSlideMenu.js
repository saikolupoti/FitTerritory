import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

const START_PIXELS = 8; // less than this is a tap
const AWAY_PIXELS = 70; // this far above or below the menu, letting go changes nothing

// Sliding along the phone's menu: the glass follows the finger, and only the tab where the finger
// is lifted opens. `paths` are the tabs from left to right and `current` is the one shown now, or
// undefined. Everything happens on the element itself, so the page behind is not drawn again.
export default function useSlideMenu(paths, current) {
  const ref = useRef(null);
  const latest = useRef({});
  latest.current = { paths, current, navigate: useNavigate() };

  useEffect(() => {
    const menu = ref.current;
    const floating = window.matchMedia('(max-width: 999px)');
    let finger = null, slid = false;

    const tabs = () => latest.current.paths.map((path) => menu.querySelector(`a[href="${path}"]:not(.nav-brand)`));
    const mark = (index) => tabs().forEach((tab, i) => tab?.classList.toggle('under', i === index));
    const place = (event) => {
      const box = menu.getBoundingClientRect(), count = latest.current.paths.length, edge = 6;
      const at = (event.clientX - box.left - edge) / ((box.width - 2 * edge) / count) - 0.5;
      const away = event.clientY < box.top - AWAY_PIXELS || event.clientY > box.bottom + AWAY_PIXELS;
      return { at: Math.max(0, Math.min(count - 1, at)), away };
    };
    const rest = (index) => {
      menu.classList.remove('sliding');
      mark(-1);
      menu.style.setProperty('--tab', index ?? 2);
      finger = null;
    };

    const down = (event) => {
      slid = false;
      if (!floating.matches || !event.isPrimary || event.button !== 0) return;
      finger = { id: event.pointerId, x: event.clientX, sliding: false };
    };
    const move = (event) => {
      if (event.pointerId !== finger?.id) return;
      if (!finger.sliding) {
        if (Math.abs(event.clientX - finger.x) < START_PIXELS) return;
        finger.sliding = slid = true;
        menu.setPointerCapture(event.pointerId);
        menu.classList.add('sliding');
      }
      const { at, away } = place(event);
      menu.style.setProperty('--tab', away ? latest.current.current ?? at : at);
      mark(away ? -1 : Math.round(at));
    };
    const up = (event) => {
      if (event.pointerId !== finger?.id) return;
      if (!finger.sliding) { finger = null; return; } // a tap: the link does its work
      window.setTimeout(() => { slid = false; }, 50); // a click, if any, comes before this
      const { at, away } = place(event), index = Math.round(at);
      const { paths: to, current: from, navigate } = latest.current;
      if (away || index === from) { rest(from); return; }
      rest(index);
      navigate(to[index]);
    };
    const cancel = (event) => { if (event.pointerId === finger?.id) { if (finger.sliding) rest(latest.current.current); finger = null; } };
    // A finger starts out held by the link it touched; the menu taking over is not the end of it.
    const lost = (event) => { if (event.target === menu) cancel(event); };
    // Lifting the finger after sliding must not count as a tap as well.
    const click = (event) => { if (slid) { slid = false; event.preventDefault(); event.stopPropagation(); } };
    const drag = (event) => event.preventDefault(); // a mouse would pick up the link

    const all = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['lostpointercapture', lost], ['dragstart', drag]];
    all.forEach(([name, run]) => menu.addEventListener(name, run));
    menu.addEventListener('click', click, true);
    return () => {
      all.forEach(([name, run]) => menu.removeEventListener(name, run));
      menu.removeEventListener('click', click, true);
    };
  }, []);

  return ref;
}
