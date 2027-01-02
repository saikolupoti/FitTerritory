import { useEffect, useRef, useState } from 'react';

const LENGTH = 6;

// Six boxes drawn over one real input, so typing, pasting and the phone's "code from Mail"
// suggestion all work as usual.
export default function CodeInput({ value, onChange, bad, disabled }) {
  const ref = useRef(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => { ref.current.focus({ preventScroll: true }); }, [bad]); // also after a wrong code
  return (
    <div className={`code ${bad ? 'bad' : ''}`}>
      <input ref={ref} value={value} disabled={disabled} aria-label="6-digit code" aria-invalid={bad} inputMode="numeric"
        autoComplete="one-time-code" pattern="[0-9]*" required
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onSelect={(event) => { const end = event.target.value.length; event.target.setSelectionRange(end, end); }}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, LENGTH))} />
      {Array.from({ length: LENGTH }, (_, i) => <i key={i} aria-hidden="true"
        className={focused && i === Math.min(value.length, LENGTH - 1) ? 'now' : ''}>{value[i]}</i>)}
    </div>
  );
}
