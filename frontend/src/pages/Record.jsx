import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';
import { cleanRoute, createGpsTracker, findBreaks, haversine, isGap, routeMeters } from '../gpsFilter';
import { formatDuration, formatPace } from '../activityPresentation';
import Icon from '../components/Icon';
import useMapSheet from '../components/useMapSheet.js';
import Modal from '../components/Modal';
import ActivityResult, { isWin } from '../components/ActivityResult';
import { acquireRecordingLock, deleteRecording, readRecording, saveRecording } from '../recordingStorage';
import {
  basemapStyle, applyBasemap, mapSource, restartable, DEFAULT_CENTER,
  addTerritoryLayers, addRouteLayers, setRouteData, clearRoute, attachTerritoryPopup, setMe, frameMe,
} from '../mapConfig';
import { loopHint } from '../loopHint';
import { aboutSize, metresText } from '../land';
import { landEstimate } from '../landEstimate';
import { feel, readySound } from '../feel';
import { useFriends } from '../friends';
import { TILT, landTag, setLoopLand, showBases } from '../landMap';
import { LocateControl } from '../locateControl';
import CarryOn from '../components/CarryOn';
import SafetySheet from '../components/SafetySheet';
import { carriedOn, carryOnPauses, kmText, notReached, pausedBetween, recordedMeters, sendRecording } from '../sendRecording';
import { lastPlace, locationProblem, roughNote, watchMe } from '../location';

function pathMeters(coords) {
  let meters = 0;
  for (let i = 1; i < coords.length; i++) {
    meters += haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  }
  return meters;
}

// Server rules drive the filter, so the phone and server judge a route the same way.
function gpsOptions(rules) {
  return {
    maxAccuracy: rules?.maxAccuracyMeters, maxJumpSpeed: rules?.maxJumpSpeedMps,
    gapSeconds: rules?.routeGapSeconds, gapMeters: rules?.routeGapMeters,
  };
}

// A glass message over the map, with an icon.
function MapHint({ icon, title, children }) {
  return <div className="map-hint" role="status"><span className="note-icon" aria-hidden="true"><Icon name={icon} size={24} /></span>
    <div><strong>{title}</strong><span>{children}</span></div></div>;
}

const WEAK_AFTER = 20_000;

// How far to the start, and what closing the loop would win.
function LoopMeter({ loop, land, meters, hiddenRadius }) {
  const won = loop.closed && !!land;
  const around = 2 * Math.PI * 26, part = loop.closed ? 1 : meters / (meters + loop.away);
  const [title, detail] = won ? ['Loop closed!', 'Tap Claim it to win the green land.']
    : loop.closed ? ['Make your loop wider', hiddenRadius > 0 ? `Land within about ${hiddenRadius} m of your start stays private.` : 'There is not enough space inside yet.']
      : [`${metresText(loop.away)} to close your loop`, land ? 'Get back to your start to win the green land.' : 'Walk around and back to your start to win the land inside.'];
  return (
    <div className={`loop-meter ${won ? 'closed' : ''}`}>
      <span className="loop-ring"><svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="26" />
        <circle className="part" cx="32" cy="32" r="26" strokeDasharray={`${part * around} ${around}`} /></svg>
        <Icon name={won ? 'check' : 'loop'} size={26} /></span>
      <div><strong>{title}</strong><span>{detail}</span></div>
    </div>
  );
}

export default function Record() {
  const { user } = useAuth();
  const { effective } = useTheme();
  const nav = useNavigate();
  const place = useLocation();
  const [mode, setMode] = useState('idle');
  const [drawPoints, setDrawPoints] = useState([]);
  const [livePoints, setLivePoints] = useState([]);
  const [result, setResult] = useState(null);
  const [accepted, setAccepted] = useState(null);
  const [head, setHead] = useState(null);
  const [paused, setPaused] = useState(false);
  const [following, setFollowing] = useState(true);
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
  const [discarding, setDiscarding] = useState(false);
  const [recovery, setRecovery] = useState(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [recoveryVersion, setRecoveryVersion] = useState(0);
  const [storageError, setStorageError] = useState('');
  const [storedAt, setStoredAt] = useState(0);
  const [recovered, setRecovered] = useState(false);
  const [sending, setSending] = useState(false); // a recovered walk is saved without another tap
  const [waiting, setWaiting] = useState(null); // finished without internet: { meters, offline }
  const [giant, setGiant] = useState('no'); // the giant loop message: no, now, seen
  const goodFixRef = useRef(0);
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const watchRef = useRef(null);
  const trackerRef = useRef(null);
  const startRef = useRef(0);
  const modeRef = useRef(mode);
  const routeRef = useRef({ coords: [], breaks: [] });
  const headRef = useRef(null);
  const followingRef = useRef(true);
  const savedCountRef = useRef(0);
  const pendingRef = useRef(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const mapRequestRef = useRef(0);
  const landRef = useRef([]); // every base shown on the map now
  const loopLandRef = useRef(() => {});
  const loopShownRef = useRef(false);
  const wholeLoopRef = useRef(false);
  const draftRef = useRef(null);
  const writeQueueRef = useRef(Promise.resolve());
  const releaseLockRef = useRef(null);
  const operationRef = useRef(false);
  modeRef.current = mode;
  const sheetRef = useRef(null);
  const stopPreviewRef = useRef(() => {});
  const stopLocateRef = useRef(() => {});
  const [locationNote, setLocationNote] = useState('');
  useMapSheet(mapRef, sheetRef, sheetRef, [recoveryReady, recovery]);

  const liveCoords = useMemo(() => livePoints.map((p) => [p.lng, p.lat]), [livePoints]);
  const filterOptions = useMemo(() => gpsOptions(rules), [rules]);
  const liveBreaks = useMemo(() => findBreaks(livePoints, filterOptions), [livePoints, filterOptions]);
  const liveMeters = useMemo(() => routeMeters(livePoints, liveBreaks), [livePoints, liveBreaks]);
  const drawMeters = useMemo(() => drawPoints.length > 1
    ? pathMeters([...drawPoints, drawPoints[0]]) : 0, [drawPoints]);
  const drawn = mode === 'draw' || (mode === 'review' && draftRef.current?.source === 'draw');
  const meters = drawn ? drawMeters : liveMeters;
  // While recording, the line runs all the way to the position dot.
  const last = livePoints[livePoints.length - 1];
  const tail = mode === 'live' && head && last && !isGap(last, head, filterOptions) ? [[head.lng, head.lat]] : [];
  routeRef.current = accepted || (drawn ? { coords: drawPoints, breaks: [] }
    : { coords: [...liveCoords, ...tail], breaks: liveBreaks });
  const active = mode === 'live' || mode === 'draw';
  const loop = useMemo(() => loopHint(livePoints, liveBreaks, head || undefined), [livePoints, liveBreaks, head]);
  // The land this loop could win. It follows recorded points, not every move of the dot.
  const hiddenRadius = rules?.hiddenRadiusMeters ?? 100;
  const hasLoop = mode !== 'draw' && !!loop;
  const land = useMemo(() => (hasLoop ? landEstimate(livePoints, hiddenRadius) : null), [hasLoop, livePoints, hiddenRadius]);
  const claimable = !!(loop?.closed && land);
  const winning = isWin(result);
  // A very big loop leaves other players' land alone; say so once, while it can still be changed.
  const isGiant = mode === 'live' && !!land && rules?.giantLoopSqM > 0 && land.area > rules.giantLoopSqM;
  useEffect(() => {
    if (mode !== 'live') { setGiant('no'); return; }
    if (isGiant && giant === 'no') setGiant('now');
  }, [mode, isGiant, giant]);
  useEffect(() => {
    if (giant !== 'now') return;
    const timer = setTimeout(() => setGiant('seen'), 15000);
    return () => clearTimeout(timer);
  }, [giant]);
  const chimedRef = useRef(false); // once in a walk, however often the distance to the start changes
  useEffect(() => {
    if (mode !== 'live') { chimedRef.current = false; return; }
    if (!claimable || chimedRef.current) return;
    chimedRef.current = true;
    feel('loop');
  }, [mode, claimable]);
  const friends = useFriends();
  useEffect(() => { if (landRef.current.length && !result) showBases(mapRef.current, landRef.current, user?.userId); }, [friends]); // eslint-disable-line react-hooks/exhaustive-deps

  const unsaved = active || mode === 'review';
  const canFinish = (mode === 'review' && (drawn ? drawPoints.length >= 3 : livePoints.length >= 2)) ||
    (mode === 'live' && livePoints.length >= 2) || (mode === 'draw' && drawPoints.length >= 3);
  const minimum = rules?.minClaimDistanceMeters;
  const progress = minimum > 0 ? Math.min(100, meters / minimum * 100) : 0;
  const staleGps = mode === 'live' && !paused && (!gps.lastFix || clock - gps.lastFix > 15000);

  // Readings keep coming but none is good enough, or the first good one takes long.
  const weakGps = mode === 'live' && !paused && !hidden && gps.state !== 'error' && gps.state !== 'ready' && clock - goodFixRef.current > WEAK_AFTER;

  const vehicleWarn = useMemo(() => {
    if (!rules || livePoints.length < 3) return '';
    const lastTime = Date.parse(livePoints[livePoints.length - 1].ts);
    let start = livePoints.length - 1;
    while (start > 0 && lastTime - Date.parse(livePoints[start - 1].ts) <= rules.speedWindowSeconds * 1000) start--;
    const seconds = (lastTime - Date.parse(livePoints[start].ts)) / 1000;
    const speed = seconds >= 5 ? pathMeters(liveCoords.slice(start)) / seconds : 0;
    return speed > rules.vehicleSpeedMps
      ? `This looks like a ride. After a minute above ${Math.round(rules.vehicleSpeedMps * 3.6)} km/h that part isn't counted. Your walk still is.` : '';
  }, [liveCoords, livePoints, rules]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (draftRef.current) carriedOn(draftRef.current); // left on purpose, so Home need not ask
      stopWatch();
      const release = releaseLockRef.current;
      releaseLockRef.current = null;
      if (release) writeQueueRef.current.then(release, release);
    };
  }, []);

  useEffect(() => {
    let current = true;
    setRecoveryReady(false);
    setStorageError('');
    readRecording(user.userId).then(draft => {
      if (!current) return;
      setRecovery(draft);
      setRecoveryReady(true);
    }, error => {
      if (current) setStorageError(`Recovery unavailable: ${error.message}`);
    });
    return () => { current = false; };
  }, [user.userId, recoveryVersion]);

  // The walk may be sent from elsewhere (see Outbox) while this page shows it.
  useEffect(() => {
    if (!recovery && !waiting) return;
    let current = true;
    const look = () => readRecording(user.userId).then((draft) => {
      if (!current || draft) return;
      if (waiting) nav('/', { replace: true }); else setRecovery(null);
    }, () => {});
    window.addEventListener('ft-recording-change', look);
    return () => { current = false; window.removeEventListener('ft-recording-change', look); };
  }, [recovery, waiting, user.userId, nav]);

  // Home already asked what to do with a walk that stopped.
  const chosen = place.state?.recover;
  useEffect(() => {
    if (!chosen || !recoveryReady) return;
    nav('/record', { replace: true, state: null }); // a reload must ask again
    if (!recovery || recovery.pending) return;
    if (chosen === 'continue') continueRecording();
    else if (chosen === 'finish') finishRecovered();
    else if (chosen === 'delete') setDiscarding(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, recoveryReady, recovery]);
  useEffect(() => {
    if (!sending || mode !== 'review') return;
    setSending(false);
    if (canFinish) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending, mode, canFinish]);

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

  // Phones pause GPS when the screen locks, so keep it on while recording. The
  // browser drops the lock in the background; it is requested again on return.
  useEffect(() => {
    if (mode !== 'live' || paused || hidden || !navigator.wakeLock) return;
    let ended = false;
    let lock = null;
    navigator.wakeLock.request('screen').then((value) => {
      if (ended) value.release();
      else lock = value;
    }).catch((error) => console.warn('The screen may lock while recording.', error.name));
    return () => { ended = true; lock?.release(); };
  }, [mode, paused, hidden]);

  useEffect(() => {
    if (!unsaved) return;
    const beforeUnload = (event) => { event.preventDefault(); event.returnValue = ''; };
    const confirmNavigation = (event) => {
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || event.defaultPrevented || event.button !== 0) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.href === window.location.href) return;
      const message = storageError
        ? 'Local recovery has failed. Leaving can lose your latest points. Leave anyway?'
        : 'Leave this activity? GPS will stop. You can recover the recorded portion from Record on this device.';
      if (savingRef.current || !window.confirm(message)) {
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
  }, [unsaved, storageError]);

  useEffect(() => {
    if (mode !== 'live') return;
    const timer = setInterval(() => {
      setClock(Date.now());
      setElapsed(activeSeconds());
    }, 1000);
    return () => clearInterval(timer);
  }, [mode]);

  useEffect(() => {
    if (!recoveryReady || recovery) return;
    let removed = false;
    let movedByHand = false;
    let me = null;
    const place = lastPlace();
    const map = new maplibregl.Map({
      container: containerRef.current, style: basemapStyle(effective),
      center: place ? [place.lng, place.lat] : DEFAULT_CENTER, zoom: 16, pitch: TILT,
      attributionControl: { compact: false },
    });
    mapRef.current = map;
    restartable(map, effective);
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const locate = new LocateControl({
      zoom: 16,
      // While recording, the route already knows where the person is.
      instead: () => { if (modeRef.current !== 'live') return false; follow(true); return true; },
      onFix: (fix) => {
        me = fix;
        if (modeRef.current === 'idle' && mapSource(map, 'territories')) setMe(map, fix);
        setLocationNote(roughNote(fix));
      },
      onProblem: (error) => setLocationNote(locationProblem(error)),
    });
    map.addControl(locate, 'top-right');
    stopLocateRef.current = locate.stop;
    map.on('error', () => {
      if (!removed) setMapErr('Some map tiles could not load. GPS recording is independent of the basemap.');
    });
    let drawnBefore = false;
    // Not 'load', which also waits for every map tile to download.
    map.on('style.load', () => {
      if (removed) return;
      map.resize();
      addTerritoryLayers(map);
      setMe(map, modeRef.current === 'idle' ? me : null);
      addRouteLayers(map);
      const { coords, breaks } = routeRef.current;
      setRouteData(map, coords, {
        closeLoop: modeRef.current === 'draw', showVertices: modeRef.current === 'draw', breaks,
      });
      if (coords.length && !drawnBefore) {
        const bounds = new maplibregl.LngLatBounds();
        coords.forEach(point => bounds.extend(point));
        map.fitBounds(bounds, { padding: 50, maxZoom: 17, duration: 0 });
      }
      drawnBefore = true;
      loopLandRef.current();
      loadTerritories();
    });
    attachTerritoryPopup(map, maplibregl.Popup);
    // Do not wait for the map: finding the position is the slow part.
    if (modeRef.current === 'idle') {
      setLocationNote('Finding your location...');
      let framed = null;
      stopPreviewRef.current = watchMe((fix) => {
        if (removed || modeRef.current !== 'idle') return;
        me = fix;
        if (mapSource(map, 'territories')) setMe(map, fix);
        setLocationNote(roughNote(fix));
        if (movedByHand || (framed && (framed.accuracy <= 50 || fix.accuracy > framed.accuracy / 2))) return;
        framed = fix;
        frameMe(map, fix, { zoom: 16, duration: 0 });
        loadTerritories();
      }, (error) => {
        if (!removed && modeRef.current === 'idle') setLocationNote(locationProblem(error));
      });
    }
    // Moving the map by hand stops it following until the person asks to be centred again.
    map.on('dragstart', (event) => {
      if (event.originalEvent) movedByHand = true;
      if (event.originalEvent && modeRef.current === 'live') follow(false);
    });
    map.on('click', (event) => {
      if (modeRef.current === 'draw' && !operationRef.current && !savingRef.current) {
        updateDrawPoints([...draftRef.current.drawPoints, [event.lngLat.lng, event.lngLat.lat]]);
      }
    });
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      removed = true;
      mapRequestRef.current++;
      observer.disconnect();
      stopWatch();
      stopPreviewRef.current();
      map.remove();
      mapRef.current = null;
    };
  }, [recoveryReady, recovery]);

  // The preview dot is only for before the start; recording draws its own position.
  useEffect(() => {
    if (mode === 'idle') return;
    stopPreviewRef.current();
    stopLocateRef.current();
    setLocationNote('');
    const map = mapRef.current;
    setMe(map, null);
    if (mode === 'live' && map && map.getZoom() < 15) map.jumpTo({ zoom: 16 });
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const update = () => applyBasemap(map, effective);
    if (mapSource(map, 'basemap')) update();
    else map.once('style.load', update);
    return () => { map.off('style.load', update); };
  }, [effective]);

  useEffect(() => {
    const { coords, breaks } = routeRef.current;
    setRouteData(mapRef.current, coords, { closeLoop: mode === 'draw', showVertices: mode === 'draw', breaks });
  }, [liveCoords, liveBreaks, head, drawPoints, mode, accepted]);

  // Shade the land this loop could win, with the way back to the start.
  loopLandRef.current = () => {
    const showing = mode === 'live' || (mode === 'review' && busy);
    const start = livePoints[0], now = head || last;
    setLoopLand(mapRef.current, showing ? land : null, start && now ? [[now.lng, now.lat], [start.lng, start.lat]] : null, claimable);
  };
  useEffect(() => { loopLandRef.current(); }, [land, claimable, head, mode, busy]);
  const landText = mode === 'live' && land ? claimable ? `About ${aboutSize(land.area)} to win` : `About ${aboutSize(land.area)}` : '';
  useEffect(() => {
    const map = mapRef.current;
    if (!landText || !map) return;
    const tag = landTag(map, land.label, { mark: '+', text: landText, mine: true });
    return () => tag.remove();
  }, [landText]);

  // Near the end of a loop, show all of it instead of following the dot. Only once, and never
  // while the map is moved by hand. Re-centring, or walking out of view, follows the dot again.
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.style || mode !== 'live' || !land || !loop || loop.away > 250 || loopShownRef.current || !followingRef.current) return;
    loopShownRef.current = true;
    const bounds = new maplibregl.LngLatBounds();
    livePoints.forEach((point) => bounds.extend([point.lng, point.lat]));
    const camera = map.cameraForBounds(bounds, { padding: { top: 24, bottom: 24, left: 24, right: 64 }, maxZoom: map.getZoom(), pitch: TILT });
    if (!camera || camera.zoom < 13) return; // too small to read, such as a long walk on a small phone
    wholeLoopRef.current = true;
    map.easeTo({ ...camera, duration: 700 });
  }, [land, loop, mode]);

  // Every base around a place, with the person's own.
  async function fetchLand({ lat, lng }) {
    const [mine, near] = await Promise.all([api.myTerritories(), api.nearbyTerritories(lat, lng, 3000)]);
    return [...new Map([...near, ...mine].map((base) => [base.id, base])).values()];
  }

  function showLand(list) {
    if (!list) { loadTerritories(); return; }
    mapRequestRef.current++; // an older answer must not replace this
    landRef.current = list;
    showBases(mapRef.current, list, user?.userId);
  }

  async function loadTerritories() {
    const map = mapRef.current;
    if (!mapSource(map, 'territories')) return;
    const request = ++mapRequestRef.current;
    const center = map.getCenter();
    try {
      const list = await fetchLand(center);
      if (mapRef.current !== map || request !== mapRequestRef.current) return;
      landRef.current = list;
      showBases(map, list, user?.userId);
      setMapErr('');
    } catch (error) {
      if (mapRef.current === map && request === mapRequestRef.current) setMapErr(`Territory map unavailable: ${error.message}`);
    }
  }

  function stopWatch() {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
  }

  function persistDraft(update = {}) {
    const draft = { ...draftRef.current, ...update, updatedAt: Date.now() };
    draftRef.current = draft;
    // Store only readings not stored yet; after a failed write, the next one includes them.
    const save = async () => { savedCountRef.current = await saveRecording(draft, savedCountRef.current); };
    const write = writeQueueRef.current.then(save, save);
    writeQueueRef.current = write;
    write.then(() => {
      if (mountedRef.current) { setStoredAt(draft.updatedAt); setStorageError(''); }
    }, error => {
      if (!mountedRef.current) return;
      stopWatch();
      modeRef.current = 'review';
      setMode('review');
      setStorageError(`Local recovery failed: ${error.message}. GPS has stopped. Keep this tab open and retry saving.`);
    });
    return write;
  }

  async function lockRecording() {
    if (releaseLockRef.current) return true;
    const release = await acquireRecordingLock(user.userId);
    if (!mountedRef.current) { release(); return false; }
    releaseLockRef.current = release;
    return true;
  }

  function unlockRecording() {
    releaseLockRef.current?.();
    releaseLockRef.current = null;
  }

  async function prepareRecording(source) {
    if (operationRef.current || savingRef.current) return false;
    operationRef.current = true;
    setBusy(true); setErr('');
    try {
      if (!await lockRecording()) return false;
      const existing = await readRecording(user.userId);
      if (!mountedRef.current) { unlockRecording(); return false; }
      if (existing) {
        setRecovery(existing);
        unlockRecording();
        return false;
      }
      reset();
      startRef.current = Date.now();
      draftRef.current = {
        version: 2, userId: user.userId, clientActivityId: crypto.randomUUID(),
        activityType: 0, source, startedAt: startRef.current, updatedAt: startRef.current,
        elapsedSeconds: 0, livePoints: [], readings: [], pauses: [], drawPoints: [], pending: null,
      };
      savedCountRef.current = 0;
      await persistDraft();
      return mountedRef.current;
    } catch (error) {
      if (mountedRef.current) setErr(`Cannot start recording: ${error.message}`);
      unlockRecording();
      return false;
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  async function recoverRecording() {
    if (operationRef.current) return false;
    operationRef.current = true;
    setBusy(true); setErr('');
    try {
      if (!await lockRecording()) return false;
      const draft = await readRecording(user.userId);
      if (!mountedRef.current) { unlockRecording(); return false; }
      if (!draft) {
        setRecovery(null); unlockRecording();
        return false;
      }
      savedCountRef.current = draft.readings?.length ?? 0;
      if (draft.version === 1) {
        // Saved by an older app version: its points are already smoothed, so keep them as they are.
        draft.livePoints = draft.livePoints.map(point => ({ ...point, t: Date.parse(point.ts) }));
        Object.assign(draft, {
          version: 2, smoothed: true, pauses: [],
          readings: draft.livePoints.map(point => ({ raw: point, point })),
        });
      }
      draftRef.current = draft;
      pendingRef.current = draft.pending;
      startRef.current = draft.startedAt;
      setLivePoints(draft.livePoints); setDrawPoints(draft.drawPoints);
      setElapsed(draft.elapsedSeconds); setStoredAt(draft.updatedAt);
      setRecovered(true); setRecovery(null);
      setMode('review'); modeRef.current = 'review';
      if (draft.sendError) setErr(`Save not confirmed: ${draft.sendError}`);
      return true;
    } catch (error) {
      if (mountedRef.current) setErr(`Cannot recover recording: ${error.message}`);
      unlockRecording();
      return false;
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  async function finishRecovered() {
    if (await recoverRecording()) setSending(true);
  }

  // Goes on with a walk that stopped by itself (CarryOn has checked when and where).
  async function continueRecording() {
    readySound();
    if (!navigator.geolocation) { setErr('This browser does not support GPS recording.'); return; }
    if (!await recoverRecording()) return;
    setRecovered(false);
    setPaused(false);
    setMode('live'); modeRef.current = 'live';
    setClock(Date.now());
    persistDraft({ pauses: carryOnPauses(draftRef.current) });
    trackerRef.current = createGpsTracker(filterOptions);
    startWatch();
  }

  function updateDrawPoints(points) {
    setDrawPoints(points);
    // persistDraft handles failures visibly and keeps the latest points in memory.
    persistDraft({ drawPoints: points });
  }

  function reset() {
    stopWatch();
    pendingRef.current = null;
    setMode('idle'); setResult(null); setErr(''); setSkipped(0);
    setAccepted(null); setHead(null); headRef.current = null;
    setPaused(false); follow(true);
    setDrawPoints([]); setLivePoints([]); setElapsed(0);
    loopShownRef.current = false;
    wholeLoopRef.current = false;
    setGps({ state: 'idle', accuracy: null, lastFix: 0 });
    setRecovered(false); setStoredAt(0);
    modeRef.current = 'idle';
    clearRoute(mapRef.current);
  }

  async function startLive() {
    readySound();
    if (!navigator.geolocation) { setErr('This browser does not support GPS recording.'); return; }
    if (!await prepareRecording('live')) return;
    setMode('live');
    modeRef.current = 'live';
    setClock(Date.now());
    trackerRef.current = createGpsTracker(filterOptions);
    startWatch();
  }

  function activeSeconds(now = Date.now()) {
    return Math.max(0, (now - startRef.current) / 1000 -
      pausedBetween(draftRef.current?.pauses || [], startRef.current, now));
  }

  function follow(value) {
    followingRef.current = value;
    wholeLoopRef.current = false;
    setFollowing(value);
    if (value && headRef.current) mapRef.current?.easeTo({ center: [headRef.current.lng, headRef.current.lat], duration: 300 });
  }

  function pause() {
    if (watchRef.current == null) return; // already paused (double tap)
    stopWatch();
    setPaused(true);
    persistDraft({ pauses: [...draftRef.current.pauses, [Date.now(), null]], elapsedSeconds: activeSeconds() });
  }

  function resume() {
    readySound();
    if (watchRef.current != null) return;
    persistDraft({ pauses: draftRef.current.pauses.map(([from, to]) => [from, to ?? Math.max(from, Date.now())]) });
    setPaused(false);
    setClock(Date.now());
    startWatch();
  }

  function startWatch() {
    goodFixRef.current = Date.now();
    setGps({ state: 'acquiring', accuracy: null, lastFix: 0 });
    watchRef.current = navigator.geolocation.watchPosition((pos) => {
      if (!mountedRef.current || modeRef.current !== 'live' || savingRef.current || operationRef.current) return;
      const { latitude: lat, longitude: lng, accuracy, speed } = pos.coords;
      if (![lat, lng, accuracy].every(Number.isFinite)) {
        setGps({ state: 'weak', accuracy: null, lastFix: Date.now() });
        return;
      }
      const timestamp = pos.timestamp || Date.now();
      const measured = Number.isFinite(speed) && speed >= 0 ? speed : null; // null: phone did not say
      const raw = { t: timestamp, lat, lng, accuracy, speed: measured };
      const out = trackerRef.current.push(raw, timestamp);
      setGps({ state: out.reason === 'locking' ? 'locking' : out.position ? 'ready' : 'weak',
        accuracy, lastFix: Date.now() });
      const point = out.accepted
        ? { ...out.point, speed: measured ?? 0, t: timestamp, ts: new Date(timestamp).toISOString() } : null;
      const draft = draftRef.current;
      draft.readings.push({ raw, point });
      if (point) {
        draft.livePoints = [...draft.livePoints, point];
        setLivePoints(draft.livePoints);
        setErr('');
      } else if (!out.position && out.reason !== 'locking') setSkipped((count) => count + 1);
      persistDraft({ elapsedSeconds: activeSeconds() });
      if (!out.position) return;
      goodFixRef.current = Date.now();
      headRef.current = { ...out.position, t: timestamp };
      setHead(headRef.current);
      const map = mapRef.current;
      // Follow the smoothed dot, but never fight a pinch-zoom.
      if (wholeLoopRef.current && map && !map.isMoving() && !map.getBounds().contains([out.position.lng, out.position.lat])) wholeLoopRef.current = false;
      if (map && followingRef.current && !wholeLoopRef.current && !map.isZooming()) {
        map.easeTo({ center: [out.position.lng, out.position.lat], duration: 300 });
      }
    }, (error) => {
      if (!mountedRef.current) return;
      // No answer in time is a weak signal, not a problem with permissions.
      if (error.code === 3) { setGps((now) => ({ ...now, state: 'weak' })); return; }
      setGps({ state: 'error', accuracy: null, lastFix: 0 });
      setErr(`GPS unavailable: ${error.message}. Check location permissions and keep this screen open.`);
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 });
  }

  function payload() {
    if (drawn) {
      const ring = [...drawPoints, drawPoints[0]];
      const start = draftRef.current.updatedAt - (ring.length - 1) * 30000;
      return ring.map((point, index) => ({
        lat: point[1], lng: point[0], accuracy: 5, speed: 1.3,
        recordedAt: new Date(start + index * 30000).toISOString(), isMock: true,
      }));
    }
    // Clean the whole recording again now that it is complete; keep the live route if that fails.
    const cleaned = draftRef.current.smoothed ? []
      : cleanRoute(draftRef.current.readings.map((entry) => entry.raw), filterOptions);
    return (cleaned.length >= 2 ? cleaned : livePoints).map((point) => ({
      lat: point.lat, lng: point.lng, accuracy: point.accuracy, speed: point.speed ?? 0,
      recordedAt: new Date(point.t).toISOString(), isMock: false,
    }));
  }

  async function finish() {
    readySound();
    if (savingRef.current || !canFinish) return;
    savingRef.current = true;
    stopWatch();
    setErr(''); setBusy(true);
    if (!pendingRef.current) {
      pendingRef.current = { points: payload(), activityType: draftRef.current.activityType, source: draftRef.current.source, id: null, uploaded: false };
    }
    setMode('review');
    setPaused(false);
    modeRef.current = 'review';
    const pending = pendingRef.current;
    try {
      await persistDraft({ pending: { ...pending }, sendError: undefined, elapsedSeconds: elapsed });
      if (!mountedRef.current) return;
      const saved = await sendRecording(draftRef.current, pending, (next) => persistDraft({ pending: next }), () => mountedRef.current);
      if (!saved) return;
      await deleteRecording(user.userId, draftRef.current.clientActivityId);
      draftRef.current = null;
      unlockRecording();
      if (!mountedRef.current) return;
      pendingRef.current = null;
      setResult(saved); setMode('idle'); modeRef.current = 'idle';
      const coords = saved.route || [];
      setAccepted({ coords, breaks: saved.routeBreaks || [] });
      setRouteData(mapRef.current, coords, { breaks: saved.routeBreaks || [] });
      if (isWin(saved)) { mapRequestRef.current++; return; } // the win shows the new land itself
      if (coords.length && mapRef.current) {
        const bounds = new maplibregl.LngLatBounds();
        coords.forEach((point) => bounds.extend(point));
        mapRef.current.fitBounds(bounds, { padding: 50, maxZoom: 17, duration: 0 });
      }
      loadTerritories();
    } catch (error) {
      if (mountedRef.current && notReached(error) && !storageError) {
        // Safe on the phone. The Outbox sends it, so let go of it here.
        const meters = drawn ? drawMeters : recordedMeters(draftRef.current);
        draftRef.current = null; pendingRef.current = null;
        setMode('idle'); modeRef.current = 'idle';
        unlockRecording();
        setWaiting({ meters, offline: error instanceof TypeError });
        return;
      }
      if (mountedRef.current) setErr(`Save not confirmed: ${error.message}. Retry saving this same activity. ${storageError ? 'Keep this tab open until local recovery works again.' : 'Your recorded route is backed up on this device.'}`);
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  function goBack() {
    if (busy) return;
    if (unsaved) setDiscarding(true);
    else if (window.history.state?.idx > 0) nav(-1);
    else nav('/');
  }

  async function discardRecording() {
    if (operationRef.current || savingRef.current) return;
    operationRef.current = true;
    setBusy(true); setErr('');
    try {
      if (!await lockRecording()) return;
      stopWatch();
      if (unsaved) { modeRef.current = 'review'; setMode('review'); }
      // Pending writes must settle before deletion, otherwise they can recreate the draft.
      await Promise.allSettled([writeQueueRef.current]);
      await deleteRecording(user.userId, draftRef.current?.clientActivityId || recovery?.clientActivityId);
      unlockRecording();
      if (!mountedRef.current) return;
      draftRef.current = null;
      setDiscarding(false); setRecovery(null); setRecoveryReady(true); setStorageError('');
      reset();
    } catch (error) {
      if (mountedRef.current) setErr(`Cannot discard local recording: ${error.message}`);
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  const gpsLabel = mode === 'review' ? 'Recording stopped' : paused ? 'Paused' : hidden ? 'Browser in background'
    : gps.state === 'error' ? 'GPS unavailable'
    : staleGps ? (gps.lastFix ? 'Waiting for GPS updates' : 'Finding your location')
    : gps.state === 'locking' ? 'Getting a steady GPS signal'
    : gps.state === 'weak' ? 'Weak GPS signal' : 'GPS connected';

  const discardDialog = discarding && <Modal title="Discard this activity?" onClose={() => { if (!busy) setDiscarding(false); }}>
    <p className="muted">This removes the local backup for this account. If a save was attempted, the server may already
      have completed it; discarding does not undo rewards. Check your activity history before recording the route again.</p>
    <div className="dialog-actions"><button className="secondary" disabled={busy} onClick={() => setDiscarding(false)}>Keep activity</button>
      <button className="danger" disabled={busy} onClick={discardRecording}>{busy ? 'Discarding...' : 'Discard'}</button></div>
  </Modal>;

  if (!recoveryReady || recovery) return (
    <div className="wrap recording-page stack">
      <header className="page-intro"><span className="eyebrow">On this phone</span>
        <h1>{!recovery ? 'Checking for a saved walk' : recovery.pending ? recovery.sendError ? 'Your walk needs a look' : 'Your walk is waiting' : 'Your walk is not finished'}</h1>
        {recovery && <p>{recovery.source === 'live' && `${kmText(recordedMeters(recovery))}. `}{recovery.sendError ? 'The server did not accept it.'
          : recovery.pending ? 'It sends by itself when you are online. Within 24 hours it can still win land.' : 'It is safe on this phone.'}</p>}
      </header>
      {recovery?.pending && <>
        {recovery.sendError && <div className="notice error">{recovery.sendError}</div>}
        <button onClick={finishRecovered} disabled={busy}>{recovery.sendError ? 'Try again' : 'Send now'}</button></>}
      {storageError && <div className="notice error" role="alert">{storageError}</div>}
      {err && <div className="notice error" role="alert">{err}</div>}
      {!recoveryReady && !storageError && <p role="status">Looking on this phone...</p>}
      {storageError && <button className="secondary" onClick={() => setRecoveryVersion(value => value + 1)}>Retry recovery</button>}
      {(recovery?.pending || storageError) && <button className="ghost" disabled={busy} onClick={() => setDiscarding(true)}>Delete this walk</button>}
      {recovery && !recovery.pending && !discarding && !chosen && <CarryOn draft={recovery} busy={busy} onContinue={continueRecording}
        onFinish={finishRecovered} onDelete={() => setDiscarding(true)} onClose={() => nav('/')} />}
      {discardDialog}
    </div>
  );

  const gpsWaiting = gps.state === 'error' || gps.state === 'weak' || gps.state === 'locking' || staleGps;

  return (
    <div className={`map-page ${unsaved ? 'recording' : ''} ${winning ? 'winning' : ''} ${mode === 'live' && claimable ? 'claimable' : ''}`}>
      <div ref={containerRef} className="map-fill" role="region" aria-label="Map of your route" />

      <div className="map-head">
        <button className="icon-button" onClick={goBack} disabled={busy} aria-label="Back"><Icon name="arrow-left" /></button>
        <div className="map-title">
          <h1>{mode === 'draw' ? 'Tap the map to draw' : unsaved ? 'Recording' : 'Ready to go?'}</h1>
          {(mode === 'live' || mode === 'review') && <span role="status"
            className={`track-gps ${mode === 'review' || paused ? 'off' : gpsWaiting ? 'waiting' : ''}`}>{gpsLabel}</span>}
        </div>
        {mode === 'live' && !following
          ? <button className="icon-button end" onClick={() => follow(true)} aria-label="Re-centre"><Icon name="location" /></button>
          : <button className="icon-button end" onClick={loadTerritories} aria-label="Refresh nearby territory"><Icon name="refresh" /></button>}
      </div>

      <div className="map-alerts">
        {storageError && <div className="notice error" role="alert">{storageError}</div>}
        {err && <div className="notice error" role="alert">{err}</div>}
        {giant === 'now' && <MapHint icon="loop" title="That is a giant loop">You win the free land. Players inside keep theirs.</MapHint>}
        {weakGps && <MapHint icon="gps-weak" title="GPS is weak here">Tall buildings can do this. Move to a more open place.</MapHint>}
        {mode === 'live' && vehicleWarn && <div className="notice" role="status">{vehicleWarn}</div>}
        {locationNote && <div className="notice" role="status">{locationNote}</div>}
        {mapErr && <div className="notice" role="status">{mapErr}</div>}
        {rulesError && <div className="notice">{rulesError} <button className="ghost" onClick={() => setRulesVersion((v) => v + 1)}>Retry rules</button></div>}
      </div>

      <section className="map-sheet track-sheet" ref={sheetRef} aria-label={unsaved ? 'Activity in progress' : 'Start recording'}>
        {unsaved && <>
          {mode === 'live' && loop && <LoopMeter loop={loop} land={land} meters={liveMeters} hiddenRadius={hiddenRadius} />}
          <div className="track-stats">
            <div className="track-distance"><span>Distance</span><strong>{(meters / 1000).toFixed(2)}<small>km</small></strong></div>
            <div><span>Time</span><strong>{drawn ? '--' : formatDuration(elapsed)}</strong></div>
            <div><span>Pace /km</span><strong>{drawn ? '--' : formatPace(elapsed, liveMeters)}</strong></div>
          </div>
          {minimum > 0 && !(mode === 'live' && loop && meters >= minimum) && <div className="track-target">
            <progress value={progress} max={100} aria-label="Progress toward minimum claim distance" />
            <span>{meters >= minimum ? 'Far enough to try for a base' : `${Math.ceil(minimum - meters)} m more to try for a base`}</span>
          </div>}
          {paused && <p className="track-note">Time and distance are on hold. Resume when you start moving again.</p>}
          {recovered && <p className="track-note" role="status">Recovered recording. GPS is stopped, so only the part recorded before the interruption will be saved.</p>}
          {!canFinish && <p className="track-note">{mode === 'review'
            ? 'Not enough points were recorded to save a route. Discard this draft to start again.'
            : mode === 'draw' ? 'Add at least three points to draw a route.' : 'Start moving to record your route.'}</p>}
          <div className="track-actions">
            {mode === 'draw' && <button className="secondary" onClick={() => updateDrawPoints(drawPoints.slice(0, -1))} disabled={busy || !drawPoints.length}>Undo point</button>}
            {mode === 'live' && <button className="secondary pause-recording" onClick={paused ? resume : pause} disabled={busy}>
              <Icon name={paused ? 'play' : 'pause'} />{paused ? 'Resume' : 'Pause'}</button>}
            <button className="finish-recording" onClick={finish} disabled={!canFinish || busy}>
              <Icon name={mode === 'review' ? 'refresh' : claimable ? 'check' : 'stop'} />
              {busy ? 'Saving...' : mode === 'review' ? recovered && !pendingRef.current ? 'Save recovered activity' : 'Retry save' : claimable ? 'Claim it' : 'Stop & save'}
            </button>
          </div>
          <details className="track-more" open={mode === 'review' || undefined}>
            <summary>Details and discard</summary>
            <p>{gps.accuracy != null && `GPS is accurate to about ${Math.ceil(gps.accuracy)} m. `}
              {skipped > 0 && `${skipped} unreliable readings were ignored. `}
              {storedAt ? `Backed up on this device at ${new Date(storedAt).toLocaleTimeString()}. ` : 'Saving a local backup... '}
              Clearing browser data removes the backup.</p>
            <p>The server checks your route before it confirms a base.
              {rules?.hiddenRadiusMeters > 0 && ` About ${rules.hiddenRadiusMeters} m around your start and finish stays hidden and is not claimed.`}</p>
            <button className="ghost discard-button" onClick={goBack} disabled={busy}>Discard activity</button>
          </details>
        </>}

        {!unsaved && !result && <>
          <div className="track-actions"><button className="start-recording" disabled={busy} onClick={startLive}><Icon name="play" size={22} /> Start</button></div>
          <p className="track-note start-note">Walk or run, and keep this screen open.</p>
          <details className="track-more">
            <summary>Good to know</summary>
            <p>Switch between walking and running any time. It all counts.</p>
            <p>Allow precise location. Any route can win land, and a closed loop wins the space inside too.</p>
            {rules?.hiddenRadiusMeters > 0 && <p>About {rules.hiddenRadiusMeters} m around your start and finish stays private and never becomes a base, so very short routes may not win one.</p>}
          </details>
          {rules?.allowMockActivities === true && <details className="developer-tools">
            <summary>Developer tools</summary>
            <p>Draw a test route instead of recording GPS. Drawn activities are simulated.</p>
            <button className="secondary" disabled={busy} onClick={async () => {
              if (await prepareRecording('draw')) { setMode('draw'); modeRef.current = 'draw'; }
            }}>Draw test route</button>
          </details>}
        </>}
      </section>

      {mode === 'idle' && !result && !waiting && <SafetySheet userId={user.userId} />}
      {waiting && <Modal title="Safe on your phone" bare onClose={() => nav('/')} className="moment left">
        <span className="face mine" aria-hidden="true"><Icon name="cloud" size={30} /></span>
        <h2>Safe on your phone</h2>
        <p>{waiting.offline ? 'There is no internet.' : 'The server is not answering.'} Open the app within 24 hours and we will send your {waiting.meters > 0 ? kmText(waiting.meters) : 'walk'} by itself. Then you will see your land.</p>
        <div className="dialog-actions"><button onClick={() => nav('/')}>Done</button></div>
      </Modal>}
      {result && <ActivityResult result={result} coords={result.route || []}
        stage={{ map: mapRef.current, before: landRef.current, fetchLand, showLand }}
        onClose={() => setResult(null)} onAnother={reset} />}
      {discardDialog}
    </div>
  );
}
