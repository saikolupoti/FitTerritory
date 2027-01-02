import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDuration, formatPace, territoryOutcome } from '../activityPresentation';
import Icon from './Icon';
import { useAuth } from '../auth.jsx';
import { isUnnamed } from '../names';
import Modal from './Modal';
import { wonLand } from './Moments';
import NameLand from './NameLand';
import NewlyEarned from './NewlyEarned';
import RouteThumb from './RouteThumb';
import ShareCard from './ShareCard';
import WinStage from './WinStage';

// A new claim was confirmed just now, so it is time to celebrate.
export const isWin = (result) => result?.status !== 'Rejected' && !result?.isReplay && !!result?.territory;

export default function ActivityResult({ result, coords, stage, onClose, onAnother }) {
  const nav = useNavigate();
  const { user } = useAuth();
  const [sharing, setSharing] = useState(false);
  const [naming, setNaming] = useState(false);
  const outcome = territoryOutcome(result);
  const counted = result.status !== 'Rejected';
  const win = isWin(result);
  const land = result.territory;
  function closeWin() {
    wonLand();
    if (land.action !== 'Defended' && isUnnamed(land.territoryName)) setNaming(true);
    else onClose();
  }

  if (naming) return <NameLand fresh land={{ id: land.territoryId, name: land.territoryName }} username={user?.username}
    onClose={onClose} onSaved={() => { stage.showLand(); onClose(); }} />;

  return <>
    {win ? <WinStage result={result} coords={coords} stage={stage} onClose={closeWin} onShare={() => setSharing(true)} />
    : <Modal title={counted || result.rejectCode ? 'Activity saved' : 'Activity result'} onClose={onClose} className="activity-result">
      <div className={`outcome-symbol ${counted ? '' : 'outcome-warning'}`}>
        <Icon name={outcome.icon} size={28} />
      </div>
      <div className="result-intro">
        <h3>{outcome.title}</h3>
        <p>{outcome.description}</p>
      </div>
      {coords.length >= 2 && <div className="result-route">
        <RouteThumb coords={coords} breaks={result.routeBreaks} size={360} height={190} />
      </div>}
      {counted && !result.isReplay && <NewlyEarned result={result} />}
      <dl className="result-metrics">
        <div><dt>Distance</dt><dd>{(result.distanceMeters / 1000).toFixed(2)} <small>km</small></dd></div>
        <div><dt>Time</dt><dd>{formatDuration(result.durationSeconds)}</dd></div>
        <div><dt>Pace</dt><dd>{formatPace(result.durationSeconds, result.distanceMeters)} <small>/km</small></dd></div>
        {(!result.isReplay || result.hasOriginalReceipt === true) && <div>
          <dt>{result.isReplay ? 'Points already added' : 'Points'}</dt><dd>{result.pointsEarned}</dd>
        </div>}
      </dl>
      {result.territory && <div className="claim-receipt">
        <Icon name="map" />
        <div><strong>{result.territory.territoryName}</strong>
          <span>{Math.round(result.territory.areaSqM).toLocaleString()} m² when it was saved. It may have changed since.</span>
        </div>
      </div>}
      {result.rejectCode && <p className="notice">{result.rejectReason}</p>}
      {result.note && result.note !== outcome.description && <p className="notice">{result.note}</p>}
      {counted && !result.isReplay && (result.isClosedRoute || result.streakCount > 1) && <p className="route-context">
        {[result.isClosedRoute && 'Loop bonus included.', result.streakCount > 1 && `${result.streakCount} days in a row.`].filter(Boolean).join(' ')}
      </p>}
      <div className="dialog-actions">
        {(counted || result.rejectCode) && <button className="secondary" onClick={() => nav('/bases', { state: { tab: result.territory ? 'bases' : 'walks' } })}>
          {result.territory ? 'My bases' : 'View activity'}
        </button>}
        {counted && coords.length >= 2
          ? <button onClick={() => setSharing(true)}><Icon name="share" size={18} /> Share</button>
          : <button onClick={onAnother}>Start again <Icon name="arrow-right" size={18} /></button>}
      </div>
    </Modal>}
    {sharing && <ShareCard activity={result} onClose={() => setSharing(false)}
      title={win && result.territory.action !== 'Defended' ? 'I claimed new ground' : 'Activity done'}
      video={win && land.action !== 'Defended' ? { title: `${isUnnamed(land.territoryName) ? 'This land' : land.territoryName} is mine!`, area: land.areaSqM } : null}
      extra={result.isReplay ? null : { value: `+${result.pointsEarned}`, label: 'points' }} />}
  </>;
}
