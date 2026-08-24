import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { OSM_STYLE, DEFAULT_CENTER, territoriesToGeoJSON, addTerritoryLayers, attachTerritoryPopup } from '../mapConfig';

export default function MapView() {
  const { user } = useAuth();
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const [nearby, setNearby] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OSM_STYLE,
      center: DEFAULT_CENTER,
      zoom: 14,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    // Live "you are here" dot — auto-centers on open.
    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: true,
      showUserLocation: true,
      showAccuracyCircle: true,
    });
    map.addControl(geolocate, 'top-right');
    geolocate.on('error', (e) =>
      setErr(`Location: ${e?.message || 'blocked'}. Allow location access to see your position.`));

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
      load();
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    return () => { ro.disconnect(); map.remove(); };
  }, []);

  async function load() {
    const map = mapRef.current;
    if (!map) return;
    const c = map.getCenter();
    try {
      const [mine, near] = await Promise.all([
        api.myTerritories().catch(() => []),
        api.nearbyTerritories(c.lat, c.lng, 4000).catch(() => []),
      ]);
      const byId = new Map();
      (near || []).forEach((t) => byId.set(t.id, t));
      (mine || []).forEach((t) => byId.set(t.id, t));
      const all = [...byId.values()];
      map.getSource('territories')?.setData(territoriesToGeoJSON(all, user?.userId));
      setNearby(near || []);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  function focusBase(t) {
    mapRef.current?.flyTo({ center: [t.centerLng, t.centerLat], zoom: 16 });
  }

  return (
    <div className="wrap stack" style={{ gap: 14 }}>
      <div className="row">
        <div className="grow">
          <h2 className="title">Explore</h2>
          <p className="subtitle" style={{ marginBottom: 0 }}>Bases around you.</p>
        </div>
        <button className="secondary" onClick={load}>↻ Refresh</button>
      </div>

      <div className="map-panel">
        <div className="map-toolbar">
          <div className="legend">
            <span><i className="sw green" /> Your bases</span>
            <span><i className="sw red" /> Rivals</span>
          </div>
          <div className="grow" />
          <span className="pill">{nearby.length} nearby</span>
        </div>
        <div ref={containerRef} className="map-embed" />
      </div>

      {err && <div className="panel error">{err}</div>}

      {nearby.length > 0 && (
        <div className="stack">
          <div className="muted" style={{ fontWeight: 700, fontSize: 13 }}>NEARBY BASES</div>
          {nearby.map((t) => {
            const mine = t.ownerUserId === user?.userId;
            return (
              <div key={t.id} className="item" onClick={() => focusBase(t)} style={{ cursor: 'pointer' }}>
                <div className="rank" style={{ background: mine ? 'rgba(22,163,74,.12)' : 'rgba(239,68,68,.12)' }}>
                  {mine ? '🟢' : '🔴'}
                </div>
                <div className="grow">
                  <b>{t.name}</b>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {mine ? 'You' : t.ownerUsername || 'Rival'} · {t.city || '—'}
                  </div>
                </div>
                <span className="pill">{Math.round(t.areaSqM).toLocaleString()} m²</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
