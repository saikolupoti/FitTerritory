import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { formatDuration, formatPace } from '../activityPresentation';
import RouteThumb from '../components/RouteThumb';
import Icon from '../components/Icon';
import Modal from '../components/Modal';
import '../experience.css';

function formatDate(value, withTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return withTime ? date.toLocaleString() : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function MyBases() {
  const nav = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState(location.state?.tab === 'walks' ? 'walks' : 'bases');
  const [bases, setBases] = useState(null);
  const [walks, setWalks] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [version, setVersion] = useState(0);
  const [openId, setOpenId] = useState(null);
  const [history, setHistory] = useState({});
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [detail, setDetail] = useState(null);
  const historyRequest = useRef(0);

  useEffect(() => {
    setTab(location.state?.tab === 'walks' ? 'walks' : 'bases');
  }, [location.key]);

  useEffect(() => {
    let active = true;
    setLoading(true); setErr('');
    const request = tab === 'bases' ? api.myTerritories() : api.myActivities(50);
    request.then((list) => {
      if (active) {
        if (tab === 'bases') setBases(list);
        else setWalks(list);
      }
    }).catch((error) => {
      if (active) setErr(error.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [tab, version]);

  useEffect(() => () => { historyRequest.current++; }, []);

  async function toggleHistory(id) {
    historyRequest.current++;
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id); setHistoryError('');
    if (history[id]) { setHistoryLoading(false); return; }
    const request = historyRequest.current;
    setHistoryLoading(true);
    try {
      const entries = await api.territoryHistory(id);
      if (request === historyRequest.current) setHistory((current) => ({ ...current, [id]: entries }));
    } catch (error) {
      if (request === historyRequest.current) setHistoryError(error.message);
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }

  return (
    <div className="wrap stack">
      <header className="page-intro">
        <span className="eyebrow">Built one walk at a time</span>
        <h1>Your ground. Your progress.</h1>
        <p>Your current bases and the routes you have recorded.</p>
      </header>
      <div className="tabs" role="group" aria-label="View bases or activities">
        <button className={`tab ${tab === 'bases' ? 'active' : ''}`} aria-pressed={tab === 'bases'} onClick={() => setTab('bases')}>
          <Icon name="bases" size={18} /> Bases
        </button>
        <button className={`tab ${tab === 'walks' ? 'active' : ''}`} aria-pressed={tab === 'walks'} onClick={() => setTab('walks')}>
          <Icon name="route" size={18} /> Activities
        </button>
      </div>
      {loading && <p className="muted" role="status">Loading your {tab === 'bases' ? 'territory' : 'activities'}...</p>}
      {err && <div className="notice error" role="alert">{err}
        <button className="ghost" onClick={() => setVersion((value) => value + 1)}>Retry</button>
      </div>}

      {tab === 'bases' && !loading && !err && <>
        {bases?.length === 0 && <div className="panel empty-activity">
          <Icon name="bases" size={36} /><h3>Your first base starts with a walk.</h3>
          <p>Open routes can claim ribbon territory. You do not need to return to your starting point.</p>
          <button onClick={() => nav('/record', { state: { activityType: 0 } })}>Start a walk <Icon name="arrow-right" size={18} /></button>
        </div>}
        {bases?.map((base) => <section key={base.id} className="panel stack">
          <button className="base-summary-button" onClick={() => nav('/map', {
            state: { focus: { id: base.id, lat: base.centerLat, lng: base.centerLng } },
          })}>
            <Icon name="bases" size={26} />
            <div className="grow"><strong>{base.name}</strong><small>{base.city || 'City not set'} · View on map</small></div>
            <Icon name="chevron-right" size={18} />
          </button>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <span className="pill">{Math.round(base.areaSqM).toLocaleString()} m² held</span>
            <span className="pill">{base.captureCount} captures</span>
            <span className="muted" style={{ fontSize: 12 }}>Updated {formatDate(base.capturedAt)}</span>
          </div>
          <button className="ghost" aria-expanded={openId === base.id} onClick={() => toggleHistory(base.id)}>
            {openId === base.id ? 'Hide territory history' : 'Territory history'}
          </button>
          {openId === base.id && <div className="stack">
            {historyLoading && <p className="muted" role="status">Loading history...</p>}
            {historyError && <p className="error" role="alert">{historyError} Close and reopen history to retry.</p>}
            {!historyLoading && !historyError && history[base.id]?.length === 0 && <p className="muted">No history entries available.</p>}
            {history[base.id]?.map((entry) => <div key={entry.id} className="item" style={{ flexWrap: 'wrap' }}>
              <span className="pill">{entry.action === 'Defended' ? 'Updated' : entry.action}</span>
              <span className="grow">{entry.newOwnerUsername}{entry.previousOwnerUsername && ` took over from ${entry.previousOwnerUsername}`}</span>
              <time className="muted" style={{ fontSize: 12 }}>{formatDate(entry.capturedAt, true)}</time>
            </div>)}
          </div>}
        </section>)}
      </>}

      {tab === 'walks' && !loading && !err && <>
        {walks?.length === 0 && <div className="panel empty-activity">
          <Icon name="walk" size={36} /><h3>Make your first move.</h3>
          <p>A short walk is a good place to start. Your accepted routes will appear here.</p>
          <button onClick={() => nav('/record')}>Record an activity</button>
        </div>}
        {walks?.length > 0 && <p className="muted" style={{ fontSize: 12, margin: 0 }}>Your latest {walks.length} completed activities</p>}
        <div className="walk-grid">
          {walks?.map((walk) => <button key={walk.id} className="panel walk-row history-row" onClick={() => setDetail(walk)}>
            <div className="walk-thumb"><RouteThumb coords={walk.route} breaks={walk.routeBreaks} size={80} height={80} stroke={3} /></div>
            <div className="grow stack" style={{ gap: 8 }}>
              <div className="activity-history-head">
                <strong><Icon name={walk.activityType === 1 ? 'run' : 'walk'} size={16} />{walk.activityType === 1 ? 'Run' : 'Walk'}</strong>
                <time>{formatDate(walk.endTime || walk.startTime)}</time>
              </div>
              <div className="history-numbers">
                <div>{(walk.distanceMeters / 1000).toFixed(2)}<span>km</span></div>
                <div>{formatDuration(walk.durationSeconds)}<span>time</span></div>
                <div>{formatPace(walk.durationSeconds, walk.distanceMeters)}<span>/km</span></div>
              </div>
              <span className="history-route-type">{walk.isClosedRoute ? 'Closed-route bonus qualified' : 'Recorded route'}</span>
            </div>
          </button>)}
        </div>
      </>}

      {detail && <Modal title={formatDate(detail.endTime || detail.startTime)} onClose={() => setDetail(null)}>
        <div className="history-detail-heading"><Icon name={detail.activityType === 1 ? 'run' : 'walk'} />
          <h3>{detail.activityType === 1 ? 'Run' : 'Walk'} saved</h3>
        </div>
        <div className="result-route"><RouteThumb coords={detail.route} breaks={detail.routeBreaks} size={360} height={220} /></div>
        <dl className="result-metrics">
          <div><dt>Accepted distance</dt><dd>{(detail.distanceMeters / 1000).toFixed(2)} <small>km</small></dd></div>
          <div><dt>Activity time</dt><dd>{formatDuration(detail.durationSeconds)}</dd></div>
          <div><dt>Average pace</dt><dd>{formatPace(detail.durationSeconds, detail.distanceMeters)} <small>/km</small></dd></div>
          <div><dt>Accepted metres</dt><dd>{Math.floor(detail.distanceMeters).toLocaleString()} <small>m</small></dd></div>
        </dl>
        <p className="route-context">{detail.isClosedRoute ? 'Qualified for the closed-route bonus.' : 'Did not qualify for a closed-route bonus.'}
          {' '}This does not indicate whether a base was awarded. Open routes can claim ribbon territory too.
        </p>
        <div className="dialog-actions">
          <button className="secondary" onClick={() => { setDetail(null); setTab('bases'); }}>View current bases</button>
          <button onClick={() => setDetail(null)}>Done</button>
        </div>
      </Modal>}
    </div>
  );
}
