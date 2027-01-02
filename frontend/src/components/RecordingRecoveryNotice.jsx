import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { acquireRecordingLock, readRecording } from '../recordingStorage';
import { carriedOn, kmText, recordedMeters, wasCarriedOn } from '../sendRecording';
import CarryOn from './CarryOn';
import Icon from './Icon';

// A walk that is still on this phone: waiting for internet, or not finished.
export default function RecordingRecoveryNotice({ userId }) {
  const nav = useNavigate();
  const [draft, setDraft] = useState(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      readRecording(userId).then(async (found) => {
        if (!active) return;
        setDraft(found); setError('');
        if (!found || found.pending || wasCarriedOn(found)) { if (!found) setAsking(false); return; }
        // Ask by itself when the app was opened again, but not while another tab is recording.
        try { (await acquireRecordingLock(userId))(); } catch { return; }
        if (!active) return;
        carriedOn(found);
        setAsking(true);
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
  if (!draft) return null;
  const meters = recordedMeters(draft), km = meters > 0 ? `${kmText(meters)}. ` : '';
  const go = (recover) => nav('/record', { state: { recover } });
  if (draft.pending) return <Link className="home-note" to="/record" aria-label="Waiting walk">
    <span className="note-icon" aria-hidden="true"><Icon name={draft.sendError ? 'alert' : 'clock'} size={24} /></span>
    <span className="grow"><strong>{draft.sendError ? 'Your walk needs a look' : 'Your walk is waiting'}</strong>
      <span>{km}{draft.sendError ? 'It could not be saved. Tap to see why.' : 'Sends when you are online.'}</span></span>
    <Icon name="chevron-right" size={18} />
  </Link>;
  return <>
    <button type="button" className="home-note" onClick={() => setAsking(true)}>
      <span className="note-icon" aria-hidden="true"><Icon name="walk" size={24} /></span>
      <span className="grow"><strong>Your walk is not finished</strong><span>{km}Tap to carry on or save it.</span></span>
      <Icon name="chevron-right" size={18} />
    </button>
    {asking && <CarryOn draft={draft} onContinue={() => go('continue')} onFinish={() => go('finish')} onDelete={() => go('delete')} onClose={() => setAsking(false)} />}
  </>;
}
