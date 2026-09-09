import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';
import { createGpsTracker, haversine } from '../gpsFilter';
import { formatDuration, formatPace } from '../activityPresentation';
import Icon from '../components/Icon';
import Modal from '../components/Modal';
import ActivityResult from '../components/ActivityResult';
import {
  basemapStyle, applyBasemap, DEFAULT_CENTER, territoriesToGeoJSON,
  addTerritoryLayers, addRouteLayers, setRouteData, clearRoute, attachTerritoryPopup,
} from '../mapConfig';
import '../experience.css';

function pathMeters(coords) {
  let meters = 0;
  for (let i = 1; i < coords.length; i++) {
    meters += haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  }
  return meters;
}

export default function Record() {
  const { user } = useAuth();
  const { effective } = useTheme();
  const location = useLocation();
  const nav = useNavigate();
  const preset = location.state?.activityType;
  const [step, setStep] = useState(preset === 0 || preset === 1 ? 'track' : 'choose');
  const [activityType, setActivityType] = useState(preset === 1 ? 1 : 0);
  const [mode, setMode] = useState('idle');
  const [drawPoints, setDrawPoints] = useState([]);
  const [livePoints, setLivePoints] = useState([]);
  const [result, setResult] = useState(null);
  const [acceptedCoords, setAcceptedCoords] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [mapErr, setMapErr] = useState('');
  const [rules, setRules] = useState(null);
  const [rulesError, setRulesError] = useState('');
  const [rulesVersion, setRulesVersion] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const [skipped, setSkipped] = useState(0);
  const [gps, setGps] = useState({ state: 'idle', accuracy: null, lastFix: 0 });
  const [hidden, setHidden] = useState(document.hidden);
  const [discardTarget, setDiscardTarget] = useState(null);
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const watchRef = useRef(null);
  const trackerRef = useRef(null);
  const startRef = useRef(0);
  const modeRef = useRef(mode);
  const routeRef = useRef([]);
  const pendingRef = useRef(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const mapRequestRef = useRef(0);
  modeRef.current = mode;

  const liveCoords = useMemo(() => livePoints.map((p) => [p.lng, p.lat]), [livePoints]);
  const liveMeters = useMemo(() => pathMeters(liveCoords), [liveCoords]);
  const drawMeters = useMemo(() => drawPoints.length > 1
    ? pathMeters([...drawPoints, drawPoints[0]]) : 0, [drawPoints]);
  const drawn = mode === 'draw' || (mode === 'review' && pendingRef.current?.source === 'draw');
  const meters = drawn ? drawMeters : liveMeters;
  routeRef.current = acceptedCoords || (drawn ? drawPoints : liveCoords);
  const active = mode === 'live' || mode === 'draw';
  const unsaved = active || mode === 'review';
  const canFinish = mode === 'review' ||
    (mode === 'live' && livePoints.length >= 2) || (mode === 'draw' && drawPoints.length >= 3);
  const minimum = rules?.minClaimDistanceMeters;
  const progress = minimum > 0 ? Math.min(100, meters / minimum * 100) : 0;
  const staleGps = mode === 'live' && (!gps.lastFix || clock - gps.lastFix > 15000);

  const vehicleWarn = useMemo(() => {
    if (!rules || livePoints.length < 3) return false;
    const lastTime = Date.parse(livePoints[livePoints.length - 1].ts);
    let start = livePoints.length - 1;
    while (start > 0 && lastTime - Date.parse(livePoints[start - 1].ts) <= rules.speedWindowSeconds * 1000) start--;
    const seconds = (lastTime - Date.parse(livePoints[start].ts)) / 1000;
    return seconds >= 5 && pathMeters(liveCoords.slice(start)) / seconds > rules.vehicleSpeedMps;
  }, [liveCoords, livePoints, rules]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; stopWatch(); };
  }, []);

  useEffect(() => {
    let activeRequest = true;
    setRulesError('');
    api.activityRules().then((value) => {
      if (activeRequest) setRules(value);
    }).catch((error) => {
      if (activeRequest) setRulesError(`Claim rules unavailable: ${error.message}`);
    });
    return () => { activeRequest = false; };
  }, [rulesVersion]);

  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);

  useEffect(() => {
    if (!unsaved) return;
    const beforeUnload = (event) => { event.preventDefault(); event.returnValue = ''; };
    const confirmNavigation = (event) => {
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || event.defaultPrevented || event.button !== 0) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.href === window.location.href) return;
      if (savingRef.current || !window.confirm('Leave this activity? Unsaved recording points will be lost.')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', confirmNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', confirmNavigation, true);
    };
  }, [unsaved]);

  useEffect(() => {
    if (mode !== 'live') return;
    const timer = setInterval(() => {
      setClock(Date.now());
      setElapsed((Date.now() - startRef.current) / 1000);
    }, 1000);
    return () => clearInterval(timer);
  }, [mode]);

  useEffect(() => {
    if (step !== 'track') return;
    let removed = false;
    const map = new maplibregl.Map({
      container: containerRef.current, style: basemapStyle(effective),
      center: DEFAULT_CENTER, zoom: 15,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true }, trackUserLocation: false,
      showUserLocation: true, showAccuracyCircle: true,
    }), 'top-right');
    map.on('error', () => {
      if (!removed) setMapErr('Some map tiles could not load. GPS recording is independent of the basemap.');
    });
    map.on('load', () => {
      if (removed) return;
      map.resize();
      addTerritoryLayers(map);
      attachTerritoryPopup(map, maplibregl.Popup);
      addRouteLayers(map);
      setRouteData(map, routeRef.current, {
        closeLoop: modeRef.current === 'draw', showVertices: modeRef.current === 'draw',
      });
      loadTerritories();
      navigator.geolocation?.getCurrentPosition((pos) => {
        if (removed || modeRef.current !== 'idle') return;
        map.jumpTo({ center: [pos.coords.longitude, pos.coords.latitude] });
        loadTerritories();
      }, (error) => {
        if (!removed && modeRef.current === 'idle') setMapErr(`Location preview unavailable: ${error.message}. Start recording to request GPS again.`);
      }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
    });
    map.on('click', (event) => {
      if (modeRef.current === 'draw') setDrawPoints((points) => [...points, [event.lngLat.lng, event.lngLat.lat]]);
    });
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      removed = true;
      mapRequestRef.current++;
      observer.disconnect();
      stopWatch();
      map.remove();
      mapRef.current = null;
    };
  }, [step]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const update = () => applyBasemap(map, effective);
    if (map.getSource('basemap')) update();
    else map.once('style.load', update);
    return () => { map.off('style.load', update); };
  }, [effective, step]);

  useEffect(() => {
    setRouteData(mapRef.current, routeRef.current, { closeLoop: mode === 'draw', showVertices: mode === 'draw' });
  }, [liveCoords, drawPoints, mode, acceptedCoords]);

  async function loadTerritories() {
    const map = mapRef.current;
    if (!map?.getSource('territories')) return;
    const request = ++mapRequestRef.current;
    const center = map.getCenter();
    try {
      const [mine, near] = await Promise.all([
        api.myTerritories(), api.nearbyTerritories(center.lat, center.lng, 3000),
      ]);
      if (mapRef.current !== map || request !== mapRequestRef.current) return;
      const unique = new Map([...near, ...mine].map((t) => [t.id, t]));
      map.getSource('territories').setData(territoriesToGeoJSON([...unique.values()], user?.userId));
      setMapErr('');
    } catch (error) {
      if (mapRef.current === map && request === mapRequestRef.current) setMapErr(`Territory map unavailable: ${error.message}`);
    }
  }

  function stopWatch() {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
  }

  function reset() {
    stopWatch();
    pendingRef.current = null;
    setMode('idle'); setResult(null); setErr(''); setSkipped(0);
    setAcceptedCoords(null);
    setDrawPoints([]); setLivePoints([]); setElapsed(0);
    setGps({ state: 'idle', accuracy: null, lastFix: 0 });
    clearRoute(mapRef.current);
  }

  function begin(type) {
    reset();
    setActivityType(type);
    setStep('track');
  }

  function startLive() {
    if (!navigator.geolocation) { setErr('This browser does not support GPS recording.'); return; }
    reset();
    setMode('live');
    modeRef.current = 'live';
    startRef.current = Date.now();
    setClock(Date.now());
    setGps({ state: 'acquiring', accuracy: null, lastFix: 0 });
    trackerRef.current = createGpsTracker(rules ? { maxAccuracy: rules.maxAccuracyMeters } : {});
    watchRef.current = navigator.geolocation.watchPosition((pos) => {
      if (!mountedRef.current || modeRef.current !== 'live' || savingRef.current) return;
      const { latitude: lat, longitude: lng, accuracy, speed } = pos.coords;
      if (![lat, lng, accuracy].every(Number.isFinite)) {
        setGps({ state: 'weak', accuracy: null, lastFix: Date.now() });
        return;
      }
      const timestamp = pos.timestamp || Date.now();
      const out = trackerRef.current.push({ lat, lng, accuracy, speed: speed ?? 0 }, timestamp);
      setGps({ state: out.reason === 'low-accuracy' || out.reason === 'jump' ? 'weak' : 'ready',
        accuracy, lastFix: Date.now() });
      if (out.accepted) {
        setLivePoints((points) => [...points, {
          ...out.point, speed: speed ?? 0, ts: new Date(timestamp).toISOString(),
        }]);
        setErr('');
      } else if (out.reason !== 'jitter') setSkipped((count) => count + 1);
      mapRef.current?.easeTo({ center: [lng, lat], duration: 300 });
    }, (error) => {
      if (!mountedRef.current) return;
      setGps({ state: 'error', accuracy: null, lastFix: 0 });
      setErr(`GPS unavailable: ${error.message}. Check location permissions and keep this screen open.`);
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 });
  }

  function payload() {
    if (mode === 'draw') {
      const ring = [...drawPoints, drawPoints[0]];
      const start = Date.now() - (ring.length - 1) * 30000;
      return ring.map((point, index) => ({
        lat: point[1], lng: point[0], accuracy: 5, speed: 1.3,
        recordedAt: new Date(start + index * 30000).toISOString(), isMock: true,
      }));
    }
    return livePoints.map((point) => ({
      lat: point.lat, lng: point.lng, accuracy: point.accuracy, speed: point.speed,
      recordedAt: point.ts, isMock: false,
    }));
  }

  async function finish() {
    if (savingRef.current || !canFinish) return;
    savingRef.current = true;
    stopWatch();
    setErr(''); setBusy(true);
    if (!pendingRef.current) {
      pendingRef.current = { points: payload(), activityType, source: mode, id: null, uploaded: false };
    }
    setMode('review');
    modeRef.current = 'review';
    const pending = pendingRef.current;
    try {
      if (!pending.id) {
        const started = await api.startActivity(pending.activityType);
        pending.id = started.activityId;
      }
      if (!pending.uploaded) {
        await api.replacePoints(pending.id, pending.points);
        pending.uploaded = true;
      }
      const saved = await api.completeActivity(pending.id);
      if (!mountedRef.current) return;
      pendingRef.current = null;
      setResult(saved); setMode('idle'); modeRef.current = 'idle';
      const coords = saved.route || [];
      setAcceptedCoords(coords);
      setRouteData(mapRef.current, coords);
      if (coords.length && mapRef.current) {
        const bounds = new maplibregl.LngLatBounds();
        coords.forEach((point) => bounds.extend(point));
        mapRef.current.fitBounds(bounds, { padding: 50, maxZoom: 17, duration: 0 });
      }
      loadTerritories();
    } catch (error) {
      if (mountedRef.current) setErr(`Save not confirmed: ${error.message}. Your route is still here. Retry without leaving this screen.`);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  function requestExit(target) {
    if (busy) return;
    if (unsaved) setDiscardTarget(target);
    else { reset(); if (target === 'choose') setStep('choose'); }
  }

  const gpsLabel = mode === 'review' ? 'Recording stopped' : hidden ? 'Browser in background'
    : gps.state === 'error' ? 'GPS unavailable'
    : staleGps ? (gps.lastFix ? 'Waiting for GPS updates' : 'Finding your location')
    : gps.state === 'weak' ? 'Weak GPS signal' : 'GPS connected';

  if (step === 'choose') return (
    <div className="wrap recording-page stack">
      <header className="page-intro">
        <span className="eyebrow">Make your next move</span>
        <h1>Every route starts here.</h1>
        <p>Walk your usual way or try something new. Open paths count too.</p>
      </header>
      <div className="activity-choices">
        <button onClick={() => begin(0)}><span className="choice-icon"><Icon name="walk" size={32} /></span>
          <strong>Go for a walk</strong><span>Your pace. Your path.</span><Icon name="arrow-right" /></button>
        <button onClick={() => begin(1)}><span className="choice-icon"><Icon name="run" size={32} /></span>
          <strong>Head out for a run</strong><span>Find your rhythm.</span><Icon name="arrow-right" /></button>
      </div>
      <div className="recording-guide">
        <Icon name="location" /><div><strong>Keep your phone ready</strong>
          <p>Allow precise location and keep this screen open. Mobile browsers can pause GPS when locked or in the background.</p></div>
      </div>
      <div className="recording-guide">
        <Icon name="bases" /><div><strong>No loop required</strong>
          <p>Your accepted path can become ribbon territory. A qualifying loop can fill the space inside, too.</p></div>
      </div>
    </div>
  );

  return (
    <div className="wrap recording-page stack">
      <header className="record-heading">
        <button className="ghost icon-button" onClick={() => requestExit('choose')} disabled={busy} aria-label="Choose another activity">
          <Icon name="arrow-left" /></button>
        <div><span className="eyebrow">Your next stretch</span><h1>{activityType === 1 ? 'Record a run' : 'Record a walk'}</h1></div>
        <span className="activity-type-icon"><Icon name={activityType === 1 ? 'run' : 'walk'} /></span>
      </header>

      {unsaved && <section className="recording-stats" aria-label="Activity in progress">
        <div className="record-distance"><span>Distance</span><strong>{(meters / 1000).toFixed(2)}<small>km</small></strong></div>
        <div><span>Time</span><strong>{drawn ? '--' : formatDuration(elapsed)}</strong></div>
        <div><span>Pace /km</span><strong>{drawn ? '--' : formatPace(elapsed, liveMeters)}</strong></div>
      </section>}

      {(mode === 'live' || mode === 'review') && <div className={`gps-status ${gps.state === 'error' || gps.state === 'weak' || staleGps ? 'gps-waiting' : ''}`}>
        <Icon name="location" size={18} /><div><strong>{gpsLabel}</strong>
          <span>{mode === 'review' ? 'Your route is ready to save.'
            : gps.accuracy != null ? `Reported accuracy: about ${Math.ceil(gps.accuracy)} m` : 'Waiting for a reliable location fix.'}
            {skipped > 0 && ` ${skipped} unreliable readings filtered.`}</span></div>
      </div>}

      <div className="map-panel record-map-panel">
        <div className="map-toolbar">
          <span className="inline-label"><Icon name="map" size={16} />{mode === 'draw' ? 'Tap the map to draw' : 'Your route'}</span>
          <span className="grow" />
          <button className="ghost icon-button" onClick={loadTerritories} aria-label="Refresh nearby territory"><Icon name="refresh" size={18} /></button>
        </div>
        <div ref={containerRef} className="map-embed record-map" />
      </div>
      {mapErr && <div className="notice" role="status">{mapErr}</div>}

      {unsaved && <section className="claim-progress" aria-label="Estimated claim eligibility">
        <div><strong>{minimum == null ? 'Eligibility unavailable' : meters >= minimum ? 'Distance target reached' : `${Math.ceil(minimum - meters)} m to the distance target`}</strong>
          {minimum != null && <span>{Math.floor(meters)} / {minimum} m</span>}</div>
        {minimum > 0 && <progress value={progress} max={100} aria-label="Progress toward minimum claim distance" />}
        <p>Estimate only. The server checks your GPS route before confirming territory. No loop required.</p>
      </section>}
      {rulesError && <div className="notice">{rulesError} <button className="ghost" onClick={() => setRulesVersion((v) => v + 1)}>Retry rules</button></div>}
      {mode === 'live' && vehicleWarn && <div className="notice" role="status">
        Vehicle-like speed detected. The server may exclude the vehicle portion and keep only the earlier walk or run.
      </div>}
      {err && <div className="notice error" role="alert">{err}</div>}

      {!unsaved && !result && <>
        <button className="start-recording" onClick={startLive}><Icon name="record" />Start {activityType === 1 ? 'run' : 'walk'}</button>
        <p className="recording-footnote">Keep this screen open. Unsaved routes are not recoverable after leaving or refreshing.</p>
        <details className="developer-tools">
          <summary>Developer tools</summary>
          <p>Draw a test route instead of recording GPS. Drawn activities are simulated.</p>
          <button className="secondary" onClick={() => { reset(); setMode('draw'); }}>Draw test route</button>
        </details>
      </>}
      {unsaved && <div className="record-actions">
        {mode === 'draw' && <button className="secondary" onClick={() => setDrawPoints((points) => points.slice(0, -1))} disabled={busy || !drawPoints.length}>Undo point</button>}
        <button className="finish-recording" onClick={finish} disabled={!canFinish || busy}>
          <Icon name={mode === 'review' ? 'refresh' : 'stop'} />
          {busy ? 'Saving activity...' : mode === 'review' ? 'Retry save' : 'Stop & save'}
        </button>
        <button className="ghost discard-button" onClick={() => requestExit('idle')} disabled={busy}>Discard activity</button>
        {!canFinish && <p className="recording-footnote">{mode === 'draw' ? 'Add at least three points to draw a route.' : 'Move a little to record at least two GPS points.'}</p>}
      </div>}
      {result && <ActivityResult result={result} coords={result.route || []} activityType={activityType}
        onClose={() => setResult(null)} onAnother={() => { reset(); setStep('choose'); }} />}
      {discardTarget && <Modal title="Discard this activity?" onClose={() => setDiscardTarget(null)}>
        <p className="muted">Unsaved points will be lost. If a save was attempted, check your activity history before recording it again.</p>
        <div className="dialog-actions"><button className="secondary" onClick={() => setDiscardTarget(null)}>Keep activity</button>
          <button className="danger" onClick={() => {
            const target = discardTarget;
            setDiscardTarget(null); reset();
            if (target === 'choose') setStep('choose');
          }}>Discard</button></div>
      </Modal>}
    </div>
  );
}
