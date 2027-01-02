import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UNCOUNTED, keptText } from '../activityPresentation';
import { feel } from '../feel';
import { landSize } from '../land';
import { acquireRecordingLock, deleteRecording, readRecording, saveRecording } from '../recordingStorage';
import { sendRecording } from '../sendRecording';
import Icon from './Icon';
import Modal from './Modal';

const EVERY = 30_000;
const ready = (draft) => draft?.version === 2 && draft.pending && !draft.sendError;

// Sends a walk that was finished without internet, then shows what it won.
async function sendWaiting(userId) {
  if (!ready(await readRecording(userId))) return null;
  let release;
  try { release = await acquireRecordingLock(userId); }
  catch { return null; } // the recording page or another tab is busy with it
  try {
    const draft = await readRecording(userId);
    if (!ready(draft)) return null;
    const stored = draft.readings.length;
    const save = async (pending) => { draft.pending = pending; await saveRecording(draft, stored); };
    try {
      const result = await sendRecording(draft, { ...draft.pending }, save);
      await deleteRecording(userId, draft.clientActivityId);
      return result;
    } catch (error) {
      // A refusal will not change by itself: the recording page shows it. Anything else is tried again.
      if (error.fromServer && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status)) {
        await saveRecording({ ...draft, sendError: error.message }, stored);
      }
      throw error;
    }
  } finally { release(); }
}

export default function Outbox({ userId }) {
  const nav = useNavigate();
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true, busy = false;
    const attempt = async () => {
      if (busy || document.hidden || navigator.onLine === false) return;
      busy = true;
      try {
        const sent = await sendWaiting(userId);
        if (sent && active) { setResult(sent); if (sent.territory && !sent.isReplay) feel('win'); }
      } catch (error) { console.warn('The waiting walk was not sent yet.', error.message); }
      busy = false;
    };
    attempt();
    const timer = setInterval(attempt, EVERY);
    window.addEventListener('online', attempt);
    document.addEventListener('visibilitychange', attempt);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online', attempt);
      document.removeEventListener('visibilitychange', attempt);
    };
  }, [userId]);

  if (!result) return null;
  const close = () => setResult(null), land = result.territory, refused = result.status === 'Rejected';
  const title = refused ? UNCOUNTED[result.rejectCode] || 'Your walk was not counted' : 'Your walk is in!';
  return (
    <Modal title={title} bare onClose={close} className="moment left">
      <span className={`face ${refused ? '' : 'mine'}`} aria-hidden="true"><Icon name={refused ? 'alert' : 'check'} size={28} /></span>
      <h2>{title}</h2>
      {refused ? <p>{result.rejectReason}</p> : <>
        <p>{(result.distanceMeters / 1000).toFixed(2)} km and {result.pointsEarned.toLocaleString()} points.{land && ` ${land.action === 'Captured' && land.previousOwnerUsername ? `You took land from ${land.previousOwnerUsername}` : 'You won land'}: ${landSize(land.areaSqM)}.`}</p>
        {keptText(land) && <p>{keptText(land)}</p>}
        {result.note && <p>{result.note}</p>}</>}
      <div className="dialog-actions"><button className={land ? 'secondary' : ''} onClick={close}>Done</button>
        {land && <button onClick={() => { close(); nav(`/map?base=${land.territoryId}`); }}>See my land</button>}</div>
    </Modal>
  );
}
