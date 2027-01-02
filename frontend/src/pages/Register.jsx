import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import AuthLayout from '../components/AuthLayout.jsx';
import PasswordField from '../components/PasswordField.jsx';

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await register(username.trim(), email.trim(), password, city.trim() || null);
      nav('/', { replace: true });
    } catch (ex) {
      setErr(ex.message || 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Create your account" onSubmit={submit}>
      <label className="stack" style={{ gap: 6 }}>
        <span className="muted">Username</span>
        <input value={username} onChange={(e) => { setUsername(e.target.value); setErr(''); }} aria-invalid={/not allowed/.test(err) || undefined} required minLength={2} maxLength={40} />
      </label>

      <label className="stack" style={{ gap: 6 }}>
        <span className="muted">Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>

      <PasswordField value={password} onChange={setPassword} minLength={8} maxLength={72} autoComplete="new-password" hint="At least 8 characters." />

      <label className="stack" style={{ gap: 6 }}>
        <span className="muted">City <span style={{ opacity: .6 }}>(optional)</span></span>
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Hyderabad" maxLength={100} />
      </label>

      {err && <div className="error" role="alert">{err}</div>}

      <button disabled={busy}>{busy ? 'Creating...' : 'Create account'}</button>
      <div className="auth-switch">
        Have an account? <Link to="/login">Sign in</Link>
      </div>
    </AuthLayout>
  );
}
