import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';
import Icon from '../components/Icon.jsx';
import { basemapStyle, applyBasemap, DEFAULT_CENTER, territoriesToGeoJSON, addTerritoryLayers, attachTerritoryPopup, playerFrame } from '../mapConfig';

export default function MapView() {
  const { user } = useAuth();
  const { effective } = useTheme();
  const location = useLocation();
  const focus = location.state?.focus; // { id, lat, lng } when opened from a base card
  const focusLat = focus?.lat;
  const focusLng = focus?.lng;
  const [params] = useSearchParams();
  const playerId = params.get('player'); // set when opened from the leaderboard
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const requestRef = useRef(0);
  const initialTheme = useRef(effective);
  const [nearby, setNearby] = useState([]); // the bases listed: nearby ones, or one player's
  const [player, setPlayer] = useState(null);
  const [err, setErr] = useState('');
  const [mapError, setMapError] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: basemapStyle(initialTheme.current),
      center: DEFAULT_CENTER,
      zoom: 14,
      attributionControl: { compact: false },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    // Location is requested only by this map's controls or initial nearby search.
    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserLocation: true,
      showAccuracyCircle: true,
    });
    map.addControl(geolocate, 'top-right');
    geolocate.on('error', (e) =>
      setLocationNote(`Location: ${e?.message || 'unavailable'}. Allow location access to see your position.`));
    geolocate.on('geolocate', () => setLocationNote(''));
    map.on('error', (event) => {
      console.warn('Map rendering failed.', event.error);
      setMapError('Some map content could not be loaded. Check your connection and reopen the map to retry.');
    });

    map.on('load', () => {
      map.resize();
      addTerritoryLayers(map);
      attachTerritoryPopup(map, maplibregl.Popup);
      setReady(true);
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    return () => {
      requestRef.current += 1;
      ro.disconnect();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Restyle the basemap without replacing the territory or GPS layers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (ready) applyBasemap(map, effective);
  }, [effective, ready]);

  const load = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const request = ++requestRef.current;
    const isCurrent = () => request === requestRef.current && mapRef.current === map;
    setLoading(true);
    setErr('');
    setLocationNote('');
    try {
      if (playerId) {
        const found = await api.playerTerritories(playerId);
        if (!isCurrent()) return;
        // A malformed ID in the address does not reach the API, which then answers with the page itself.
        if (!Array.isArray(found?.bases)) throw new Error('This player was not found.');
        map.getSource('territories')?.setData(territoriesToGeoJSON(found.bases, user?.userId));
        setPlayer(found);
        setNearby(found.bases);
        const frame = playerFrame(found.bases);
        if (frame.length) {
          const bounds = new maplibregl.LngLatBounds();
          frame.forEach((point) => bounds.extend(point));
          map.fitBounds(bounds, { padding: 70, maxZoom: 16, duration: 700 });
        }
        return;
      }

      const mine = await api.myTerritories();
      if (!isCurrent()) return;

      // Query "nearby" around the focused base, the user's real location, or
      // their first base — not the map's default center.
      let center = map.getCenter();
      if (Number.isFinite(focusLat) && Number.isFinite(focusLng)) {
        center = { lat: focusLat, lng: focusLng };
      } else if (mine && mine.length) {
        center = { lat: mine[0].centerLat, lng: mine[0].centerLng };
      } else {
        const gps = await new Promise((resolve) => {
          if (!navigator.geolocation) {
            resolve({ error: 'Location is not supported in this browser.' });
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
            (error) => resolve({ error: error.message || 'Location is unavailable.' }),
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
          );
        });
        if (!isCurrent()) return;
        if (gps.error) setLocationNote(`${gps.error} Showing bases around the current map center.`);
        else center = gps;
      }

      const near = await api.nearbyTerritories(center.lat, center.lng, 5000);
      if (!isCurrent()) return;

      const byId = new Map();
      (near || []).forEach((t) => byId.set(t.id, t));
      (mine || []).forEach((t) => byId.set(t.id, t));
      const all = [...byId.values()];
      map.getSource('territories')?.setData(territoriesToGeoJSON(all, user?.userId));
      setNearby(near || []);

      // Always frame what we're showing so bases are never off-screen.
      if (Number.isFinite(focusLat) && Number.isFinite(focusLng)) {
        map.flyTo({ center: [focusLng, focusLat], zoom: 16 });
      } else if (all.length) {
        const b = new maplibregl.LngLatBounds();
        let any = false;
        all.forEach((t) => (t.boundary || []).forEach((c) => { b.extend(c); any = true; }));
        if (any) map.fitBounds(b, { padding: 70, maxZoom: 16, duration: 700 });
        else map.flyTo({ center: [center.lng, center.lat], zoom: 15 });
      } else {
        map.flyTo({ center: [center.lng, center.lat], zoom: 15 });
      }
    } catch (ex) {
      if (isCurrent()) setErr(ex.message || 'Unable to load bases.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [ready, focusLat, focusLng, playerId, user?.userId]);

  // Never show one player's bases under another player's name.
  useEffect(() => {
    setPlayer(null);
    setNearby([]);
    mapRef.current?.getSource('territories')?.setData(territoriesToGeoJSON([], null));
  }, [playerId]);

  useEffect(() => {
    if (ready) load();
    return () => { requestRef.current += 1; };
  }, [ready, load]);

  function focusBase(t) {
    mapRef.current?.flyTo({ center: [t.centerLng, t.centerLat], zoom: 16 });
  }

  const isMe = playerId === user?.userId;
  const count = `${nearby.length} ${playerId ? (nearby.length === 1 ? 'base' : 'bases') : 'nearby'}`;

  return (
    <div className="wrap stack" style={{ gap: 14 }}>
      <div className="row">
        <div className="grow">
          <h1 className="title" style={{ overflowWrap: 'anywhere' }}>
            {!playerId ? 'Explore' : isMe ? 'Your bases' : player ? `${player.username}'s bases` : 'Player bases'}</h1>
          <p className="subtitle" style={{ marginBottom: 0 }}>
            {!playerId ? 'Bases around you.' : <Link to="/map">Show bases around me</Link>}</p>
        </div>
        <button className="secondary" onClick={load} disabled={!ready || loading}>
          <Icon name="refresh" size={18} /> Refresh
        </button>
      </div>

      <div className="map-panel">
        <div className="map-toolbar">
          <div className="legend">
            {(!playerId || isMe) && <span><i className="sw green" /> Your bases</span>}
            {!isMe && <span><i className="sw red" /> {player ? player.username : 'Rivals'}</span>}
          </div>
          <div className="grow" />
          <span className="pill">{loading ? 'Loading...' : err ? 'Not updated' : count}</span>
        </div>
        <div ref={containerRef} className="map-embed" role="region" aria-label={playerId ? 'Map of one player\'s bases' : 'Map of nearby territories'} />
      </div>

      {loading && <div className="muted" role="status">{ready ? (playerId ? 'Finding their bases...' : 'Finding nearby bases...') : 'Loading the map...'}</div>}
      {err && <div className="panel error" role="alert">{err} {nearby.length > 0 && 'Previously loaded bases are shown below.'}</div>}
      {mapError && <div className="panel error" role="alert">{mapError}</div>}
      {locationNote && <div className="panel muted" role="status"><Icon name="location" size={16} /> {locationNote}</div>}
      {ready && !loading && !err && nearby.length === 0 && (
        <div className="panel stack center map-empty">
          <Icon name="map" size={28} />
          <b>{!playerId ? 'No nearby bases yet' : isMe ? 'You have no bases yet' : `${player?.username || 'This player'} has no bases yet`}</b>
          <span className="muted">{playerId && !isMe ? 'Their area appears here once they claim a base.'
            : 'Record a walk or run to claim your first territory. Open routes count too.'}</span>
        </div>
      )}

      {nearby.length > 0 && (
        <div className="stack">
          <div className="muted" style={{ fontWeight: 700, fontSize: 13 }}>{playerId ? 'BASES' : 'NEARBY BASES'}</div>
          {nearby.map((t) => {
            const mine = t.ownerUserId === user?.userId;
            return (
              <button key={t.id} className="item nearby-base" onClick={() => focusBase(t)}
                aria-label={`Show ${t.name} on map, ${mine ? 'your base' : 'rival base'}`}>
                <span className={`rank ${mine ? 'mine' : 'rival'}`}>
                  <Icon name="bases" />
                </span>
                <span className="grow">
                  <b>{t.name}</b>
                  <span className="muted" style={{ display: 'block', fontSize: 12 }}>
                    {mine ? 'You' : t.ownerUsername || 'Rival'} · {t.city || '—'}
                  </span>
                </span>
                <span className="pill">{Math.round(t.areaSqM).toLocaleString()} m²</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
