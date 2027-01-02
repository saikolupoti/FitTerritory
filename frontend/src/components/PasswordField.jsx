import { useState } from 'react';
import Icon from './Icon';

export default function PasswordField({ value, onChange, hint, id = 'password', label = 'Password', ...input }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label htmlFor={id}><span className="muted">{label}</span></label>
      <div className="password-field">
        <input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
          required autoCapitalize="none" autoCorrect="off" spellCheck={false} {...input} />
        <button type="button" className="password-toggle" aria-pressed={shown} aria-label={id === 'password' ? 'Show password' : `Show ${label.split(',')[0].toLowerCase()}`}
          onClick={() => setShown((on) => !on)}><Icon name={shown ? 'eye-off' : 'eye'} /></button>
      </div>
      {hint && <span className="muted">{hint}</span>}
    </div>
  );
}
