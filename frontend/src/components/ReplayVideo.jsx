import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import Icon from './Icon';
import Modal from './Modal';

export const replaySupported = () => typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';

// Makes the video while the person watches it, then lets them save or share it.
export default function ReplayVideo({ activity, title, area, onClose }) {
  const { user } = useAuth();
  const [video, setVideo] = useState(null);
  const [error, setError] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stage = useRef(null);

  useEffect(() => {
    const control = new AbortController();
    let url = '', shown = null;
    setError('');
    async function make() {
      const [{ makeReplay }, bases] = await Promise.all([import('../replay.js'), api.myTerritories()]);
      if (control.signal.aborted) return;
      const facts = [`${(activity.distanceMeters / 1000).toFixed(2)} km`, area > 0 && `${Math.round(area).toLocaleString()} m\u00b2 won`].filter(Boolean).join(' \u00b7 ');
      const file = await makeReplay({ activity, bases, userId: user?.userId, title, facts, signal: control.signal,
        show: (canvas) => { shown = canvas; stage.current?.append(canvas); setDrawing(true); } });
      if (!file || control.signal.aborted) return;
      url = URL.createObjectURL(file);
      setVideo({ url, file });
    }
    make().catch((problem) => { if (!control.signal.aborted) setError(problem.message); })
      .finally(() => { shown?.remove(); setDrawing(false); });
    return () => { control.abort(); shown?.remove(); if (url) URL.revokeObjectURL(url); };
    // The activity does not change while this is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const canShare = video && navigator.canShare?.({ files: [video.file] });
  async function share() {
    try { await navigator.share({ files: [video.file] }); onClose(); }
    catch (problem) { if (problem.name !== 'AbortError') setError('Sharing did not work here. Save the video instead.'); }
  }
  return (
    <Modal title="Replay video" onClose={onClose} className="replay">
      <div className="replay-stage" ref={stage}>
        {video ? <video src={video.url} controls autoPlay loop muted playsInline aria-label="Your walk as a video" />
          : !drawing && !error && <div className="skeleton" role="status"><span>Preparing the map...</span></div>}</div>
      <p className="sheet-note" role="status">{drawing ? 'Making your video. Keep this open for 8 seconds.' : 'The map shows where your land is. Your start and finish are left out.'}</p>
      {error && <div className="notice error" role="alert">{error} {!video && <button className="ghost" onClick={() => setAttempt((value) => value + 1)}>Try again</button>}</div>}
      {video && <div className="dialog-actions">
        <a className={canShare ? 'button-link clear' : 'button-link'} href={video.url} download={video.file.name}>Save video</a>
        {canShare && <button onClick={share}><Icon name="share" size={18} /> Share</button>}</div>}
    </Modal>
  );
}
