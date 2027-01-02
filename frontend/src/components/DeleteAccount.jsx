import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { forgetDevice } from '../push';
import { deleteRecording } from '../recordingStorage';
import Icon from './Icon';
import Modal from './Modal';
import PasswordField from './PasswordField';
import { SkeletonBlock } from './Skeleton';

const many = (count, one, more = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : more}`;

// What this browser kept for the account: an unfinished recording, the avatar, the goal and so on.
async function forgetOnThisDevice(userId) {
  await deleteRecording(userId).catch((error) => console.warn('The recording on this device could not be removed.', error.message));
  try { Object.keys(localStorage).filter((key) => key.includes(userId)).forEach((key) => localStorage.removeItem(key)); }
  catch { /* nothing was kept */ }
}

export default function DeleteAccount({ onClose }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [contents, setContents] = useState(null);
  const [sure, setSure] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.accountContents().then((value) => { if (active) setContents(value); }, (problem) => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, []);

  const close = () => { if (!busy) onClose(); };
  async function remove(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { await api.deleteAccount(password); }
    catch (problem) { setError(problem.message); setBusy(false); return; }
    await Promise.race([forgetDevice().catch(() => {}), new Promise((resolve) => { setTimeout(resolve, 2000); })]);
    await forgetOnThisDevice(user.userId);
    nav('/deleted', { replace: true, state: { gone: true } }); // that page signs out
  }

  if (!sure) return (
    <Modal title="Delete your account?" onClose={close} className="name-sheet delete-sheet">
      <p className="sheet-lead">This can't be undone, even by us.</p>
      {error ? <div className="error" role="alert">{error}</div> : !contents ? <SkeletonBlock height={240} label="Loading what will be deleted..." />
        : <ul className="goes">
          <li><Icon name="route" /><span><b>{many(contents.activities, 'walk or run', 'walks and runs')}</b>with their routes and times</span></li>
          <li><Icon name="bases" /><span><b>{many(contents.bases, 'base')}</b>{contents.bases > 0 ? 'The land becomes free for anyone to win' : 'You hold no land now'}</span></li>
          <li><Icon name="trophy" /><span><b>{many(contents.points, 'point')}</b>your streak and your badges</span></li>
          {contents.friends > 0 && <li><Icon name="users" /><span><b>{many(contents.friends, 'friend')}</b>You disappear from their lists</span></li>}
        </ul>}
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={close}>Keep it</button>
        <button type="button" className="danger" disabled={!contents} onClick={() => setSure(true)}>Continue</button>
      </div>
    </Modal>
  );

  return (
    <Modal key="sure" title="One last check" onClose={close} className="name-sheet delete-sheet">
      <form onSubmit={remove} aria-busy={busy}>
        <p className="sheet-lead">Enter your password, so nobody else can delete your account.</p>
        <PasswordField value={password} onChange={(value) => { setPassword(value); setError(''); }} autoComplete="current-password" autoFocus disabled={busy} />
        {error && <div className="error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close} disabled={busy}>Keep it</button>
          <button className="danger" disabled={busy || !password}>{busy ? 'Deleting...' : 'Delete for ever'}</button>
        </div>
      </form>
    </Modal>
  );
}
