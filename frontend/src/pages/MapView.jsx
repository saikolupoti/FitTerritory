import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { loadFriends, useFriends } from '../friends';
import { useTheme } from '../theme.jsx';
import { PlayerBadges } from '../components/Badges.jsx';
import Icon from '../components/Icon.jsx';
import useMapSheet from '../components/useMapSheet.js';
import { basemapStyle, mapSource, restartable, applyBasemap, DEFAULT_CENTER, addTerritoryLayers, attachTerritoryPopup, playerFrame, setMe, frameMe } from '../mapConfig';
import { TILT, showBases } from '../landMap';
import { LocateControl } from '../locateControl';
import { lastPlace, locationProblem, roughNote, watchMe } from '../location';

export default function MapView() {
  const { user } = useAuth();
  const { effective } = useTheme();
  const location = useLocation();
  const [params] = useSearchParams();
  const baseId = params.get('base'); // set when opened from an alert
  const [base, setBase] = useState(null); // that base; lat is missing when it no longer exists
  const focus = location.state?.focus || (base?.id === baseId && base?.lat ? base : undefined); // { id, lat, lng } when opened from a base card
  const finding = Boolean(baseId) && !location.state?.focus && base?.id !== baseId;
  const friends = useFriends();
  const shownRef = useRef([]); // what the map shows, to recolour it when friends change
  const focusLat = focus?.lat;
  const focusLng = focus?.lng;
  const playerId = params.get('player'); // set when opened from the leaderboard
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const requestRef = useRef(0);
  const sheetRef = useRef(null);
  const handleRef = useRef(null);
  const swipeRef = useRef({ y: 0, moved: false });
  const [open, setOpen] = useState(false);
  const meRef = useRef(null);
  const movedRef = useRef(false); // the person dragged the map, so do not move it for them
  const initialTheme = useRef(effective);
  const initialPlace = useRef(focus || (!playerId && lastPlace()) || null);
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
      center: initialPlace.current ? [initialPlace.current.lng, initialPlace.current.lat] : DEFAULT_CENTER,
      zoom: 15, pitch: TILT,
      attributionControl: { compact: false },
    });
    mapRef.current = map;
    restartable(map, initialTheme.current);
    let drawnBefore = false;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.addControl(new LocateControl({
      follow: true,
      onFix: (fix) => {
        meRef.current = fix;
        if (mapSource(map, 'territories')) setMe(map, fix);
        setLocationNote(roughNote(fix));
      },
      onProblem: (error) => setLocationNote(locationProblem(error)),
    }), 'top-right');
    map.on('dragstart', (event) => { if (event.originalEvent) movedRef.current = true; });
    map.on('error', (event) => {
      console.warn('Map rendering failed.', event.error);
      setMapError('Some map content could not be loaded. Check your connection and reopen the map to retry.');
    });

    // Not 'load', which also waits for every map tile to download.
    map.on('style.load', () => {
      map.resize();
      addTerritoryLayers(map);
      if (meRef.current) setMe(map, meRef.current);
      setReady(true);
      if (drawnBefore) loadRef.current({ keepView: true });
      drawnBefore = true;
    });
    attachTerritoryPopup(map, maplibregl.Popup);

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    return () => {
      requestRef.current += 1;
      ro.disconnect();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    if (!baseId) return;
    let active = true;
    api.territory(baseId).then((found) => { if (active) setBase({ id: baseId, lat: found?.centerLat, lng: found?.centerLng }); })
      .catch(() => { if (active) setBase({ id: baseId }); });
    return () => { active = false; };
  }, [baseId]);

  useEffect(() => { if (ready) showBases(mapRef.current, shownRef.current, user?.userId); }, [friends, ready, user?.userId]);

  // Restyle the basemap without replacing the territory or GPS layers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (ready) applyBasemap(map, effective);
  }, [effective, ready]);

  const load = useCallback(async ({ keepView = false } = {}) => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const request = ++requestRef.current;
    const isCurrent = () => request === requestRef.current && mapRef.current === map;
    setLoading(true);
    setErr('');
    try {
      if (playerId) {
        const found = await api.playerTerritories(playerId);
        if (!isCurrent()) return;
        // A malformed ID in the address does not reach the API, which then answers with the page itself.
        if (!Array.isArray(found?.bases)) throw new Error('This player was not found.');
        shownRef.current = found.bases;
        showBases(map, found.bases, user?.userId);
        setPlayer(found);
        setNearby(found.bases);
        const frame = playerFrame(found.bases);
        if (frame.length) {
          const bounds = new maplibregl.LngLatBounds();
          frame.forEach((point) => bounds.extend(point));
          map.fitBounds(bounds, { padding: 40, maxZoom: 16, duration: 700 });
        }
        return;
      }

      const hasFocus = Number.isFinite(focusLat) && Number.isFinite(focusLng);
      const known = hasFocus ? { lat: focusLat, lng: focusLng } : meRef.current;
      const nearKnown = known && api.nearbyTerritories(known.lat, known.lng, 5000);
      nearKnown?.catch(() => {}); // reported below, unless the other request fails first
      const mine = await api.myTerritories();
      if (!isCurrent()) return;

      // Look around the chosen base, else where the person is. Until their location is
      // known, use their first base; it is replaced as soon as a position arrives.
      let center = known || map.getCenter();
      if (!known && mine && mine.length) {
        center = { lat: mine[0].centerLat, lng: mine[0].centerLng };
      }

      const near = await (nearKnown || api.nearbyTerritories(center.lat, center.lng, 5000));
      if (!isCurrent()) return;

      const byId = new Map();
      (near || []).forEach((t) => byId.set(t.id, t));
      (mine || []).forEach((t) => byId.set(t.id, t));
      const all = [...byId.values()];
      shownRef.current = all;
      showBases(map, all, user?.userId);
      setNearby(near || []);

      if (keepView) return;
      if (hasFocus) {
        map.flyTo({ center: [focusLng, focusLat], zoom: 16 });
      } else if (meRef.current) {
        frameMe(map, meRef.current);
      } else if (all.length) {
        const b = new maplibregl.LngLatBounds();
        let any = false;
        all.forEach((t) => (t.boundary || []).forEach((c) => { b.extend(c); any = true; }));
        if (any) map.fitBounds(b, { padding: 40, maxZoom: 16, duration: 700 });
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
    shownRef.current = [];
    showBases(mapRef.current, [], null);
  }, [playerId]);

  const wantsMe = !playerId && !finding && !Number.isFinite(focusLat);
  useEffect(() => { movedRef.current = false; }, [playerId, focusLat, focusLng]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (ready && !finding) load({ keepView: wantsMe && movedRef.current });
    return () => { requestRef.current += 1; };
  }, [ready, load, wantsMe, finding]);

  // Keep the dot on the person while the page is open, and centre on them when they are first
  // found or when a rough position becomes a good one. Not needed to look at one base or player.
  // This does not wait for the map: finding the position is the slow part.
  useEffect(() => {
    if (!wantsMe) return;
    let framed = null;
    return watchMe((fix) => {
      const map = mapRef.current;
      if (!map) return;
      meRef.current = fix;
      const drawn = Boolean(mapSource(map, 'territories'));
      if (drawn) setMe(map, fix);
      setLocationNote(roughNote(fix));
      if (framed && fix.accuracy > framed.accuracy / 2) return;
      if (framed && framed.accuracy <= 50) return;
      framed = fix;
      // Go there before the map has loaded, so it downloads the right area first time.
      if (!drawn) { if (!movedRef.current) frameMe(map, fix, { duration: 0 }); return; }
      loadRef.current({ keepView: movedRef.current });
    }, (error) => setLocationNote(locationProblem(error)));
  }, [wantsMe]);

  useMapSheet(mapRef, sheetRef, handleRef, [ready]);

  // The panel opens with a tap or by pulling it up.
  function endSwipe(event) {
    const distance = event.clientY - swipeRef.current.y;
    swipeRef.current.moved = Math.abs(distance) > 24;
    if (swipeRef.current.moved) setOpen(distance < 0);
  }

  function focusBase(t) {
    setOpen(false);
    mapRef.current?.flyTo({ center: [t.centerLng, t.centerLat], zoom: 16 });
  }

  const [adding, setAdding] = useState(false);
  async function addFriend() {
    setAdding(true); setErr('');
    try { await api.addFriend(playerId); await loadFriends(user.userId); }
    catch (error) { setErr(error.message); }
    setAdding(false);
  }
  const isMe = playerId === user?.userId;
  const name = !playerId ? 'Bases near you' : isMe ? 'Your bases' : player ? `${player.username}'s bases` : 'Player bases';
  const count = `${nearby.length} ${nearby.length === 1 ? 'base' : 'bases'}`;
  const empty = ready && !loading && !err && nearby.length === 0;

  return (
    <div className="map-page">
      <div ref={containerRef} className="map-fill" role="region" aria-label={playerId ? "Map of one player's bases" : 'Map of nearby territories'} />

      <div className="map-head">
        <div className="map-title">
          <h1>{name}</h1>
          <div className="legend">
            {(!playerId || isMe) && <span><i className="sw mine" /> Yours</span>}
            {!playerId && friends.friends.size > 0 && <span><i className="sw friend" /> Friends</span>}
            {!isMe && <span><i className={`sw ${friends.friends.has(playerId) ? 'friend' : 'rival'}`} /> {player ? player.username : 'Rivals'}</span>}
          </div>
          {player && !isMe && <div className="player-actions">{(friends.friends.has(playerId) ? <span className="friend-state"><Icon name="check" size={16} /> Friends</span>
            : friends.sent.has(playerId) ? <span className="friend-state"><Icon name="clock" size={16} /> Request sent</span>
              : <button type="button" className="add-friend" onClick={addFriend} disabled={adding}><Icon name="plus" size={18} /> {friends.incoming.has(playerId) ? 'Accept friend' : 'Add friend'}</button>)}
            <PlayerBadges userId={playerId} name={player.username} /></div>}
          {playerId && <Link to="/map">Show bases around me</Link>}
        </div>
        <button className="icon-button end" onClick={() => load()} disabled={!ready || loading} aria-label="Refresh bases"><Icon name="refresh" /></button>
      </div>

      <div className="map-alerts">
        {err && <div className="notice error" role="alert">{err} {nearby.length > 0 && 'Previously loaded bases are still shown.'}</div>}
        {mapError && <div className="notice error" role="alert">{mapError}</div>}
        {baseId && base?.id === baseId && !base.lat && <div className="notice" role="status">This land has changed since then. Here is what is near you now.</div>}
        {locationNote && <div className="notice" role="status">{locationNote}</div>}
      </div>

      <section className={`map-sheet ${open ? 'open' : ''}`} ref={sheetRef} aria-label="List of bases">
        <button className="sheet-handle" ref={handleRef} aria-expanded={open}
          onPointerDown={(event) => { swipeRef.current = { y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerUp={endSwipe} onClick={() => { if (!swipeRef.current.moved) setOpen((value) => !value); swipeRef.current.moved = false; }}>
          <span className="grow" aria-live="polite">
            <strong>{loading ? 'Finding bases...' : err ? 'Not updated' : count}</strong>
            <small>{!empty ? 'Choose one to see it on the map' : playerId && !isMe ? `${player?.username || 'This player'} has no bases yet`
              : playerId ? 'You have no bases yet' : 'No bases here yet'}</small>
          </span>
          <Icon name="chevron-right" />
        </button>
        <div className="sheet-body">
          {empty && <p>{playerId && !isMe ? 'Their area appears here once they claim a base.'
            : 'Record a walk or run to claim your first territory. Open routes count too.'}</p>}
          {nearby.map((t) => {
            const mine = t.ownerUserId === user?.userId, friend = friends.friends.has(t.ownerUserId);
            return (
              <button key={t.id} className="nearby-base" onClick={() => focusBase(t)}
                aria-label={`Show ${t.name} on map, ${mine ? 'your base' : friend ? "friend's base" : 'rival base'}`}>
                <i className={`who ${mine ? 'mine' : friend ? 'friend' : ''}`} />
                <span className="grow"><b>{t.name}</b><small>{mine ? 'You' : t.ownerUsername || 'Rival'}{t.city ? ` \u00b7 ${t.city}` : ''}</small></span>
                <span className="area">{Math.round(t.areaSqM).toLocaleString()} m²</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
