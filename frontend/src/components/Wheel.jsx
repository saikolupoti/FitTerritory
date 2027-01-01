import { useEffect, useRef } from 'react';

const ROW = 44; // matches .wheel in experience.css

// A number picker that rolls like the iPhone alarm. Scrolling is the browser's own, so it has
// the right feel on a phone, and also works with a mouse wheel, a tap and the arrow keys.
export default function Wheel({ min, max, value, unit, label, onChange }) {
  const listRef = useRef(null);
  const valueRef = useRef(value);
  const aimRef = useRef(null); // where it is rolling to, so quick key presses add up
  const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tilt and fade each row by its distance from the middle.
  function shape() {
    const list = listRef.current;
    const middle = list.scrollTop / ROW;
    for (const [index, row] of [...list.querySelectorAll('span')].entries()) {
      const away = index - middle;
      const near = Math.max(-3, Math.min(3, away));
      row.style.transform = still() ? '' : `perspective(400px) rotateX(${near * -20}deg)`;
      row.style.opacity = String(Math.max(0.3, 1 - Math.abs(near) * 0.28));
      row.classList.toggle('on', Math.round(middle) === index);
    }
  }

  useEffect(() => {
    listRef.current.scrollTop = (valueRef.current - min) * ROW;
    shape();
  }, [min]);

  function scrolled() {
    shape();
    const next = Math.max(min, Math.min(max, min + Math.round(listRef.current.scrollTop / ROW)));
    if (next === aimRef.current) aimRef.current = null;
    if (next !== valueRef.current) { valueRef.current = next; onChange(next); }
  }

  function rollTo(next) {
    const aim = Math.max(min, Math.min(max, next));
    aimRef.current = aim === valueRef.current ? null : aim;
    listRef.current.scrollTo({ top: (aim - min) * ROW, behavior: still() ? 'auto' : 'smooth' });
  }

  function key(event) {
    const step = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[event.key];
    if (step) rollTo((aimRef.current ?? valueRef.current) + step);
    else if (event.key === 'Home') rollTo(min);
    else if (event.key === 'End') rollTo(max);
    else return;
    event.preventDefault();
  }

  return (
    <div className="wheel">
      <div className="wheel-list" ref={listRef} onScroll={scrolled} onKeyDown={key}
        onWheel={() => { aimRef.current = null; }} onPointerDown={() => { aimRef.current = null; }} tabIndex={0} role="spinbutton"
        aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${value} ${unit}`}>
        {Array.from({ length: max - min + 1 }, (_, i) => <span key={i} onClick={() => rollTo(min + i)}>{min + i}</span>)}
      </div>
      <b aria-hidden="true">{unit}</b>
    </div>
  );
}
