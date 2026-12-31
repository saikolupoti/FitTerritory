import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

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
    <div className="center-screen">
      <form className="auth-card stack" onSubmit={submit}>
        <div>
          <div className="auth-brand">Fit<span>Territory</span></div>
          <p className="subtitle" style={{ marginTop: 6, marginBottom: 4 }}>Create your account</p>
        </div>

        <label className="stack" style={{ gap: 6 }}>
          <span className="muted">Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} required minLength={2} maxLength={40} />
        </label>

        <label className="stack" style={{ gap: 6 }}>
          <span className="muted">Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>

        <label className="stack" style={{ gap: 6 }}>
          <span className="muted">Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" />
          <span className="muted">At least 8 characters.</span>
        </label>

        <label className="stack" style={{ gap: 6 }}>
          <span className="muted">City <span style={{ opacity: .6 }}>(optional)</span></span>
          <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Hyderabad" maxLength={100} />
        </label>

        {err && <div className="error">{err}</div>}

        <button disabled={busy} style={{ marginTop: 4 }}>{busy ? 'Creating…' : 'Create account'}</button>
        <div className="center muted">
          Have an account? <Link to="/login">Sign in</Link>
        </div>
      </form>
    </div>
  );
}
