import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { deviceEndpoint } from '../push';
import Modal from './Modal';
import PasswordField from './PasswordField';

export default function ChangePassword({ onClose }) {
  const { accept } = useAuth();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const close = () => { if (!busy) onClose(); };
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      accept(await api.changePassword(current, password, await deviceEndpoint()));
      setDone(true);
    } catch (problem) { setError(problem.message); }
    setBusy(false);
  }
  if (done) return (
    <Modal title="Password changed" onClose={onClose} className="name-sheet">
      <p className="sheet-lead" role="status">Use your new password the next time you sign in. Your other phones are signed out.</p>
      <div className="dialog-actions"><button onClick={onClose}>Done</button></div>
    </Modal>);
  return (
    <Modal title="Change password" onClose={close} className="name-sheet">
      <form className="stack" onSubmit={save} aria-busy={busy}>
        <PasswordField id="password-now" label="Password now" value={current} onChange={(value) => { setCurrent(value); setError(''); }}
          autoComplete="current-password" autoFocus maxLength={72} disabled={busy} />
        <PasswordField id="password-new" label="New password, at least 8 characters" value={password} onChange={(value) => { setPassword(value); setError(''); }}
          autoComplete="new-password" minLength={8} maxLength={72} disabled={busy} />
        <p className="sheet-lead">Your other phones will be signed out.</p>
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="dialog-actions"><button type="button" className="secondary" onClick={close} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || !current || password.length < 8}>{busy ? 'Saving...' : 'Save password'}</button></div>
      </form>
    </Modal>
  );
}
