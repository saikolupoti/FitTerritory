// Shared MapLibre configuration + GeoJSON helpers used by the Map and Record screens.

// Free CARTO raster basemaps — no API key. Voyager for light, dark-matter for dark.
const BASEMAP_TILES = {
  light: [
    'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
    'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
    'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
    'https://d.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
  ],
  dark: [
    'https://a.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png',
    'https://b.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png',
    'https://c.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png',
    'https://d.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png',
  ],
};
const BASEMAP_ATTR = '© OpenStreetMap contributors © CARTO';

// Build a full MapLibre style for the given theme ('light' | 'dark').
export function basemapStyle(theme = 'light') {
  const tiles = BASEMAP_TILES[theme] || BASEMAP_TILES.light;
  return {
    version: 8,
    sources: {
      basemap: { type: 'raster', tiles, tileSize: 256, attribution: BASEMAP_ATTR },
    },
    layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }],
  };
}

// Swap the basemap tiles live when the theme changes, keeping all other
// layers (territories, route) intact.
export function applyBasemap(map, theme = 'light') {
  if (!map) return;
  const tiles = BASEMAP_TILES[theme] || BASEMAP_TILES.light;
  const src = map.getSource('basemap');
  if (src && typeof src.setTiles === 'function') {
    src.setTiles(tiles);
    return;
  }
  // Fallback: rebuild the basemap layer/source beneath everything else.
  try {
    if (map.getLayer('basemap')) map.removeLayer('basemap');
    if (map.getSource('basemap')) map.removeSource('basemap');
    map.addSource('basemap', { type: 'raster', tiles, tileSize: 256, attribution: BASEMAP_ATTR });
    const first = map.getStyle().layers?.[0]?.id;
    map.addLayer({ id: 'basemap', type: 'raster', source: 'basemap' }, first);
  } catch { /* ignore */ }
}

// Backwards-compatible default (light) style.
export const OSM_STYLE = basemapStyle('light');

export const DEFAULT_CENTER = [78.4867, 17.385]; // Hyderabad [lng, lat]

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
        geometry: { type: 'Polygon', coordinates: [t.boundary] },
      })),
  };
}

export function lineToGeoJSON(coords) {
  return {
    type: 'FeatureCollection',
    features: coords.length
      ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } }]
      : [],
  };
}

// Adds the territory fill/line layers to a loaded map (green = mine, red = rivals).
export function addTerritoryLayers(map) {
  map.addSource('territories', { type: 'geojson', data: territoriesToGeoJSON([], null) });
  map.addLayer({
    id: 'terr-fill', type: 'fill', source: 'territories',
    paint: { 'fill-color': ['case', ['get', 'mine'], '#16a34a', '#ef4444'], 'fill-opacity': 0.30 },
  });
  map.addLayer({
    id: 'terr-line', type: 'line', source: 'territories',
    layout: { 'line-join': 'round' },
    paint: {
      'line-color': ['case', ['get', 'mine'], '#16a34a', '#ef4444'],
      'line-width': 2.5,
      'line-opacity': 0.9,
    },
  });
  // Owner name is shown on tap via attachTerritoryPopup (no glyphs needed).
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
    popup
      .setLngLat(e.lngLat)
      .setHTML(
        `<div class="terr-pop">` +
        `<b>${p.name || 'Base'}</b>` +
        `<div class="${mine ? 'mine' : 'rival'}">${mine ? '🟢 Your base' : '🔴 ' + who + "'s base"}</div>` +
        `<small>This territory belongs to ${who}.</small>` +
        `</div>`
      )
      .addTo(map);
  });
  map.on('mouseenter', 'terr-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'terr-fill', () => { map.getCanvas().style.cursor = ''; });
}

// Adds the route layers used while recording/drawing:
//  - a white "casing" under a bold orange track line (Strava-style)
//  - vertex dots (draw mode)
//  - a green start dot + orange current/head dot
export function addRouteLayers(map) {
  map.addSource('route', { type: 'geojson', data: lineToGeoJSON([]) });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 },
  });
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fc4c02', 'line-width': 5 },
  });

  map.addSource('route-pts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-dots', type: 'circle', source: 'route-pts',
    paint: { 'circle-radius': 4, 'circle-color': '#fc4c02', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' },
  });

  map.addSource('route-ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'route-ends-layer', type: 'circle', source: 'route-ends',
    paint: {
      'circle-radius': 7,
      'circle-color': ['match', ['get', 'kind'], 'start', '#16a34a', /* head */ '#fc4c02'],
      'circle-stroke-width': 2.5,
      'circle-stroke-color': '#fff',
    },
  });
}

// Updates every route layer from a coordinate array of [lng, lat].
//  closeLoop    — connect last point back to the first (draw mode preview)
//  showVertices — render a dot at every point (draw mode)
export function setRouteData(map, coords, { closeLoop = false, showVertices = false } = {}) {
  if (!map || !map.getSource('route')) return;
  const line = closeLoop && coords.length >= 3 ? [...coords, coords[0]] : coords;
  map.getSource('route').setData(lineToGeoJSON(line));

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
    ends.push({ type: 'Feature', properties: { kind: 'head' }, geometry: { type: 'Point', coordinates: coords[coords.length - 1] } });
  }
  map.getSource('route-ends').setData({ type: 'FeatureCollection', features: ends });
}

export function clearRoute(map) {
  setRouteData(map, [], {});
}
