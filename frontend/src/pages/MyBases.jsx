import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import RouteThumb from '../components/RouteThumb';

function fmtDate(s) {
  try { return new Date(s).toLocaleString(); } catch { return s; }
}
function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60), r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
function fmtPace(sec, meters) {
  if (!meters || meters < 5) return '--';
  const p = sec / (meters / 1000);
  if (!isFinite(p) || p <= 0) return '--';
  return `${fmtTime(p)} /km`;
}

export default function MyBases() {
  const nav = useNavigate();
  const [tab, setTab] = useState('bases');

  const [bases, setBases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [history, setHistory] = useState({}); // id -> items

  const [walks, setWalks] = useState([]);
  const [walksLoaded, setWalksLoaded] = useState(false);
  const [walksLoading, setWalksLoading] = useState(false);
  const [detail, setDetail] = useState(null); // selected walk for the centered card

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (tab === 'walks' && !walksLoaded) loadWalks();
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  async function load() {
    setLoading(true); setErr('');
    try {
      const list = await api.myTerritories();
      setBases(Array.isArray(list) ? list : []);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadWalks() {
    setWalksLoading(true); setErr('');
    try {
      const list = await api.myActivities(50);
      setWalks(Array.isArray(list) ? list : []);
      setWalksLoaded(true);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setWalksLoading(false);
    }
  }

  async function toggle(id) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!history[id]) {
      try {
        const h = await api.territoryHistory(id);
        setHistory((prev) => ({ ...prev, [id]: h || [] }));
      } catch {
        setHistory((prev) => ({ ...prev, [id]: [] }));
      }
    }
  }

  return (
    <div className="wrap stack">
      <div>
        <h2 className="title">My Activity</h2>
        <p className="subtitle">Your territories and the walks that claimed them.</p>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'bases' ? 'active' : ''}`} onClick={() => setTab('bases')}>
          🏰 Bases
        </button>
        <button className={`tab ${tab === 'walks' ? 'active' : ''}`} onClick={() => setTab('walks')}>
          👣 Walks
        </button>
      </div>

      {err && <div className="error">{err}</div>}

      {tab === 'bases' && (
        <>
          {loading && <div className="muted">Loading…</div>}
          {!loading && bases.length === 0 && (
            <div className="panel center muted">
              No bases yet. Walk a loop on the Map to claim your first one! 🚶
            </div>
          )}
          {bases.map((b) => (
            <div key={b.id} className="panel stack" style={{ gap: 10 }}>
              <div
                className="row base-open"
                onClick={() => nav('/map', { state: { focus: { id: b.id, lat: b.centerLat, lng: b.centerLng } } })}
                style={{ cursor: 'pointer' }}
                title="View on map"
              >
                <div className="grow">
                  <b>{b.name} <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>· view on map ›</span></b>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {b.city || 'Unknown city'} · {b.distanceBand} km band
                  </div>
                </div>
                <span className="pill">{Math.round(b.areaSqM).toLocaleString()} m²</span>
              </div>
              <div className="row" style={{ gap: 16 }}>
                <div className="stat"><b>{b.captureCount}</b><span>captures</span></div>
                <div className="stat"><b>{fmtDate(b.capturedAt).split(',')[0]}</b><span>claimed</span></div>
                <button className="ghost" style={{ marginLeft: 'auto' }} onClick={() => toggle(b.id)}>
                  {openId === b.id ? 'Hide history' : 'History'}
                </button>
              </div>

              {openId === b.id && (
                <div className="stack" style={{ gap: 6 }}>
                  {(history[b.id] || []).length === 0 && <div className="muted">No history.</div>}
                  {(history[b.id] || []).map((h) => (
                    <div key={h.id} className="item" style={{ padding: 10 }}>
                      <span className="pill">{h.action}</span>
                      <div className="grow" style={{ fontSize: 13 }}>
                        {h.action === 'Captured' && h.previousOwnerUsername
                          ? <>{h.newOwnerUsername} took it from {h.previousOwnerUsername} ({h.overlapPercentage}%)</>
                          : <>{h.newOwnerUsername}</>}
                      </div>
                      <span className="muted" style={{ fontSize: 12 }}>{fmtDate(h.capturedAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {tab === 'walks' && (
        <>
          {walksLoading && <div className="muted">Loading…</div>}
          {walksLoaded && walks.length === 0 && (
            <div className="panel center muted">
              No walks recorded yet. Hit Record and go for a walk! 👟
            </div>
          )}
          <div className="walk-grid">
            {walks.map((w) => (
              <div
                key={w.id}
                className="panel walk-row"
                onClick={() => setDetail(w)}
                style={{ cursor: 'pointer' }}
                title="View walk"
              >
                <div className="walk-thumb">
                  <RouteThumb coords={w.route} size={96} height={96} stroke={3} closeLoop={w.isClosedRoute} />
                </div>
                <div className="grow stack" style={{ gap: 8 }}>
                  <div className="row">
                    <b className="grow" style={{ fontSize: 15 }}>
                      {w.activityType === 1 ? '🏃 Run' : '🚶 Walk'}
                    </b>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {fmtDate(w.endTime || w.startTime).split(',')[0]}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 16 }}>
                    <div className="stat"><b>{(w.distanceMeters / 1000).toFixed(2)}</b><span>km</span></div>
                    <div className="stat"><b>{fmtTime(w.durationSeconds)}</b><span>time</span></div>
                    <div className="stat"><b>{fmtPace(w.durationSeconds, w.distanceMeters)}</b><span>pace</span></div>
                    <div className="stat"><b>{w.isClosedRoute ? 'Yes' : 'No'}</b><span>loop</span></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {detail && (
        <div className="result-overlay" onClick={() => setDetail(null)}>
          <div className="result-modal stack" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <b className="grow" style={{ fontSize: 17 }}>
                {detail.activityType === 1 ? '🏃 Run' : '🚶 Walk'} · {fmtDate(detail.endTime || detail.startTime).split(',')[0]}
              </b>
              <button className="ghost" onClick={() => setDetail(null)}>✕</button>
            </div>
            <div className="route-thumb-wrap">
              <RouteThumb coords={detail.route} size={240} height={170} closeLoop={detail.isClosedRoute} />
            </div>
            <div className="stat-grid">
              <div className="stat"><b>{(detail.distanceMeters / 1000).toFixed(2)}</b><span>km</span></div>
              <div className="stat"><b>{fmtTime(detail.durationSeconds)}</b><span>time</span></div>
              <div className="stat"><b>{fmtPace(detail.durationSeconds, detail.distanceMeters)}</b><span>pace</span></div>
              <div className="stat"><b>{detail.isClosedRoute ? 'Yes' : 'No'}</b><span>loop</span></div>
            </div>
            <button onClick={() => setDetail(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
