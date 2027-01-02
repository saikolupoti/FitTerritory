import maplibregl from 'maplibre-gl';
import { isFriend } from './friends.js';
import { rimOf, shineOf } from './land.js';
import { FRIEND_COLOR, MINE_COLOR, RIVAL_COLOR, mapSource, territoriesToGeoJSON } from './mapConfig.js';

const shape = (polygons) => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygons } });
const path = (points) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } });
// Land stays below the route and below the person's dot.
const above = (map) => ['route-casing', 'me-area'].find((id) => map.getLayer(id));

export function removeLand(map, id) {
  if (!map?.style) return;
  for (const layer of [`${id}-glow`, `${id}-edge`, `${id}-rim`, `${id}-shine`, id]) if (map.getLayer(layer)) map.removeLayer(layer);
  if (map.getSource(id)) map.removeSource(id);
}

// Land lying on the map: a fill with an edge, and a glow when it matters most.
export function flatLand(map, id, polygons, color, { fill = 0.34, line = 3, glow = 0, dash } = {}) {
  if (!map?.style) return;
  removeLand(map, id);
  map.addSource(id, { type: 'geojson', data: shape(polygons) });
  const before = above(map);
  if (glow) map.addLayer({ id: `${id}-glow`, type: 'line', source: id,
    paint: { 'line-color': color, 'line-width': glow, 'line-blur': glow * 0.8, 'line-opacity': 0.55 } }, before);
  map.addLayer({ id, type: 'fill', source: id, paint: { 'fill-color': color, 'fill-opacity': fill } }, before);
  map.addLayer({ id: `${id}-edge`, type: 'line', source: id, layout: { 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': line, ...(dash && { 'line-dasharray': dash }) } }, before);
}

// Maps with land are tilted, so the land can be seen standing up.
export const TILT = 45;

const LOOK = {
  mine: { color: MINE_COLOR, rim: '#a7f3c5' },
  friend: { color: FRIEND_COLOR, rim: '#ffe9a8' },
  rival: { color: RIVAL_COLOR, rim: '#ddd2ff' },
  // Land that becomes free soon, because its owner has not walked for a long time.
  mineFading: { color: '#a9d3b6', rim: '#e6f6eb' },
  friendFading: { color: '#ecdcae', rim: '#fdf6e0' },
  rivalFading: { color: '#cdc5e2', rim: '#f0ecfa' },
};
const kindOf = (item) => (item?.mine ? 'mine' : item?.friend ? 'friend' : 'rival') + (item?.fading ? 'Fading' : '');
const RIM_PIXELS = 2.5;
const metresPerPixel = (zoom) => 74_700 / 2 ** zoom;
// A height that looks the same at every zoom: metres for a number of pixels.
const pixels = (count) => ['interpolate', ['exponential', 0.5], ['zoom'],
  6, count * metresPerPixel(6), 20, count * metresPerPixel(20)];

// Each item is { rings, mine, friend, properties }.
function glassShapes(items, zoom) {
  const piece = (part, kind, coordinates, properties) => ({ type: 'Feature',
    properties: { ...properties, part, kind, mine: kind.startsWith('mine'), friend: kind.startsWith('friend') }, geometry: { type: 'MultiPolygon', coordinates } });
  const size = metresPerPixel(zoom);
  return { type: 'FeatureCollection', features: items.flatMap((item) => {
    const { rings, properties } = item, kind = kindOf(item);
    const rim = rings.flatMap((ring) => rimOf(ring, RIM_PIXELS * size)).map((quad) => [quad]);
    return [piece('block', kind, [rings], properties), ...(rim.length ? [piece('rim', kind, rim)] : []),
      ...shineOf(rings).map((band) => piece('shine', kind, [band]))];
  }) };
}

const drawn = new WeakMap(); // map -> id -> what is shown there, to fit the rim to a new zoom
const follow = (map) => {
  if (drawn.has(map)) return;
  drawn.set(map, new Map());
  map.on('zoomend', () => {
    const zoom = map.getZoom();
    for (const [id, entry] of drawn.get(map)) {
      if (Math.abs(entry.zoom - zoom) < 0.4 || !mapSource(map, id)) continue;
      entry.zoom = zoom;
      map.getSource(id).setData(glassShapes(entry.items, zoom));
    }
  });
};

// Land standing up like a plateau of coloured glass: green for the person's own, gold for friends,
// violet for rivals.
// `flat` is for phones that cannot draw this smoothly.
export function glassLand(map, id, items, { height = 1, opacity = 0.66, flat = false } = {}) {
  if (!map?.style) return;
  if (flat) {
    flatLand(map, id, items.map((item) => item.rings), LOOK[kindOf(items[0])].color, { fill: 0.62, line: 4, glow: 26 });
    return;
  }
  follow(map);
  const zoom = map.getZoom();
  drawn.get(map).set(id, { items, zoom });
  const source = map.getSource(id);
  if (source && map.getLayer(`${id}-rim`)) { source.setData(glassShapes(items, zoom)); return; }
  removeLand(map, id);
  map.addSource(id, { type: 'geojson', tolerance: 0, data: glassShapes(items, zoom) });
  const before = above(map), top = 18 * height;
  const look = (key) => ['match', ['get', 'kind'], ...Object.keys(LOOK).filter((kind) => kind !== 'rival').flatMap((kind) => [kind, LOOK[kind][key]]), LOOK.rival[key]];
  const layer = (name, part, paint) => map.addLayer({ id: name, type: 'fill-extrusion', source: id, filter: ['==', ['get', 'part'], part], paint }, before);
  const smooth = { 'fill-extrusion-opacity-transition': { duration: 1200 } };
  layer(id, 'block', { ...smooth, 'fill-extrusion-color': look('color'), 'fill-extrusion-height': pixels(top), 'fill-extrusion-opacity': opacity });
  layer(`${id}-shine`, 'shine', { ...smooth, 'fill-extrusion-color': '#fff', 'fill-extrusion-base': pixels(top), 'fill-extrusion-height': pixels(top + 0.2), 'fill-extrusion-opacity': 0.17 });
  layer(`${id}-rim`, 'rim', { ...smooth, 'fill-extrusion-color': look('rim'), 'fill-extrusion-base': pixels(top), 'fill-extrusion-height': pixels(top + 0.8), 'fill-extrusion-opacity': 0.85 });
}

const ringsOf = (base) => [base.boundary, ...(base.holes || [])];
export const glassItems = (bases, userId) => bases.filter((base) => base.boundary?.length >= 4).map((base) => ({
  rings: ringsOf(base), mine: base.ownerUserId === userId, friend: isFriend(base.ownerUserId), fading: base.fading,
  properties: { id: base.id, name: base.name, owner: base.ownerUsername || 'Unknown' },
}));

// All bases on a map, on the ground for their outline and standing up as glass.
export function showBases(map, bases, userId) {
  if (!mapSource(map, 'territories')) return;
  map.getSource('territories').setData(territoriesToGeoJSON(bases, userId));
  glassLand(map, 'land', glassItems(bases, userId));
}

export function guideLine(map, id, points, color) {
  if (!map?.style) return;
  if (!points) { removeLand(map, id); return; }
  const source = map.getSource(id);
  if (source) { source.setData(path(points)); return; }
  map.addSource(id, { type: 'geojson', data: path(points) });
  map.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': 4, 'line-dasharray': [0.2, 2] } }, above(map));
}

// A glass label with a round initial, like the faces in the app. Names come from players, so only as text.
export function landTag(map, at, { mark, text, mine = false, friend = false }) {
  const element = document.createElement('div');
  element.className = `land-tag ${mine ? 'mine' : friend ? 'friend' : ''}`;
  const face = document.createElement('i'), label = document.createElement('span');
  face.textContent = mark; label.textContent = text;
  element.append(face, label);
  return new maplibregl.Marker({ element }).setLngLat(at).addTo(map);
}

// While walking: the land this loop could win, and the way back to the start.
export function setLoopLand(map, land, back, closed) {
  if (!mapSource(map, 'route')) return;
  const source = map.getSource('loop-land');
  if (!land) removeLand(map, 'loop-land');
  else if (closed) glassLand(map, 'loop-land', [{ rings: land.rings, mine: true }], { height: 1.25, opacity: 0.72 });
  else if (source && map.getLayer('loop-land-edge')) source.setData(shape([land.rings])); // same look, new shape
  else flatLand(map, 'loop-land', [land.rings], MINE_COLOR, { fill: 0.2, line: 2.5, dash: [2, 1.6] });
  guideLine(map, 'loop-back', land && !closed ? back : null, MINE_COLOR);
}

export { MINE_COLOR, RIVAL_COLOR };
