import { splitAtBreaks } from './gpsFilter.js';

// Shared MapLibre configuration + GeoJSON helpers used by the Map and Record screens.

// OpenFreeMap serves OpenStreetMap vector data without an API key.
const BASEMAP_ATTR = '© <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
const MAP_COLORS = {
  light: {
    background: '#f5f1ea', urban: '#eee8de', green: '#d9e6cd', water: '#b5d6e6',
    building: '#e2dacd', road: '#ffffff', roadEdge: '#dbd2c4', path: '#a39a86',
    rail: '#bdb4a6', boundary: '#cfc5b6', label: '#4f473c', halo: '#fdfbf7',
  },
  dark: {
    background: '#191918', urban: '#20201e', green: '#22301f', water: '#173443',
    building: '#2b2a28', road: '#45423e', roadEdge: '#1d1c1b', path: '#857d70',
    rail: '#5c5852', boundary: '#55504a', label: '#dcd5ca', halo: '#191918',
  },
};

function basemapLayers(theme) {
  const colors = MAP_COLORS[theme] || MAP_COLORS.light;
  const layer = (id, sourceLayer, type, paint, options = {}) => ({
    id: `basemap-${id}`, type, source: 'basemap', 'source-layer': sourceLayer, paint, ...options,
  });
  const name = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name'], ''];
  const line = ['==', ['geometry-type'], 'LineString'];
  const polygon = ['==', ['geometry-type'], 'Polygon'];
  const road = ['all', line, ['!', ['in', ['get', 'class'], ['literal', ['path', 'track', 'rail', 'transit', 'ferry', 'aerialway']]]]];
  const majorRoad = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], 1.6, 1];
  const roadWidth = ['interpolate', ['exponential', 1.3], ['zoom'], 8, 0.5, 14, ['*', 2, majorRoad], 18, ['*', 12, majorRoad], 22, ['*', 48, majorRoad]];
  const roadCasing = ['interpolate', ['exponential', 1.3], ['zoom'], 8, 1, 14, ['+', 2, ['*', 2, majorRoad]], 18, ['+', 3, ['*', 12, majorRoad]], 22, ['+', 4, ['*', 48, majorRoad]]];
  const rounded = { 'line-cap': 'round', 'line-join': 'round' };
  const labelPaint = { 'text-color': colors.label, 'text-halo-color': colors.halo, 'text-halo-width': 1.5 };
  const labelLayout = { 'text-field': name, 'text-font': ['Noto Sans Regular'] };
  return [
    { id: 'basemap-background', type: 'background', paint: { 'background-color': colors.background } },
    layer('landcover', 'landcover', 'fill', { 'fill-color': colors.green, 'fill-opacity': 0.55 }, { filter: polygon }),
    layer('landuse', 'landuse', 'fill', {
      'fill-color': ['match', ['get', 'class'], ['park', 'recreation_ground', 'cemetery', 'grass', 'wood'], colors.green, colors.urban],
      'fill-opacity': 0.6,
    }, { filter: polygon }),
    layer('park', 'park', 'fill', { 'fill-color': colors.green, 'fill-opacity': 0.7 }, { filter: polygon }),
    layer('water', 'water', 'fill', { 'fill-color': colors.water }, { filter: polygon }),
    layer('waterway', 'waterway', 'line', {
      'line-color': colors.water, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 16, 3],
    }, { filter: line }),
    layer('buildings', 'building', 'fill', { 'fill-color': colors.building, 'fill-opacity': 0.85 }, { minzoom: 14, filter: polygon }),
    layer('road-casing', 'transportation', 'line', { 'line-color': colors.roadEdge, 'line-width': roadCasing }, { filter: road, layout: rounded }),
    layer('roads', 'transportation', 'line', { 'line-color': colors.road, 'line-width': roadWidth }, { filter: road, layout: rounded }),
    layer('paths', 'transportation', 'line', {
      'line-color': colors.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 18, 3],
      'line-dasharray': [2, 2],
    }, { minzoom: 12, filter: ['all', line, ['in', ['get', 'class'], ['literal', ['path', 'track']]]], layout: rounded }),
    layer('rail', 'transportation', 'line', { 'line-color': colors.rail, 'line-width': 1, 'line-dasharray': [3, 3] },
      { minzoom: 10, filter: ['all', line, ['in', ['get', 'class'], ['literal', ['rail', 'transit']]]] }),
    layer('boundaries', 'boundary', 'line', { 'line-color': colors.boundary, 'line-width': 1, 'line-dasharray': [4, 3] },
      { filter: ['all', line, ['<=', ['get', 'admin_level'], 6]] }),
    layer('road-labels', 'transportation_name', 'symbol', { ...labelPaint }, {
      minzoom: 13, filter: line,
      layout: { ...labelLayout, 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 14] },
    }),
    layer('place-labels', 'place', 'symbol', { ...labelPaint }, {
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        ...labelLayout, 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 12, 15, 18, 18],
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 100], 'text-max-width': 8,
      },
    }),
  ];
}

// Build a full MapLibre style for the given theme ('light' | 'dark').
export function basemapStyle(theme = 'light') {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      basemap: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: BASEMAP_ATTR },
    },
    layers: basemapLayers(theme),
  };
}

// Change only basemap paint: replacing the style would discard live GPS overlays.
// Phones can restart the graphics of a page, often after it was in the background. MapLibre has
// no style until it is back and throws if asked for a source, so always ask through this.
// It then fires 'style.load' again, which is when pages redraw.
export function mapSource(map, id) {
  return map?.style ? map.getSource(id) : undefined;
}

// If that happens before the style was ready, MapLibre has nothing to bring back: start it again.
export function restartable(map, theme) {
  map.on('webglcontextrestored', () => { if (!map.style) map.setStyle(basemapStyle(theme)); });
}

export function applyBasemap(map, theme = 'light') {
  if (!map?.style) return;
  const layers = basemapLayers(theme);
  if (!map.getSource('basemap') || layers.some((layer) => !map.getLayer(layer.id))) {
    console.warn('Unable to update basemap theme: vector layers are not ready. Existing map layers are unchanged.');
    return;
  }
  for (const layer of layers) {
    for (const [property, value] of Object.entries(layer.paint)) {
      map.setPaintProperty(layer.id, property, value);
    }
  }
}

// Backwards-compatible default (light) style.
export const OSM_STYLE = basemapStyle('light');

// Your bases and rivals': green and violet stay distinct with red-green colour blindness.
const MINE_COLOR = '#16a34a';
const RIVAL_COLOR = '#8b5cf6';

// Route colour: must stand out from the water and from both kinds of base.
export const ROUTE_COLOR = '#fc4c02';

export const DEFAULT_CENTER = [78.4867, 17.385]; // Hyderabad [lng, lat]

function circleAround({ lat, lng, accuracy }) {
  const dLat = accuracy / 111195, dLng = dLat / Math.max(Math.cos(lat * Math.PI / 180), 0.01);
  return Array.from({ length: 49 }, (_, i) => {
    const angle = (i % 48) / 48 * 2 * Math.PI;
    return [lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)];
  });
}

// Blue dot for the person, with a circle showing how sure the device is. Null removes it.
export function setMe(map, fix) {
  if (!map?.style) return;
  const data = { type: 'FeatureCollection', features: !fix ? [] : [
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circleAround(fix)] } },
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [fix.lng, fix.lat] } },
  ] };
  if (map.getSource('me')) { map.getSource('me').setData(data); return; }
  if (!fix) return;
  map.addSource('me', { type: 'geojson', data });
  map.addLayer({ id: 'me-area', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': '#1d74f5', 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 8, 'circle-color': '#1d74f5', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
}

// Close in on a good position; for a rough one show the whole area the person may be in.
export function frameMe(map, fix, { zoom = 15, duration = 700 } = {}) {
  if (fix.accuracy <= 200) { map.easeTo({ center: [fix.lng, fix.lat], zoom, duration }); return; }
  const ring = circleAround(fix);
  const lngs = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 20, maxZoom: zoom, duration });
}

export function territoriesToGeoJSON(list, myUserId) {
  return {
    type: 'FeatureCollection',
    features: (list || [])
      .filter((t) => t.boundary && t.boundary.length >= 4)
      .map((t) => ({
        type: 'Feature',
        properties: {
          id: t.id,
          name: t.name,
          owner: t.ownerUsername || 'Unknown',
          mine: t.ownerUserId === myUserId,
        },
        geometry: { type: 'Polygon', coordinates: [t.boundary, ...(t.holes || [])] },
      })),
  };
}

// The [lng, lat] points to frame for one player: their newest base and any others within
// about 15 km. Framing bases in different cities would make each too small to see.
export function playerFrame(bases) {
  const newest = bases[0];
  if (!newest) return [];
  const perLng = 111.195 * Math.cos(newest.centerLat * Math.PI / 180);
  return bases.filter((t) => Math.hypot((t.centerLng - newest.centerLng) * perLng,
    (t.centerLat - newest.centerLat) * 111.195) <= 15).flatMap((t) => t.boundary || []);
}

// One line per continuous stretch, so a GPS gap is never drawn as a straight line.
export function lineToGeoJSON(coords, breaks = []) {
  return {
    type: 'FeatureCollection',
    features: splitAtBreaks(coords, breaks).filter((part) => part.length >= 2)
      .map((part) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: part } })),
  };
}

// Compass direction (0 = north) of the last few metres, or null when unknown.
export function routeHeading(coords) {
  const head = coords[coords.length - 1];
  if (!head) return null;
  const perLng = 111195 * Math.cos(head[1] * Math.PI / 180);
  for (let i = coords.length - 2; i >= 0; i--) {
    const east = (head[0] - coords[i][0]) * perLng, north = (head[1] - coords[i][1]) * 111195;
    if (Math.hypot(east, north) >= 10) return (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
  }
  return null;
}

// A small white arrowhead pointing right, drawn once and rotated by the map.
function arrowImage(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = size * 0.16;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.35, size * 0.2);
  ctx.lineTo(size * 0.68, size * 0.5);
  ctx.lineTo(size * 0.35, size * 0.8);
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

// Adds the territory fill/line layers to a loaded map (green = mine, violet = rivals).
export function addTerritoryLayers(map) {
  if (mapSource(map, 'territories')) return;
  map.addSource('territories', { type: 'geojson', data: territoriesToGeoJSON([], null) });
  map.addLayer({
    id: 'terr-fill', type: 'fill', source: 'territories',
    paint: { 'fill-color': ['case', ['get', 'mine'], MINE_COLOR, RIVAL_COLOR], 'fill-opacity': 0.32 },
  });
  map.addLayer({
    id: 'terr-line', type: 'line', source: 'territories',
    layout: { 'line-join': 'round' },
    paint: {
      'line-color': ['case', ['get', 'mine'], MINE_COLOR, RIVAL_COLOR],
      'line-width': 2.5,
      'line-opacity': 0.9,
    },
  });
  // Owner name is shown on tap via attachTerritoryPopup (no glyphs needed).
}

// Fill a newly won base with green, on top of the ordinary colouring. Null removes it.
export function celebrateBase(map, base) {
  if (!mapSource(map, 'territories') || !map.getLayer('route-casing')) return;
  for (const id of ['claim-fill', 'claim-line']) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource('claim')) map.removeSource('claim');
  if (!(base?.boundary?.length >= 4)) return;
  map.addSource('claim', { type: 'geojson', data: territoriesToGeoJSON([base], base.ownerUserId) });
  map.addLayer({ id: 'claim-fill', type: 'fill', source: 'claim',
    paint: { 'fill-color': MINE_COLOR, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 1300, delay: 250 } } }, 'route-casing');
  map.addLayer({ id: 'claim-line', type: 'line', source: 'claim', layout: { 'line-join': 'round' },
    paint: { 'line-color': MINE_COLOR, 'line-width': 0, 'line-width-transition': { duration: 1300, delay: 250 } } }, 'route-casing');
  map.once('render', () => {
    if (!map.style || !map.getLayer('claim-fill')) return;
    map.setPaintProperty('claim-fill', 'fill-opacity', 0.38);
    map.setPaintProperty('claim-line', 'line-width', 5);
  });
}

// Wire a click popup on territories: tap a base to see who owns it. Pass the
// maplibregl.Popup constructor from the caller to avoid a second import.
export function attachTerritoryPopup(map, PopupCtor) {
  const popup = new PopupCtor({ closeButton: true, closeOnClick: true, offset: 10 });
  map.on('click', 'terr-fill', (e) => {
    const f = e.features?.[0];
    if (!f) return;
    const p = f.properties || {};
    const mine = p.mine === true || p.mine === 'true';
    const who = mine ? 'You' : (p.owner || 'Rival');
    const content = document.createElement('div');
    content.className = 'terr-pop';
    const title = document.createElement('b');
    title.textContent = p.name || 'Base';
    const owner = document.createElement('div');
    owner.className = mine ? 'mine' : 'rival';
    owner.textContent = mine ? 'Your base' : `${who}'s base`;
    const detail = document.createElement('small');
    detail.textContent = mine ? 'This territory belongs to you.' : `This territory belongs to ${who}.`;
    content.append(title, owner, detail);
    popup
      .setLngLat(e.lngLat)
      .setDOMContent(content)
      .addTo(map);
  });
  map.on('mouseenter', 'terr-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'terr-fill', () => { map.getCanvas().style.cursor = ''; });
}

// Adds the route layers used while recording/drawing:
//  - a white casing under an orange track line, with arrows showing direction
//  - vertex dots (draw mode)
//  - a green start dot + orange current/head dot with a heading arrow
export function addRouteLayers(map) {
  if (mapSource(map, 'route')) return;
  map.addSource('route', { type: 'geojson', data: lineToGeoJSON([]) });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 },
  });
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ROUTE_COLOR, 'line-width': 6 },
  });
  if (!map.hasImage('route-arrow')) map.addImage('route-arrow', arrowImage(32), { pixelRatio: 2 });
  map.addLayer({
    id: 'route-arrows', type: 'symbol', source: 'route', minzoom: 14,
    layout: {
      'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': 'route-arrow', 'icon-size': 0.6,
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
    },
  });

  map.addSource('route-pts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-dots', type: 'circle', source: 'route-pts',
    paint: { 'circle-radius': 4, 'circle-color': ROUTE_COLOR, 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' },
  });

  map.addSource('route-ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-ends-layer', type: 'circle', source: 'route-ends',
    paint: {
      'circle-radius': ['match', ['get', 'kind'], 'start', 7, 9],
      'circle-color': ['match', ['get', 'kind'], 'start', '#16a34a', /* head */ ROUTE_COLOR],
      'circle-stroke-width': 2.5,
      'circle-stroke-color': '#fff',
    },
  });
  map.addLayer({
    id: 'route-heading', type: 'symbol', source: 'route-ends', filter: ['has', 'bearing'],
    layout: {
      'icon-image': 'route-arrow', 'icon-size': 0.8, 'icon-rotate': ['-', ['get', 'bearing'], 90],
      'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
    },
  });
}

// Updates every route layer from a coordinate array of [lng, lat].
//  closeLoop    — connect last point back to the first (draw mode preview)
//  showVertices — render a dot at every point (draw mode)
//  breaks       — indexes where a new stretch begins after a GPS gap
export function setRouteData(map, coords, { closeLoop = false, showVertices = false, breaks = [] } = {}) {
  if (!mapSource(map, 'route')) return;
  const line = closeLoop && coords.length >= 3 ? [...coords, coords[0]] : coords;
  map.getSource('route').setData(lineToGeoJSON(line, breaks));

  map.getSource('route-pts').setData({
    type: 'FeatureCollection',
    features: showVertices
      ? coords.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p } }))
      : [],
  });

  const ends = [];
  if (coords.length >= 1) {
    ends.push({ type: 'Feature', properties: { kind: 'start' }, geometry: { type: 'Point', coordinates: coords[0] } });
  }
  if (coords.length >= 2) {
    const last = splitAtBreaks(coords, breaks).pop();
    const bearing = showVertices ? null : routeHeading(last);
    ends.push({ type: 'Feature', properties: { kind: 'head', ...(bearing != null && { bearing }) }, geometry: { type: 'Point', coordinates: coords[coords.length - 1] } });
  }
  map.getSource('route-ends').setData({ type: 'FeatureCollection', features: ends });
}

export function clearRoute(map) {
  setRouteData(map, [], {});
}
