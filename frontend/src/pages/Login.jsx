import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import AuthLayout from '../components/AuthLayout.jsx';

export default function Login() {
  const { login, sessionMessage } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      nav('/', { replace: true });
    } catch (ex) {
      setErr(ex.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Welcome back" onSubmit={submit}>
      <label className="stack" style={{ gap: 6 }}>
        <span className="muted">Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
      </label>

      <label className="stack" style={{ gap: 6 }}>
        <span className="muted">Password</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
      </label>

      {sessionMessage && <p className="muted" role="status">{sessionMessage}</p>}
      {err && <div className="error" role="alert">{err}</div>}

      <button disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
      <div className="auth-switch">
        No account? <Link to="/register">Create one</Link>
      </div>
    </AuthLayout>
  );
}
