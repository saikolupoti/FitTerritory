import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import AuthLayout from '../components/AuthLayout.jsx';
import PasswordField from '../components/PasswordField.jsx';

export default function Login() {
  const { login, sessionMessage } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [canReset, setCanReset] = useState(false);

  // The server can only send codes once an email service is set up.
  useEffect(() => {
    let active = true;
    api.authOptions().then((options) => { if (active) setCanReset(options?.passwordReset === true); }, () => {});
    return () => { active = false; };
  }, []);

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

      <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
      {canReset && <Link className="forgot-link" to="/forgot" state={{ email: email.trim() }}>Forgot password?</Link>}

      {sessionMessage && <p className="muted" role="status">{sessionMessage}</p>}
      {err && <div className="error" role="alert">{err}</div>}

      <button disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
      <div className="auth-switch">
        No account? <Link to="/register">Create one</Link>
      </div>
    </AuthLayout>
  );
}
