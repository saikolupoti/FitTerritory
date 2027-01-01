import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { useTheme } from '../theme.jsx';
import { DEFAULT_CENTER, addTerritoryLayers, applyBasemap, basemapStyle, mapSource, playerFrame, restartable, setMe, territoriesToGeoJSON } from '../mapConfig';
import { labelSpot, metresAround, nearestEdge } from '../land';
import { MINE_COLOR, RIVAL_COLOR, flatLand, guideLine, landTag, removeLand } from '../landMap';

// An example loop beside someone without land, in metres from where they are.
const FIRST_LOOP = [[0, 0], [-300, 30], [-430, 320], [-220, 570], [150, 550], [290, 310], [210, 50], [0, 0]];
// The longer side of the box around some points, in metres.
const span = (points) => {
  const local = points.map(metresAround(points[0]).to);
  return Math.max(...[0, 1].map((k) => Math.max(...local.map((p) => p[k])) - Math.min(...local.map((p) => p[k]))));
};
const initial = (name) => (name || '?')[0].toUpperCase();

function draw(map, { bases, mine, userId, here, target, example }, tags) {
  if (!mapSource(map, 'territories')) return;
  map.getSource('territories').setData(territoriesToGeoJSON(bases, userId));
  const place = here && [here.lng, here.lat];
  const loop = example && place ? FIRST_LOOP.map(metresAround(place).from) : null;
  if (target) flatLand(map, 'target', [[target.base.boundary, ...(target.base.holes || [])]], RIVAL_COLOR, { glow: 26, fill: 0.2, line: 4 });
  else removeLand(map, 'target');
  if (loop) flatLand(map, 'example', [[loop]], MINE_COLOR, { fill: 0.16, dash: [2, 1.6] });
  else removeLand(map, 'example');
  guideLine(map, 'target-way', target && place && !target.within ? [place, target.at] : null);
  setMe(map, here);

  // The person's own land as well, when it is close enough for everything to stay readable.
  const points = [...(target ? target.base.boundary : []), ...(loop || []), ...(place ? [place] : [])];
  if (!place || !target) points.push(...playerFrame(mine));
  const beside = place && target && mine.filter((base) => base.boundary?.length >= 4)
    .map((base) => ({ base, away: nearestEdge(place, base.boundary).away })).sort((a, b) => a.away - b.away)[0];
  if (beside && span([...points, ...beside.base.boundary]) <= 2400) points.push(...beside.base.boundary);
  const box = map.getContainer(), wide = box.clientWidth >= 860;
  const padding = wide ? { top: 50, bottom: 50, left: 60, right: 460 } : { top: 130, bottom: 66, left: 26, right: 26 };
  if (points.length) {
    const bounds = new maplibregl.LngLatBounds();
    points.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, { padding, maxZoom: 15.5, duration: 0 });
  } else map.jumpTo({ center: DEFAULT_CENTER, zoom: 11 });

  // Names, as long as they fit on the map without covering each other.
  tags.splice(0).forEach((tag) => tag.remove());
  const used = wide ? [] : [[90, 110]];
  const label = (at, tag) => {
    const { x, y } = map.project(at);
    if (x < 50 || y < 90 || x > box.clientWidth - (wide ? 430 : 60) || y > box.clientHeight - 62) return;
    if (used.some(([a, b]) => Math.abs(a - x) < 110 && Math.abs(b - y) < 44)) return;
    used.push([x, y]);
    tags.push(landTag(map, at, tag));
  };
  if (loop) label(labelSpot(loop), { mark: '+', text: 'Could be yours', mine: true });
  const named = new Set();
  const list = [target?.base, ...bases].filter((base) => base?.boundary?.length >= 4);
  for (const base of list) {
    if (named.size >= 5) break;
    if (named.has(base.ownerUserId)) continue;
    const before = tags.length;
    const own = base.ownerUserId === userId;
    label(labelSpot(base.boundary), { mark: initial(base.ownerUsername), text: own ? 'You' : base.ownerUsername || 'Rival', mine: own });
    if (tags.length > before) named.add(base.ownerUserId);
  }
}

// The map at the top of Home. It is a picture to read and to open the real map, so the page can
// still be scrolled over it.
export default function HomeMap(props) {
  const { effective } = useTheme();
  const container = useRef(null);
  const mapRef = useRef(null);
  const tagsRef = useRef([]);
  const latest = useRef(null);
  latest.current = { ...props, theme: effective };
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const { bases, mine, here, target, example } = props;

  useEffect(() => {
    let map, observer, timer;
    setFailed(false);
    try {
      map = new maplibregl.Map({
        container: container.current, style: basemapStyle(latest.current.theme),
        center: here ? [here.lng, here.lat] : mine[0] ? [mine[0].centerLng, mine[0].centerLat] : DEFAULT_CENTER, zoom: 14,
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
        draw(map, latest.current, tagsRef.current);
      });
      map.on('error', (event) => console.warn('Part of the map could not load.', event.error?.message));
      let width = container.current.clientWidth;
      observer = new ResizeObserver(() => {
        if (!container.current) return;
        map.resize();
        if (container.current.clientWidth !== width) { width = container.current.clientWidth; draw(map, latest.current, tagsRef.current); }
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
    if (mapRef.current) draw(mapRef.current, latest.current, tagsRef.current);
  }, [bases, mine, here, target, example]);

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
