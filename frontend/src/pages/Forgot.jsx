import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import AuthLayout from '../components/AuthLayout.jsx';
import CodeInput from '../components/CodeInput.jsx';
import Icon from '../components/Icon.jsx';
import PasswordField from '../components/PasswordField.jsx';

const WAIT = 60; // seconds between emails; the server asks for nearly as long

export default function Forgot() {
  const { accept } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(useLocation().state?.email || '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);
  const left = Math.max(0, Math.ceil(WAIT - (now - sentAt) / 1000));

  useEffect(() => {
    if (step !== 'code' || !left) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step, left]);

  async function run(action) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); } catch (problem) { setError(problem.message); }
    setBusy(false);
  }
  const send = () => run(async () => {
    await api.forgot(email.trim());
    setSentAt(Date.now()); setNow(Date.now()); setCode(''); setStep('code');
  });
  const check = () => run(async () => { await api.checkCode(email.trim(), code); setStep('password'); });
  const save = () => run(async () => {
    try { accept(await api.resetPassword(email.trim(), code, password)); }
    catch (problem) {
      if (/code|tries/i.test(problem.message)) setStep('code'); // it ran out meanwhile
      throw problem;
    }
    nav('/', { replace: true });
  });
  const submit = (action) => (event) => { event.preventDefault(); action(); };

  if (step === 'email') return (
    <AuthLayout title="Forgot your password?" onSubmit={submit(send)}>
      <p className="auth-lead">Enter your email and we'll send you a 6-digit code.</p>
      <label className="stack" style={{ gap: 6 }}>
        <span className="muted">Email</span>
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" />
      </label>
      {error && <div className="error" role="alert">{error}</div>}
      <button disabled={busy}>{busy ? 'Sending...' : 'Send code'}</button>
      <div className="auth-switch"><Link to="/login">Back to sign in</Link></div>
    </AuthLayout>
  );

  if (step === 'code') return (
    <AuthLayout title="Check your email" onSubmit={submit(check)}>
      <p className="auth-lead">If <b>{email.trim()}</b> has an account, a code is on its way. It works for 10 minutes.</p>
      <CodeInput value={code} onChange={(value) => { setCode(value); setError(''); }} bad={!!error} />
      {error && <div className="error" role="alert">{error}</div>}
      <button disabled={busy || code.length < 6}>{busy ? 'Checking...' : 'Continue'}</button>
      <div className="auth-switch">
        {left > 0 ? <span>No email? Check spam, or resend in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
          : <button type="button" className="text-button" disabled={busy} onClick={send}>Send a new code</button>}
      </div>
      <div className="auth-switch"><button type="button" className="text-button" onClick={() => { setError(''); setStep('email'); }}>Use another email</button></div>
    </AuthLayout>
  );

  return (
    <AuthLayout title="Choose a new password" onSubmit={submit(save)}>
      <input type="email" value={email.trim()} readOnly hidden autoComplete="username" />
      <PasswordField value={password} onChange={setPassword} minLength={8} maxLength={72} autoComplete="new-password" autoFocus hint="At least 8 characters" />
      <p className="auth-lead small"><Icon name="lock" size={18} /> Any other phone or computer will be signed out.</p>
      {error && <div className="error" role="alert">{error}</div>}
      <button disabled={busy}>{busy ? 'Saving...' : 'Save and sign in'}</button>
    </AuthLayout>
  );
}
