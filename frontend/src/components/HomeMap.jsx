import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { isFriend, useFriends } from '../friends';
import { useTheme } from '../theme.jsx';
import { DEFAULT_CENTER, addTerritoryLayers, applyBasemap, basemapStyle, mapSource, playerFrame, restartable, setMe } from '../mapConfig';
import { labelSpot, metresAround, metresText, nearestEdge } from '../land';
import { MINE_COLOR, TILT, flatLand, glassItems, glassLand, landTag, removeLand, showBases } from '../landMap';

// An example loop beside someone without land, in metres from where they are.
const FIRST_LOOP = [[0, 0], [-300, 30], [-430, 320], [-220, 570], [150, 550], [290, 310], [210, 50], [0, 0]];
// The longer side of the box around some points, in metres.
const span = (points) => {
  const local = points.map(metresAround(points[0]).to);
  return Math.max(...[0, 1].map((k) => Math.max(...local.map((p) => p[k])) - Math.min(...local.map((p) => p[k]))));
};
const RADAR_MS = 35_000;
const initial = (name) => (name || '?')[0].toUpperCase();

// Fades everything except the land, so the target stands out.
function spotlight(map, { target, found, theme }) {
  if (!mapSource(map, 'territories')) return;
  const on = Boolean(target && found);
  if (!map.getLayer('veil')) {
    if (!on) return;
    map.addLayer({ id: 'veil', type: 'background', paint: { 'background-opacity': 0, 'background-opacity-transition': { duration: 1200 } } }, 'terr-fill');
  }
  map.setPaintProperty('veil', 'background-color', theme === 'dark' ? '#000' : '#fff');
  map.setPaintProperty('veil', 'background-opacity', !on ? 0 : theme === 'dark' ? 0.5 : 0.55);
  if (map.getLayer('land')) map.setPaintProperty('land', 'fill-extrusion-opacity', on ? 0.45 : 0.66);
}

// Shows all the points inside the padding. MapLibre's own fit does not allow for the tilt, which
// pushes points near the bottom and the sides off the map.
function frame(map, points, padding) {
  const bounds = new maplibregl.LngLatBounds();
  points.forEach((point) => bounds.extend(point));
  map.fitBounds(bounds, { padding, maxZoom: 15.5, pitch: TILT, duration: 0 });
  const box = map.getContainer();
  const wide = box.clientWidth - padding.left - padding.right, high = box.clientHeight - padding.top - padding.bottom;
  for (let i = 0; i < 4; i++) {
    const at = points.map((point) => map.project(point));
    const xs = at.map((p) => p.x), ys = at.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const room = Math.min(wide / Math.max(1, x1 - x0), high / Math.max(1, y1 - y0));
    const middle = map.unproject([(x0 + x1) / 2 - (padding.left - padding.right) / 2, (y0 + y1) / 2 - (padding.top - padding.bottom) / 2]);
    map.jumpTo({ center: middle, zoom: Math.min(15.5, map.getZoom() + Math.log2(room)) });
  }
}

// As wide as the land it points at, with some space around it.
function fitRadar(map, radar, target) {
  if (!map?.style || !radar || !target) return;
  const xs = target.base.boundary.map((point) => map.project(point).x);
  const size = Math.max(130, Math.min(250, (Math.max(...xs) - Math.min(...xs)) * 1.7));
  Object.assign(radar.getElement().style, { width: `${size}px`, height: `${size}px` });
}

function draw(map, { bases, mine, userId, here, target, example }, tags) {
  if (!mapSource(map, 'territories')) return;
  showBases(map, bases.filter((base) => base !== target?.base), userId);
  const place = here && [here.lng, here.lat];
  const loop = example && place ? FIRST_LOOP.map(metresAround(place).from) : null;
  if (target) glassLand(map, 'target', glassItems([target.base], userId), { height: 1.35, opacity: 0.8 });
  else removeLand(map, 'target');
  if (loop) flatLand(map, 'example', [[loop]], MINE_COLOR, { fill: 0.16, dash: [2, 1.6] });
  else removeLand(map, 'example');
  setMe(map, here);

  // The person and the target always; then the land around them, the nearest first, as long as
  // everything stays readable.
  const points = [...(target ? target.base.boundary : []), ...(loop || []), ...(place ? [place] : [])];
  if (!place || !target) points.push(...playerFrame(mine));
  if (place && points.length > 1) {
    const limit = Math.max(3000, span(points) * 1.4);
    const around = bases.filter((base) => base !== target?.base && base.boundary?.length >= 4)
      .map((base) => ({ base, away: nearestEdge(place, base.boundary).away })).sort((a, b) => a.away - b.away).slice(0, 6);
    for (const { base } of around) if (span([...points, ...base.boundary]) <= limit) points.push(...base.boundary);
  }
  const box = map.getContainer(), wide = box.clientWidth >= 860;
  const padding = wide ? { top: 60, bottom: 70, left: 70, right: 470 } : { top: 112, bottom: 84, left: 34, right: 34 };
  if (points.length) frame(map, points, padding);
  else map.jumpTo({ center: DEFAULT_CENTER, zoom: 11 });

  // Names, as long as they fit on the map without covering each other.
  tags.splice(0).forEach((tag) => tag.remove());
  const used = wide ? [] : [[90, 110]];
  const textOf = (base, own) => (own ? 'Your land'
    : `${base.ownerUsername || 'Rival'}${place && base === target?.base && !target.within ? ` \u00b7 ${metresText(target.away)}` : ''}`);
  // The target's name is always shown. "You are here" goes to the side of the dot where it is free.
  const named = new Set();
  let taken = null;
  if (target) {
    const at = labelSpot(target.base.boundary), text = textOf(target.base);
    const tag = landTag(map, at, { mark: initial(target.base.ownerUsername), text, friend: isFriend(target.base.ownerUserId) });
    const { x, y } = map.project(at), half = tag.getElement().offsetWidth / 2 + 8;
    const last = box.clientWidth - (wide ? 430 : 0) - half, shift = Math.max(half, Math.min(last, x)) - x;
    tag.setOffset([shift, 0]);
    tags.push(tag); named.add(target.base.ownerUserId); used.push([x + shift, y]);
    taken = { x: x + shift, y, half };
  }
  if (place) {
    const pulse = document.createElement('div'), note = document.createElement('div');
    pulse.className = 'here-pulse';
    pulse.append(document.createElement('i')); // this one pulses; the map moves the outer one
    note.className = 'land-tag here-tag'; note.textContent = 'You are here';
    tags.push(new maplibregl.Marker({ element: pulse }).setLngLat(place).addTo(map));
    const tag = new maplibregl.Marker({ element: note }).setLngLat(place).addTo(map);
    const { x, y } = map.project(place), half = note.offsetWidth / 2, last = box.clientWidth - half - 6;
    const spots = [[0, 25], [0, -25], [-half - 14, 0], [half + 14, 0]].map(([dx, dy]) => {
      const at = dy ? Math.max(half + 6, Math.min(last, x)) : x + dx;
      const free = at >= half + 6 && at <= last && y + dy > 20 && y + dy < box.clientHeight - 62
        && !(taken && Math.abs(at - taken.x) < half + taken.half && Math.abs(y + dy - taken.y) < 26);
      return { at, dy, free };
    });
    const spot = spots.find((s) => s.free) || spots[0];
    tag.setOffset([spot.at - x, spot.dy]);
    tags.push(tag); used.push([spot.at, y + spot.dy], [x, y]);
  }
  const label = (at, tag) => {
    const { x, y } = map.project(at);
    if (x < 50 || y < 90 || x > box.clientWidth - (wide ? 430 : 60) || y > box.clientHeight - 62) return;
    if (used.some(([a, b]) => Math.abs(a - x) < 104 && Math.abs(b - y) < 30)) return;
    used.push([x, y]);
    tags.push(landTag(map, at, tag));
  };
  if (loop) label(labelSpot(loop), { mark: '+', text: 'Could be yours', mine: true });
  const list = bases.filter((base) => base.boundary?.length >= 4);
  for (const base of list) {
    if (named.size >= 5) break;
    if (named.has(base.ownerUserId)) continue;
    const before = tags.length;
    const own = base.ownerUserId === userId;
    label(labelSpot(base.boundary), { mark: initial(base.ownerUsername), text: textOf(base, own), mine: own, friend: isFriend(base.ownerUserId) });
    if (tags.length > before) named.add(base.ownerUserId);
  }
}

// The map at the top of Home. It is a picture to read and to open the real map, so the page can
// still be scrolled over it.
export default function HomeMap(props) {
  const { effective } = useTheme();
  const friends = useFriends();
  const container = useRef(null);
  const mapRef = useRef(null);
  const tagsRef = useRef([]);
  const radarRef = useRef(null);
  const latest = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [found, setFound] = useState(false); // the radar has shown where the target is
  latest.current = { ...props, theme: effective, found };
  const { bases, mine, here, target, example } = props;
  const show = (map) => { draw(map, latest.current, tagsRef.current); fitRadar(map, radarRef.current, latest.current.target); };

  useEffect(() => {
    let map, observer, timer;
    setFailed(false);
    try {
      map = new maplibregl.Map({
        container: container.current, style: basemapStyle(latest.current.theme),
        center: here ? [here.lng, here.lat] : mine[0] ? [mine[0].centerLng, mine[0].centerLat] : DEFAULT_CENTER, zoom: 14, pitch: TILT,
        interactive: false, attributionControl: false,
      });
      mapRef.current = map;
      restartable(map, latest.current.theme);
      map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
      map.getCanvas().setAttribute('tabindex', '-1');
      map.on('style.load', () => { // not 'load', which also waits for every map tile
        window.clearTimeout(timer);
        setFailed(false);
        addTerritoryLayers(map);
        applyBasemap(map, latest.current.theme);
        show(map);
        spotlight(map, latest.current);
      });
      map.on('error', (event) => console.warn('Part of the map could not load.', event.error?.message));
      let width = container.current.clientWidth;
      observer = new ResizeObserver(() => {
        if (!container.current) return;
        map.resize();
        if (container.current.clientWidth !== width) { width = container.current.clientWidth; show(map); }
      });
      observer.observe(container.current);
      timer = window.setTimeout(() => setFailed(true), 20_000);
    } catch (error) {
      console.warn('The map cannot be drawn in this browser.', error.message);
      setFailed(true);
    }
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      tagsRef.current.splice(0).forEach((tag) => tag.remove());
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (mapRef.current) show(mapRef.current);
    spotlight(mapRef.current, latest.current);
  }, [bases, mine, here, target, example, friends]);

  // A new target is pointed out by a radar first. After that the rest of the map steps back.
  const targetId = target?.base.id;
  useEffect(() => {
    setFound(false);
    if (!targetId) return;
    const wait = window.setTimeout(() => setFound(true), RADAR_MS);
    return () => window.clearTimeout(wait);
  }, [targetId]);
  useEffect(() => { spotlight(mapRef.current, latest.current); }, [found, effective]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !targetId || found) return;
    const element = document.createElement('div');
    element.className = `radar ${isFriend(latest.current.target.base.ownerUserId) ? 'friend' : ''}`;
    for (let i = 0; i < 3; i++) element.append(document.createElement('i'));
    const radar = new maplibregl.Marker({ element, pitchAlignment: 'map', rotationAlignment: 'map' })
      .setLngLat(labelSpot(latest.current.target.base.boundary)).addTo(map);
    radarRef.current = radar;
    fitRadar(map, radar, latest.current.target);
    return () => { radar.remove(); radarRef.current = null; };
  }, [targetId, found, attempt, friends]);

  useEffect(() => {
    if (mapSource(mapRef.current, 'basemap')) applyBasemap(mapRef.current, effective);
  }, [effective]);

  return <>
    <div className="map-fill" ref={container} aria-hidden="true" />
    <Link to="/map" className="home-map-open" aria-label="Open the map" />
    {failed && <div className="home-map-problem" role="alert"><p>The map could not be shown.</p>
      <button type="button" className="secondary" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>}
  </>;
}
