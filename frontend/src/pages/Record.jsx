import { useEffect, useRef, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { createGpsTracker } from '../gpsFilter';
import RouteThumb from '../components/RouteThumb';
import { useTheme } from '../theme.jsx';
import {
  basemapStyle, applyBasemap, DEFAULT_CENTER, territoriesToGeoJSON,
  addTerritoryLayers, addRouteLayers, setRouteData, clearRoute, attachTerritoryPopup,
} from '../mapConfig';

// Haversine distance (meters) between two [lng,lat] points.
function segMeters(a, b) {
  const R = 6371000, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]), dLng = toRad(a[0] - b[0] === 0 ? 0 : b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function pathMeters(coords) {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += segMeters(coords[i - 1], coords[i]);
  return d;
}
function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60), r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
function fmtPace(sec, meters) {
  if (meters < 5) return '--';
  const paceSecPerKm = sec / (meters / 1000);
  if (!isFinite(paceSecPerKm) || paceSecPerKm <= 0) return '--';
  return `${fmtTime(paceSecPerKm)} /km`;
}

export default function Record() {
  const { user } = useAuth();
  const { effective } = useTheme();
  const nav = useNavigate();
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const watchIdRef = useRef(null);
  const trackerRef = useRef(null);

  // step: choose (Walk/Run) -> track (map + record/draw)
  const [step, setStep] = useState('choose');
  const [activityType, setActivityType] = useState(0); // 0=Walk, 1=Run
  const [mode, setMode] = useState('idle'); // idle | draw | live
  const [drawPoints, setDrawPoints] = useState([]);
  const [livePoints, setLivePoints] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [resultCoords, setResultCoords] = useState([]);
  const [skipped, setSkipped] = useState(0);
  const [err, setErr] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [vehicleWarn, setVehicleWarn] = useState(false);
  const startTimeRef = useRef(0);

  // Live distance from GPS points (meters).
  const liveMeters = useMemo(
    () => pathMeters(livePoints.map((p) => [p.lng, p.lat])),
    [livePoints]
  );

  // Live anti-cheat hint: if the recent ~25s of movement is faster than a human
  // can run (~6.5 m/s), we flag it so the user knows a vehicle won't earn a base.
  useEffect(() => {
    if (mode !== 'live' || livePoints.length < 3) { setVehicleWarn(false); return; }
    const now = new Date(livePoints[livePoints.length - 1].ts).getTime();
    const windowMs = 25000, ceiling = 6.5; // m/s
    let start = livePoints.length - 1;
    while (start > 0 && now - new Date(livePoints[start - 1].ts).getTime() <= windowMs) start--;
    const dt = (now - new Date(livePoints[start].ts).getTime()) / 1000;
    if (dt < 5) { setVehicleWarn(false); return; }
    const coords = livePoints.slice(start).map((p) => [p.lng, p.lat]);
    setVehicleWarn(pathMeters(coords) / dt > ceiling);
  }, [livePoints, mode]);

  // Ticking timer while live-recording.
  useEffect(() => {
    if (mode !== 'live') return;
    const t = setInterval(() => setElapsed((Date.now() - startTimeRef.current) / 1000), 1000);
    return () => clearInterval(t);
  }, [mode]);

  const modeRef = useRef(mode);
  modeRef.current = mode;

  // Init the map only once we enter the tracking step (so the container exists).
  useEffect(() => {
    if (step !== 'track') return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: basemapStyle(effective),
      center: DEFAULT_CENTER,
      zoom: 15,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserLocation: true,
      showAccuracyCircle: true,
    });
    map.addControl(geolocate, 'top-right');
    geolocate.on('error', (e) =>
      setErr(`Location: ${e?.message || 'blocked'}. Allow location, or use “Draw loop”.`));

    map.on('load', () => {
      map.resize();
      setTimeout(() => { try { geolocate.trigger(); } catch { /* ignore */ } }, 400);
      // Explicitly fetch + fly to the user's real position (more reliable than trigger alone).
      navigator.geolocation?.getCurrentPosition(
        (pos) => map.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 16, essential: true }),
        (e) => setErr(`Couldn't get your location (${e.message}). Click the 🔒 in the address bar → allow location, then Refresh.`),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
      addTerritoryLayers(map);
      attachTerritoryPopup(map, maplibregl.Popup);
      addRouteLayers(map);
      loadTerritories();
    });

    map.on('click', (e) => {
      if (modeRef.current !== 'draw') return;
      setDrawPoints((prev) => [...prev, [e.lngLat.lng, e.lngLat.lat]]);
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
      map.remove();
      mapRef.current = null;
    };
  }, [step]);

  // React to theme changes by swapping the basemap tiles (light <-> dark).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) applyBasemap(map, effective);
    else map.once('load', () => applyBasemap(map, effective));
  }, [effective]);

  async function loadTerritories() {
    const map = mapRef.current;
    if (!map) return;
    const c = map.getCenter();
    try {
      const [mine, nearby] = await Promise.all([
        api.myTerritories().catch(() => []),
        api.nearbyTerritories(c.lat, c.lng, 3000).catch(() => []),
      ]);
      const byId = new Map();
      (nearby || []).forEach((t) => byId.set(t.id, t));
      (mine || []).forEach((t) => byId.set(t.id, t));
      map.getSource('territories')?.setData(territoriesToGeoJSON([...byId.values()], user?.userId));
    } catch (ex) {
      setErr(ex.message);
    }
  }

  useEffect(() => {
    const map = mapRef.current;
    setRouteData(map, drawPoints, { closeLoop: true, showVertices: true });
  }, [drawPoints]);

  useEffect(() => {
    const map = mapRef.current;
    const coords = livePoints.map((p) => [p.lng, p.lat]);
    setRouteData(map, coords, { closeLoop: false, showVertices: false });
  }, [livePoints]);

  function begin(type) {
    setActivityType(type);
    setResult(null); setErr('');
    setStep('track');
  }

  function startDraw() {
    setResult(null); setErr('');
    setDrawPoints([]); setLivePoints([]);
    setMode('draw');
  }

  function startLive() {
    setResult(null); setErr('');
    setDrawPoints([]); setLivePoints([]); setSkipped(0);
    if (!navigator.geolocation) { setErr('Geolocation not supported by this browser.'); return; }
    setMode('live');
    startTimeRef.current = Date.now();
    setElapsed(0);
    trackerRef.current = createGpsTracker();
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { longitude, latitude, accuracy, speed } = pos.coords;
        const t = pos.timestamp || Date.now();
        // Clean + smooth before storing so the drawn track matches reality.
        const out = trackerRef.current.push(
          { lat: latitude, lng: longitude, accuracy: accuracy ?? 0, speed: speed ?? 0 }, t);
        if (out.accepted) {
          setLivePoints((prev) => [...prev, {
            lng: out.point.lng, lat: out.point.lat,
            accuracy: out.point.accuracy, speed: speed ?? 0,
            ts: new Date(t).toISOString(),
          }]);
        } else if (out.reason === 'low-accuracy' || out.reason === 'jump') {
          setSkipped((n) => n + 1);
        }
        // Follow the raw fix so the map still tracks the user even while filtering.
        mapRef.current?.easeTo({ center: [longitude, latitude] });
      },
      (e) => setErr(`GPS error: ${e.message}. Tip: allow location, or use “Draw loop”.`),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );
  }

  function stopWatch() {
    if (watchIdRef.current != null) { navigator.geolocation.clearWatch(watchIdRef.current); watchIdRef.current = null; }
  }

  function resetRoute() {
    setDrawPoints([]); setLivePoints([]);
    clearRoute(mapRef.current);
  }

  function cancel() {
    stopWatch(); setMode('idle'); resetRoute();
  }

  function undo() { setDrawPoints((prev) => prev.slice(0, -1)); }

  function buildPayload() {
    const now = Date.now();
    if (mode === 'draw') {
      const ring = [...drawPoints, drawPoints[0]];
      return ring.map((p, i) => ({
        lat: p[1], lng: p[0], accuracy: 5, speed: 1.3,
        recordedAt: new Date(now + i * 30000).toISOString(), isMock: true,
      }));
    }
    const pts = livePoints.map((p) => ({
      lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: p.speed,
      recordedAt: p.ts, isMock: false,
    }));
    // Do NOT force-close the live path — the base is shaped exactly like the
    // real walk (open A→B or a natural loop). The server closes genuine loops.
    return pts;
  }

  function fitToCoords(coords) {
    const map = mapRef.current;
    if (!map || !coords.length) return;
    const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
    coords.forEach((c) => b.extend(c));
    map.fitBounds(b, { padding: 60, maxZoom: 17, duration: 800 });
  }

  async function finish() {
    setErr(''); setBusy(true);
    stopWatch();
    try {
      const points = buildPayload();
      if (points.length < 2) throw new Error('Need at least 2 GPS points to save a walk.');
      const { activityId } = await api.startActivity(activityType);
      await api.uploadPoints(activityId, points);
      const res = await api.completeActivity(activityId);
      const coords = points.map((p) => [p.lng, p.lat]);
      setResult(res);
      setResultCoords(coords);
      setMode('idle');
      // Show exactly the walked path (don't fake-close open walks) and zoom to fit.
      setRouteData(mapRef.current, coords, { closeLoop: false, showVertices: false });
      fitToCoords(coords);
      await loadTerritories();
    } catch (ex) {
      setErr(ex.message || 'Failed to submit walk');
    } finally {
      setBusy(false);
    }
  }

  const canFinish = (mode === 'draw' && drawPoints.length >= 3) ||
                    (mode === 'live' && livePoints.length >= 3);
  const recording = mode !== 'idle';

  // ---------- Step 1: choose Walk / Run ----------
  if (step === 'choose') {
    return (
      <div className="wrap stack" style={{ gap: 16 }}>
        <div>
          <h2 className="title">Record</h2>
          <p className="subtitle">Pick your activity, then trace a loop to claim ground.</p>
        </div>
        <div className="choose-grid">
          <button className="choose-card" onClick={() => begin(0)}>
            <span className="big">🚶</span>
            <b>Walk</b>
            <span className="muted">Casual loop</span>
          </button>
          <button className="choose-card" onClick={() => begin(1)}>
            <span className="big">🏃</span>
            <b>Run</b>
            <span className="muted">Go faster</span>
          </button>
        </div>
        <div className="panel muted" style={{ fontSize: 13 }}>
          💡 Tip: allow location access so the map opens on where you are. On a laptop you can
          use <b>Draw loop</b> to tap a shape instead.
        </div>
      </div>
    );
  }

  // ---------- Step 2: track (map + record/draw) ----------
  return (
    <div className="wrap stack" style={{ gap: 14 }}>
      <div className="row">
        <button className="ghost" onClick={() => { cancel(); setStep('choose'); }}>← Back</button>
        <div className="grow center">
          <b>{activityType === 0 ? '🚶 Walk' : '🏃 Run'}</b>
        </div>
        <div style={{ width: 56 }} />
      </div>

      <div className="map-panel">
        <div className="map-toolbar">
          {!recording ? (
            <>
              <div className="legend">
                <span><i className="sw green" /> You</span>
                <span><i className="sw red" /> Rivals</span>
              </div>
              <div className="grow" />
              <button className="ghost" onClick={loadTerritories} title="Refresh">↻</button>
            </>
          ) : (
            <div className="chip">
              {mode === 'live' && <span className="live" />}
              {mode === 'draw'
                ? <>✏️ Drawing · <span className="muted">{drawPoints.length} pts — tap map</span></>
                : <>Recording · <span className="muted">{livePoints.length} GPS pts</span></>}
            </div>
          )}
        </div>
        <div ref={containerRef} className="map-embed" />
      </div>

      {mode === 'live' && (
        <div className="statbar">
          <div className="stat"><b>{(liveMeters / 1000).toFixed(2)}</b><span>km</span></div>
          <div className="stat"><b>{fmtTime(elapsed)}</b><span>time</span></div>
          <div className="stat"><b>{fmtPace(elapsed, liveMeters)}</b><span>pace</span></div>
          <div className="stat"><b>{livePoints.length}</b><span>GPS pts</span></div>
          {skipped > 0 && <div className="stat"><b>{skipped}</b><span>filtered</span></div>}
        </div>
      )}

      {mode === 'live' && vehicleWarn && (
        <div className="panel error" style={{ fontSize: 13 }}>
          🚲 You're moving too fast for a walk/run. Vehicle distance won't earn a base — slow down to keep claiming ground.
        </div>
      )}

      {result && (
        <div className="result-overlay" onClick={() => setResult(null)}>
          <div className="result-modal stack" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <b className="grow" style={{ fontSize: 17 }}>
                {result.status === 'Rejected'
                  ? '🚫 Walk rejected'
                  : result.territory
                    ? `${result.territory.action}: ${result.territory.territoryName}`
                    : '✅ Walk saved'}
              </b>
              <button className="ghost" onClick={() => setResult(null)}>✕</button>
            </div>

            {result.status === 'Rejected' ? (
              <div className="error">
                {result.rejectReason || 'This activity was too fast to count. Only walking and running are allowed.'}
              </div>
            ) : (
              <>
                <div className="route-thumb-wrap">
                  <RouteThumb coords={resultCoords} size={240} height={170} closeLoop={result.isClosedRoute} />
                </div>
                <div className="stat-grid">
                  <div className="stat"><b>{(result.distanceMeters / 1000).toFixed(2)}</b><span>km</span></div>
                  <div className="stat"><b>{fmtTime(result.durationSeconds)}</b><span>time</span></div>
                  <div className="stat"><b>{fmtPace(result.durationSeconds, result.distanceMeters)}</b><span>pace</span></div>
                  <div className="stat"><b>{result.pointsEarned}</b><span>points</span></div>
                  <div className="stat"><b>{result.isClosedRoute ? 'Yes' : 'No'}</b><span>loop</span></div>
                  {result.streakCount > 0 && (
                    <div className="stat"><b>🔥 {result.streakCount}</b><span>streak</span></div>
                  )}
                  {result.territory?.overlapPercentage > 0 && (
                    <div className="stat"><b>{result.territory.overlapPercentage}%</b><span>overlap</span></div>
                  )}
                </div>
                {result.territory?.previousOwnerUsername && (
                  <div className="ok">🏴 Captured from {result.territory.previousOwnerUsername}!</div>
                )}
                {result.note && (
                  <div className="panel muted" style={{ fontSize: 13 }}>🚲 {result.note}</div>
                )}
              </>
            )}

            <div className="row">
              <button className="secondary grow" onClick={() => nav('/bases')}>View my bases</button>
              <button className="grow" onClick={() => setResult(null)}>Record another</button>
            </div>
          </div>
        </div>
      )}

      {err && <div className="panel error">{err}</div>}

      {!recording && !result && (
        <div className="row">
          <button className="record grow" onClick={startLive}><span className="rec-dot" />Record walk</button>
          <button className="secondary" onClick={startDraw}>✏️ Draw loop</button>
        </div>
      )}
      {recording && (
        <div className="row">
          <button className="danger" onClick={cancel}>Cancel</button>
          {mode === 'draw' && <button className="secondary" onClick={undo} disabled={!drawPoints.length}>Undo</button>}
          <button className="grow gold" onClick={finish} disabled={!canFinish || busy}>
            {busy ? 'Submitting…' : canFinish ? 'Finish & claim' : 'Add 3+ points'}
          </button>
        </div>
      )}
    </div>
  );
}
