import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { readRecording } from '../recordingStorage';
import Icon from './Icon';

export default function RecordingRecoveryNotice({ userId }) {
  const [unfinished, setUnfinished] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      readRecording(userId).then(draft => {
        if (active) { setUnfinished(!!draft); setError(''); }
      }, failure => {
        if (active) setError(`Local recording recovery unavailable: ${failure.message}`);
      });
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('ft-recording-change', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('ft-recording-change', refresh);
    };
  }, [userId, version]);
  if (error) return <div className="home-error" role="alert">
    <p>{error}</p><button className="home-text-button" onClick={() => setVersion(value => value + 1)}>Retry recovery</button>
  </div>;
  if (!unfinished) return null;
  return <section className="home-card home-recovery" aria-label="Unfinished recording">
    <Icon name="record" size={22} /><div><strong>An unfinished activity is saved on this device.</strong>
      <p>Review the recorded portion before starting another.</p>
      <Link className="home-outline-link" to="/record">Recover recording <Icon name="arrow-right" size={16} /></Link>
    </div>
  </section>;
}
