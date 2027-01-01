import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDuration, formatPace, territoryOutcome } from '../activityPresentation';
import Icon from './Icon';
import Modal from './Modal';
import NewlyEarned from './NewlyEarned';
import RouteThumb from './RouteThumb';
import ShareCard from './ShareCard';

// Counts up to a number once, or shows it at once for people who ask for less motion.
function CountUp({ value }) {
  const [shown, setShown] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0));
  useEffect(() => {
    if (shown === value) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const part = Math.min(1, Math.max(0, now - start) / 1100);
      setShown(Math.round(value * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <><span aria-hidden="true">{shown.toLocaleString()}</span><span className="sr-only">{value.toLocaleString()}</span></>;
}

// A new claim was confirmed just now, so it is time to celebrate.
export const isWin = (result) => result?.status !== 'Rejected' && !result?.isReplay && !!result?.territory;

export default function ActivityResult({ result, coords, activityType, onClose, onAnother }) {
  const nav = useNavigate();
  const [sharing, setSharing] = useState(false);
  const outcome = territoryOutcome(result);
  const counted = result.status !== 'Rejected';
  const win = isWin(result);
  const kind = activityType === 1 ? 'Run' : 'Walk';

  return <>
    <Modal title={counted ? 'Activity saved' : 'Activity result'} onClose={onClose} className={`activity-result ${win ? 'win' : ''}`}>
      {win && <div className="confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
      <div className={`outcome-symbol ${counted ? '' : 'outcome-warning'}`}>
        <Icon name={outcome.icon} size={28} />
      </div>
      <div className="result-intro">
        <h3>{outcome.title}</h3>
        <p>{outcome.description}</p>
      </div>
      {win && <div className="win-numbers">
        <div><strong>+<CountUp value={result.pointsEarned} /></strong><span>points</span></div>
        <div><strong><CountUp value={Math.round(result.territory.areaSqM)} /></strong><span>m² in {result.territory.territoryName}</span></div>
      </div>}
      {!win && coords.length >= 2 && <div className="result-route">
        <RouteThumb coords={coords} breaks={result.routeBreaks} size={360} height={190} />
      </div>}
      {counted && !result.isReplay && <NewlyEarned result={result} />}
      <dl className={`result-metrics ${win ? 'three' : ''}`}>
        <div><dt>Distance</dt><dd>{(result.distanceMeters / 1000).toFixed(2)} <small>km</small></dd></div>
        <div><dt>Time</dt><dd>{formatDuration(result.durationSeconds)}</dd></div>
        <div><dt>Pace</dt><dd>{formatPace(result.durationSeconds, result.distanceMeters)} <small>/km</small></dd></div>
        {!win && (!result.isReplay || result.hasOriginalReceipt === true) && <div>
          <dt>{result.isReplay ? 'Points already added' : 'Points'}</dt><dd>{result.pointsEarned}</dd>
        </div>}
      </dl>
      {!win && result.territory && <div className="claim-receipt">
        <Icon name="map" />
        <div><strong>{result.territory.territoryName}</strong>
          <span>{Math.round(result.territory.areaSqM).toLocaleString()} m² when it was saved. It may have changed since.</span>
        </div>
      </div>}
      {result.note && result.note !== outcome.description && <p className="notice">{result.note}</p>}
      {counted && !result.isReplay && (result.isClosedRoute || result.streakCount > 1) && <p className="route-context">
        {[result.isClosedRoute && 'Loop bonus included.', result.streakCount > 1 && `${result.streakCount} days in a row.`].filter(Boolean).join(' ')}
      </p>}
      <div className="dialog-actions">
        {counted && <button className="secondary" onClick={() => nav('/bases', { state: { tab: result.territory ? 'bases' : 'walks' } })}>
          {result.territory ? 'My bases' : 'View activity'}
        </button>}
        {counted && coords.length >= 2
          ? <button onClick={() => setSharing(true)}><Icon name="share" size={18} /> Share</button>
          : <button onClick={onAnother}>Another activity <Icon name="arrow-right" size={18} /></button>}
      </div>
    </Modal>
    {sharing && <ShareCard activity={result} onClose={() => setSharing(false)}
      title={win && result.territory.action !== 'Defended' ? 'I claimed new ground' : `${kind} done`}
      extra={result.isReplay ? null : { value: `+${result.pointsEarned}`, label: 'points' }} />}
  </>;
}
