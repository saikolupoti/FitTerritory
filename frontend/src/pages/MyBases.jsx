import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { formatDuration, formatPace, timeAgo } from '../activityPresentation';
import BaseThumb from '../components/BaseThumb';
import RouteThumb from '../components/RouteThumb';
import Icon from '../components/Icon';
import Modal from '../components/Modal';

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

  const held = bases?.reduce((sum, base) => sum + (base.areaSqM || 0), 0) || 0;

  return (
    <div className="wrap stack">
      <h1 className="title">{tab === 'bases' ? 'Your bases' : 'Your activities'}</h1>
      <div className="tabs" role="group" aria-label="View bases or activities">
        <button className={tab === 'bases' ? 'active' : ''} aria-pressed={tab === 'bases'} onClick={() => setTab('bases')}>
          <Icon name="bases" size={18} /> Bases
        </button>
        <button className={tab === 'walks' ? 'active' : ''} aria-pressed={tab === 'walks'} onClick={() => setTab('walks')}>
          <Icon name="route" size={18} /> Activities
        </button>
      </div>
      {loading && <p className="muted" role="status">Loading your {tab === 'bases' ? 'territory' : 'activities'}...</p>}
      {err && <div className="notice error" role="alert">{err}
        <button className="ghost" onClick={() => setVersion((value) => value + 1)}>Retry</button>
      </div>}

      {tab === 'bases' && !loading && !err && <>
        {bases?.length === 0 && <div className="empty-activity">
          <Icon name="bases" size={40} /><h2>Your first base starts with a walk</h2>
          <p>Any route can claim ground. You do not need to return to your starting point.</p>
          <button onClick={() => nav('/record', { state: { activityType: 0 } })}>Start a walk <Icon name="arrow-right" size={18} /></button>
        </div>}
        {bases?.length > 0 && <p className="list-total"><strong>{Math.round(held).toLocaleString()} m²</strong> held across {bases.length} {bases.length === 1 ? 'base' : 'bases'}</p>}
        <ul className="rows">
          {bases?.map((base) => <li key={base.id}>
            <div className="base-row">
              <button className="row-button" aria-label={`Show ${base.name} on map`} onClick={() => nav('/map', {
                state: { focus: { id: base.id, lat: base.centerLat, lng: base.centerLng } },
              })}>
                <BaseThumb boundary={base.boundary} holes={base.holes} />
                <span className="grow"><strong>{base.name}</strong>
                  <span>{Math.round(base.areaSqM).toLocaleString()} m²{base.city ? ` \u00b7 ${base.city}` : ''}</span>
                  <span>Updated {timeAgo(base.capturedAt)}</span></span>
              </button>
              <button className="ghost" aria-expanded={openId === base.id} aria-label={`History of ${base.name}`} onClick={() => toggleHistory(base.id)}>
                {openId === base.id ? 'Hide' : 'History'}
              </button>
            </div>
            {openId === base.id && <div className="base-history">
              {historyLoading && <p role="status">Loading history...</p>}
              {historyError && <p className="error" role="alert">{historyError} Close and reopen history to retry.</p>}
              {!historyLoading && !historyError && history[base.id]?.length === 0 && <p>No history entries available.</p>}
              {history[base.id]?.length > 0 && <ol>
                {history[base.id].map((entry) => <li key={entry.id}>
                  <strong>{entry.action === 'Defended' ? 'Updated' : entry.action}</strong>
                  <span>{entry.newOwnerUsername}{entry.previousOwnerUsername && ` took over from ${entry.previousOwnerUsername}`}</span>
                  <time title={formatDate(entry.capturedAt, true)}>{timeAgo(entry.capturedAt)}</time>
                </li>)}
              </ol>}
            </div>}
          </li>)}
        </ul>
      </>}

      {tab === 'walks' && !loading && !err && <>
        {walks?.length === 0 && <div className="empty-activity">
          <Icon name="walk" size={40} /><h2>No activities yet</h2>
          <p>A short walk is a good place to start. Your routes will appear here.</p>
          <button onClick={() => nav('/record')}>Record an activity</button>
        </div>}
        <ul className="rows">
          {walks?.map((walk) => <li key={walk.id}>
            <button className="row-button" onClick={() => setDetail(walk)}>
              <RouteThumb coords={walk.route} breaks={walk.routeBreaks} size={64} height={64} stroke={2.5} />
              <span className="grow"><strong>{(walk.distanceMeters / 1000).toFixed(2)} km</strong>
                <span>{walk.activityType === 1 ? 'Run' : 'Walk'} &middot; {formatDuration(walk.durationSeconds)} &middot; {formatPace(walk.durationSeconds, walk.distanceMeters)} /km</span>
                <span>{timeAgo(walk.endTime || walk.startTime)}{walk.isClosedRoute && ' \u00b7 Loop bonus'}</span></span>
              <Icon name="chevron-right" size={18} />
            </button>
          </li>)}
        </ul>
        {walks?.length > 0 && <p className="list-note">Showing your latest {walks.length}</p>}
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
