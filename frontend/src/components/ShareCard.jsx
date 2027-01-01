import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatDuration, formatPace } from '../activityPresentation';
import { shareImage } from '../shareImage';
import Icon from './Icon';
import Modal from './Modal';
import ReplayVideo, { replaySupported } from './ReplayVideo';

// Shows the picture first, so nothing is shared unseen.
// Give it one activity, or a whole week.
export default function ShareCard({ activity, week, title, extra, video, onClose }) {
  const [picture, setPicture] = useState(null);
  const [error, setError] = useState('');
  const [filming, setFilming] = useState(false);

  useEffect(() => {
    let open = true;
    let url = '';
    async function make() {
      // Without bases the picture simply has no route on it.
      const bases = week ? [] : await api.myTerritories().catch(() => []);
      const active = week?.days.filter((meters) => meters > 0).length;
      const facts = week ? [
        { value: (week.distanceMeters / 1000).toFixed(1), label: 'km' },
        { value: formatDuration(week.durationSeconds), label: 'time' },
        { value: String(week.activities), label: week.activities === 1 ? 'activity' : 'activities' },
        { value: String(active), label: active === 1 ? 'active day' : 'active days' },
      ] : [
        { value: (activity.distanceMeters / 1000).toFixed(2), label: 'km' },
        { value: formatDuration(activity.durationSeconds), label: 'time' },
        { value: formatPace(activity.durationSeconds, activity.distanceMeters), label: 'per km' },
        ...(extra ? [extra] : []),
      ];
      const blob = await shareImage({ title, facts, bases, days: week?.days, route: activity?.route, breaks: activity?.routeBreaks });
      if (!open) return;
      url = URL.createObjectURL(blob);
      setPicture({ url, file: new File([blob], 'fitterritory.png', { type: 'image/png' }) });
    }
    make().catch((problem) => { if (open) setError(problem.message); });
    return () => { open = false; if (url) URL.revokeObjectURL(url); };
    // The activity does not change while this is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canShare = picture && navigator.canShare?.({ files: [picture.file] });
  async function share() {
    try {
      await navigator.share({ files: [picture.file] });
      onClose();
    } catch (problem) {
      if (problem.name !== 'AbortError') setError('Sharing did not work here. Save the picture instead.');
    }
  }

  if (filming) return <ReplayVideo activity={activity} title={video?.title || title} area={video?.area} onClose={onClose} />;
  return (
    <Modal title="Share picture" onClose={onClose} className="share-card">
      {picture ? <img src={picture.url} alt={week ? 'Your week as a picture' : 'Your activity as a picture'} width="1080" height="1350" />
        : !error && <div className="skeleton share-wait" role="status"><span className="sr-only">Making your picture...</span></div>}
      <p className="muted">{week ? 'Only your numbers. No map or place names.' : 'No map or place names. Your start and finish are left out.'}</p>
      {error && <div className="notice error" role="alert">{error}</div>}
      {picture && <div className="dialog-actions">
        <a className={canShare ? 'button-link clear' : 'button-link'} href={picture.url} download="fitterritory.png">Save picture</a>
        {canShare && <button onClick={share}><Icon name="share" size={18} /> Share</button>}
      </div>}
      {activity?.route?.length > 1 && replaySupported() && <button type="button" className="secondary film" onClick={() => setFilming(true)}><Icon name="play" size={18} /> Make a short video instead</button>}
    </Modal>
  );
}
