import { useNavigate } from 'react-router-dom';
import { formatDuration, formatPace, territoryOutcome } from '../activityPresentation';
import Icon from './Icon';
import Modal from './Modal';
import RouteThumb from './RouteThumb';

export default function ActivityResult({ result, coords, activityType, onClose, onAnother }) {
  const nav = useNavigate();
  const outcome = territoryOutcome(result);
  const counted = result.status !== 'Rejected';

  return (
    <Modal title={counted ? 'Activity saved' : 'Activity result'} onClose={onClose} className="activity-result">
      <div className={`outcome-symbol ${counted ? '' : 'outcome-warning'}`}>
        <Icon name={outcome.icon} size={28} />
      </div>
      <div className="result-intro">
        <span className="eyebrow">{outcome.label}</span>
        <h3>{outcome.title}</h3>
        <p>{outcome.description}</p>
      </div>
      {coords.length >= 2 && <div className="result-route">
        <RouteThumb coords={coords} breaks={result.routeBreaks} size={360} height={190} />
        <span>{activityType === 1 ? 'Run' : 'Walk'} route after processing</span>
      </div>}
      <dl className="result-metrics">
        <div><dt>Accepted distance</dt><dd>{(result.distanceMeters / 1000).toFixed(2)} <small>km</small></dd>
          <span className="metric-detail">{Math.floor(result.distanceMeters * 10) / 10} m accepted</span></div>
        <div><dt>Activity time</dt><dd>{formatDuration(result.durationSeconds)}</dd></div>
        {(!result.isReplay || result.hasOriginalReceipt === true) && <div>
          <dt>{result.isReplay ? 'Points from original save' : 'Points earned'}</dt><dd>{result.pointsEarned}</dd>
        </div>}
        <div><dt>Average pace</dt><dd>{formatPace(result.durationSeconds, result.distanceMeters)} <small>/km</small></dd></div>
      </dl>
      {result.territory && <div className="claim-receipt">
        <Icon name="map" />
        <div><strong>{result.territory.territoryName}</strong>
          <span>{Math.round(result.territory.areaSqM).toLocaleString()} m² in this base after the original update</span>
          {result.isReplay && <span>This is the saved receipt. Current ownership may have changed.</span>}
        </div>
      </div>}
      {result.note && result.note !== outcome.description && <p className="notice">{result.note}</p>}
      {counted && !result.isReplay && <p className="route-context">
        {result.isClosedRoute ? 'Closed-route bonus qualified.' : 'No closed-route bonus. Open routes still qualify for ribbon territory.'}
        {result.streakCount > 0 && ` ${result.streakCount}-day activity streak.`}
      </p>}
      <div className="dialog-actions">
        {counted && <button className="secondary" onClick={() => nav('/bases', { state: { tab: result.territory ? 'bases' : 'walks' } })}>
          {result.territory ? 'View my bases' : 'View activity'}
        </button>}
        <button onClick={onAnother}>Another activity <Icon name="arrow-right" size={18} /></button>
      </div>
    </Modal>
  );
}
