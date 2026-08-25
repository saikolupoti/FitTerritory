import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';
import { basemapStyle, applyBasemap, DEFAULT_CENTER, territoriesToGeoJSON, addTerritoryLayers, attachTerritoryPopup } from '../mapConfig';

export default function MapView() {
  const { user } = useAuth();
  const { effective } = useTheme();
  const location = useLocation();
  const focus = location.state?.focus; // { id, lat, lng } when opened from a base card
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const [nearby, setNearby] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: basemapStyle(effective),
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
      addTerritoryLayers(map);
      attachTerritoryPopup(map, maplibregl.Popup);
      load();
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    return () => { ro.disconnect(); map.remove(); };
  }, []);

  // React to theme changes by swapping the basemap tiles (light <-> dark).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) applyBasemap(map, effective);
    else map.once('load', () => applyBasemap(map, effective));
  }, [effective]);

  async function load() {
    const map = mapRef.current;
    if (!map) return;
    try {
      const mine = await api.myTerritories().catch(() => []);

      // Query "nearby" around the focused base, the user's real location, or
      // their first base — not the map's default center.
      let center = map.getCenter();
      if (focus) {
        center = { lat: focus.lat, lng: focus.lng };
      } else if (mine && mine.length) {
        center = { lat: mine[0].centerLat, lng: mine[0].centerLng };
      } else {
        const gps = await new Promise((resolve) =>
          navigator.geolocation?.getCurrentPosition(
            (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
            () => resolve(null),
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
          ) ?? resolve(null));
        if (gps) center = gps;
      }

      const near = await api.nearbyTerritories(center.lat, center.lng, 5000).catch(() => []);

      const byId = new Map();
      (near || []).forEach((t) => byId.set(t.id, t));
      (mine || []).forEach((t) => byId.set(t.id, t));
      const all = [...byId.values()];
      map.getSource('territories')?.setData(territoriesToGeoJSON(all, user?.userId));
      setNearby(near || []);

      // Always frame what we're showing so bases are never off-screen.
      if (focus) {
        map.flyTo({ center: [focus.lng, focus.lat], zoom: 16, essential: true });
      } else if (all.length) {
        const b = new maplibregl.LngLatBounds();
        let any = false;
        all.forEach((t) => (t.boundary || []).forEach((c) => { b.extend(c); any = true; }));
        if (any) map.fitBounds(b, { padding: 70, maxZoom: 16, duration: 700 });
        else map.flyTo({ center: [center.lng, center.lat], zoom: 15, essential: true });
      } else {
        map.flyTo({ center: [center.lng, center.lat], zoom: 15, essential: true });
      }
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
