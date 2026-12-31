import { useState } from 'react';
import Icon from './Icon';

export default function PasswordField({ value, onChange, hint, ...input }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label htmlFor="password"><span className="muted">Password</span></label>
      <div className="password-field">
        <input id="password" type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
          required autoCapitalize="none" autoCorrect="off" spellCheck={false} {...input} />
        <button type="button" className="password-toggle" aria-pressed={shown} aria-label="Show password"
          onClick={() => setShown((on) => !on)}><Icon name={shown ? 'eye-off' : 'eye'} /></button>
      </div>
      {hint && <span className="muted">{hint}</span>}
    </div>
  );
}
