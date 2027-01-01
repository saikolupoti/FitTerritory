import maplibregl from 'maplibre-gl';
import { MINE_COLOR, RIVAL_COLOR, ROUTE_COLOR, mapSource } from './mapConfig.js';

const shape = (polygons) => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygons } });
const path = (points) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } });
// Land stays below the route and below the person's dot.
const above = (map) => ['route-casing', 'me-area'].find((id) => map.getLayer(id));

export function removeLand(map, id) {
  if (!map?.style) return;
  for (const layer of [`${id}-glow`, `${id}-edge`, id]) if (map.getLayer(layer)) map.removeLayer(layer);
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

// Land standing up from a tilted map. `flat` is for phones that cannot draw this smoothly.
export function raisedLand(map, id, polygons, color, { height = 55, opacity = 0.8, flat = false } = {}) {
  if (!map?.style) return;
  const source = map.getSource(id);
  if (source) { source.setData(shape(polygons)); return; }
  if (flat) { flatLand(map, id, polygons, color, { fill: 0.62, line: 4, glow: 26 }); return; }
  map.addSource(id, { type: 'geojson', data: shape(polygons) });
  const before = above(map);
  map.addLayer({ id: `${id}-glow`, type: 'line', source: id,
    paint: { 'line-color': color, 'line-width': 30, 'line-blur': 26, 'line-opacity': 0.6 } }, before);
  map.addLayer({ id, type: 'fill-extrusion', source: id,
    paint: { 'fill-extrusion-color': color, 'fill-extrusion-height': height, 'fill-extrusion-opacity': opacity } }, before);
}

export function guideLine(map, id, points, color = ROUTE_COLOR) {
  if (!map?.style) return;
  if (!points) { removeLand(map, id); return; }
  const source = map.getSource(id);
  if (source) { source.setData(path(points)); return; }
  map.addSource(id, { type: 'geojson', data: path(points) });
  const before = above(map), layout = { 'line-cap': 'round' };
  map.addLayer({ id: `${id}-edge`, type: 'line', source: id, layout, paint: { 'line-color': '#fff', 'line-width': 8, 'line-opacity': 0.85 } }, before);
  map.addLayer({ id, type: 'line', source: id, layout, paint: { 'line-color': color, 'line-width': 4, 'line-dasharray': [0.2, 2] } }, before);
}

// A glass label with a round initial, like the faces in the app. Names come from players, so only as text.
export function landTag(map, at, { mark, text, mine = false }) {
  const element = document.createElement('div');
  element.className = `land-tag ${mine ? 'mine' : ''}`;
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
  else if (source && Boolean(map.getLayer('loop-land-glow')) === closed) source.setData(shape([land.rings])); // same look, new shape
  else flatLand(map, 'loop-land', [land.rings], MINE_COLOR, closed ? { fill: 0.5, line: 5, glow: 30 } : { fill: 0.2, line: 2.5, dash: [2, 1.6] });
  guideLine(map, 'loop-back', land && !closed ? back : null, MINE_COLOR);
}

export { MINE_COLOR, RIVAL_COLOR };
