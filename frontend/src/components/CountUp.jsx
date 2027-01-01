import { useEffect, useState } from 'react';

export const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Counts up to a number once, or shows it at once for people who ask for less motion.
export default function CountUp({ value, ms = 1100 }) {
  const [shown, setShown] = useState(() => (lessMotion() ? value : 0));
  useEffect(() => {
    if (shown === value) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const part = Math.min(1, Math.max(0, now - start) / ms);
      setShown(Math.round(value * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <><span aria-hidden="true">{shown.toLocaleString()}</span><span className="sr-only">{value.toLocaleString()}</span></>;
}
