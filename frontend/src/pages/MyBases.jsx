import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { isUnnamed } from '../names';
import { UNCOUNTED, formatDuration, formatPace, timeAgo } from '../activityPresentation';
import BaseTabs from '../components/BaseTabs';
import BaseThumb from '../components/BaseThumb';
import RouteThumb from '../components/RouteThumb';
import Icon from '../components/Icon';
import Modal from '../components/Modal';
import NameLand from '../components/NameLand';
import ShareCard from '../components/ShareCard';
import { SkeletonRows } from '../components/Skeleton';

function formatDate(value, withTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return withTime ? date.toLocaleString() : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function MyBases() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [lost, setLost] = useState([]);
  const [naming, setNaming] = useState(null);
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
  const [sharing, setSharing] = useState(false);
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

  useEffect(() => {
    if (tab !== 'bases') return;
    let active = true;
    api.lostLand().then((list) => { if (active) setLost(Array.isArray(list) ? list : []); })
      .catch((error) => console.warn('Lost land could not be loaded.', error.message));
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
      <BaseTabs active={tab} />
      {loading && <SkeletonRows label={`Loading your ${tab === 'bases' ? 'bases' : 'activities'}...`} />}
      {err && <div className="notice error" role="alert">{err}
        <button className="ghost" onClick={() => setVersion((value) => value + 1)}>Retry</button>
      </div>}

      {tab === 'bases' && !loading && !err && <>
        {bases?.length === 0 && <div className="empty-activity">
          <Icon name="bases" size={40} /><h2>Your first base starts with a walk</h2>
          <p>Any route can claim ground. You do not need to return to your starting point.</p>
          <button onClick={() => nav('/record')}>Start <Icon name="arrow-right" size={18} /></button>
        </div>}
        {bases?.length > 0 && <p className="list-total"><strong>{Math.round(held).toLocaleString()} m²</strong> held across {bases.length} {bases.length === 1 ? 'base' : 'bases'}</p>}
        {lost.length > 0 && <ul className="rows" aria-label="Land you lost">
          {lost.map((land) => <li key={land.territoryId + land.at} className="lost-row">
            <span className="face" aria-hidden="true"><Icon name="bases" size={22} /></span>
            <span className="grow"><strong>{land.name && !isUnnamed(land.name) ? land.name : 'Your land'}</strong><span>{land.rivalUsername} took it {timeAgo(land.at).toLowerCase()}</span></span>
            <button onClick={() => nav('/map', { state: { focus: { id: land.territoryId, lat: land.lat, lng: land.lng } } })}>Win back</button>
          </li>)}
        </ul>}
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
            <button className={`name-button ${isUnnamed(base.name) ? 'new' : ''}`} aria-label={`${isUnnamed(base.name) ? 'Name' : 'Rename'} ${base.name}`} onClick={() => setNaming(base)}>
              <Icon name="edit" size={16} /> {isUnnamed(base.name) ? 'Name it' : 'Rename'}</button>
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
          <button onClick={() => nav('/record')}>Start</button>
        </div>}
        <ul className="rows">
          {walks?.map((walk) => <li key={walk.id}>
            <button className="row-button" onClick={() => setDetail(walk)}>
              <RouteThumb coords={walk.route} breaks={walk.routeBreaks} size={64} height={64} stroke={2.5} />
              <span className="grow"><strong>{(walk.distanceMeters / 1000).toFixed(2)} km</strong>
                <span>{formatDuration(walk.durationSeconds)} &middot; {formatPace(walk.durationSeconds, walk.distanceMeters)} /km</span>
                <span>{timeAgo(walk.endTime || walk.startTime)}{walk.isClosedRoute && !walk.rejectCode && ' \u00b7 Loop bonus'}</span>
                {walk.rejectCode && <span className="uncounted">{UNCOUNTED[walk.rejectCode] || 'Not counted'}. No points or land</span>}</span>
              <Icon name="chevron-right" size={18} />
            </button>
          </li>)}
        </ul>
        {walks?.length > 0 && <p className="list-note">Showing your latest {walks.length}</p>}
      </>}

      {naming && <NameLand land={naming} username={user?.username} onClose={() => setNaming(null)} onSaved={(saved) => {
        setBases((list) => list.map((base) => (base.id === saved.id ? { ...base, name: saved.name } : base))); setNaming(null); }} />}
      {detail && <Modal title={formatDate(detail.endTime || detail.startTime)} onClose={() => setDetail(null)}>
        <div className="history-detail-heading"><Icon name="route" />
          <h3>Activity saved</h3>
        </div>
        <div className="result-route"><RouteThumb coords={detail.route} breaks={detail.routeBreaks} size={360} height={220} /></div>
        <dl className="result-metrics three">
          <div><dt>Distance</dt><dd>{(detail.distanceMeters / 1000).toFixed(2)} <small>km</small></dd></div>
          <div><dt>Time</dt><dd>{formatDuration(detail.durationSeconds)}</dd></div>
          <div><dt>Pace</dt><dd>{formatPace(detail.durationSeconds, detail.distanceMeters)} <small>/km</small></dd></div>
        </dl>
        {detail.rejectCode && <p className="notice"><strong>{UNCOUNTED[detail.rejectCode] || 'Not counted'}.</strong> {detail.rejectReason}</p>}
        {detail.isClosedRoute && !detail.rejectCode && <p className="route-context">Loop bonus included.</p>}
        <div className="dialog-actions">
          <button className="secondary" onClick={() => setDetail(null)}>Done</button>
          {!detail.rejectCode && <button onClick={() => setSharing(true)}><Icon name="share" size={18} /> Share</button>}
        </div>
      </Modal>}
      {detail && sharing && <ShareCard activity={detail} title={"Activity done"} onClose={() => setSharing(false)} />}
    </div>
  );
}
