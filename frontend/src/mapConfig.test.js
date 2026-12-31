import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  basemapStyle, applyBasemap, OSM_STYLE, territoriesToGeoJSON, lineToGeoJSON, routeHeading, playerFrame, mapSource, setMe, setRouteData,
} from './mapConfig.js';

// Validate against the style specification already installed with MapLibre.
const require = createRequire(import.meta.url);
const { validateStyleMin } = require('@maplibre/maplibre-gl-style-spec');

test('both keyless vector themes satisfy the installed MapLibre style specification', () => {
  for (const theme of ['light', 'dark']) {
    const style = basemapStyle(theme);
    assert.deepEqual(validateStyleMin(style).map(error => error.message), []);
    assert.equal(style.sources.basemap.type, 'vector');
    assert.equal(style.sources.basemap.url, 'https://tiles.openfreemap.org/planet');
    assert.equal(style.glyphs, 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf');
    assert.match(style.sources.basemap.attribution, /OpenMapTiles/);
    assert.match(style.sources.basemap.attribution, /https:\/\/www\.openstreetmap\.org\/copyright/);
    assert.doesNotMatch(JSON.stringify(style), /cartocdn|[?&]key=/i);
    assert.equal(new Set(style.layers.map(layer => layer.id)).size, style.layers.length);
    assert(style.layers.every(layer => layer.type === 'background' || layer.source === 'basemap'));
  }
  assert.deepEqual(OSM_STYLE, basemapStyle('light'));
  assert.deepEqual(basemapStyle('unknown'), basemapStyle('light'));
});

test('dark mode changes map and label colors without changing data or layout', () => {
  const light = basemapStyle('light');
  const dark = basemapStyle('dark');
  assert.deepEqual(light.sources, dark.sources);
  assert.deepEqual(light.layers.map(({ paint, ...layer }) => layer), dark.layers.map(({ paint, ...layer }) => layer));
  for (const id of ['basemap-background', 'basemap-water', 'basemap-roads', 'basemap-place-labels']) {
    assert.notDeepEqual(light.layers.find(layer => layer.id === id).paint, dark.layers.find(layer => layer.id === id).paint);
  }
});

test('live theme switches update only basemap paint and preserve gameplay overlays', () => {
  const style = basemapStyle('light');
  const layers = new Map(style.layers.map(layer => [layer.id, structuredClone(layer)]));
  const source = { type: 'vector' };
  const updates = [];
  const map = {
    style: {},
    getSource(id) { assert.equal(id, 'basemap'); return source; },
    getLayer(id) { return layers.get(id); },
    setPaintProperty(id, property, value) {
      assert(id.startsWith('basemap-'));
      layers.get(id).paint[property] = value;
      updates.push(id);
    },
    setStyle() { assert.fail('Do not replace a map style during GPS recording'); },
    removeSource() { assert.fail('Do not remove route or territory data'); },
    removeLayer() { assert.fail('Do not remove gameplay overlays'); },
  };
  for (const theme of ['dark', 'light', 'dark']) {
    applyBasemap(map, theme);
    for (const layer of basemapStyle(theme).layers) assert.deepEqual(layers.get(layer.id).paint, layer.paint);
  }
  assert(updates.length > 0);
  assert.equal(map.getSource('basemap'), source);
});

test('incomplete map loading cannot leave a partially updated theme', (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const map = {
    style: {},
    getSource() { return {}; },
    getLayer() { return undefined; },
    setPaintProperty() { assert.fail('Wait until all basemap layers are ready'); },
  };
  applyBasemap(map, 'dark');
  assert.equal(warning.mock.calls.length, 1);
  assert.match(warning.mock.calls[0].arguments[0], /not ready/);
  applyBasemap(null);
  assert.equal(warning.mock.calls.length, 1);
});

test('a route is drawn as separate lines around a GPS gap', () => {
  const coords = [[0, 0], [1, 0], [5, 0], [6, 0]];
  const lines = (breaks) => lineToGeoJSON(coords, breaks).features.map((f) => f.geometry.coordinates);
  assert.deepEqual(lines([2]), [[[0, 0], [1, 0]], [[5, 0], [6, 0]]]);
  assert.deepEqual(lines(undefined), [coords]);
  assert.deepEqual(lineToGeoJSON([]).features, []);
});

test('the heading arrow follows the last few metres', () => {
  assert.equal(Math.round(routeHeading([[78, 17], [78, 17.001]])), 0);
  assert.equal(Math.round(routeHeading([[78, 17], [78, 17.001], [78.001, 17.001]])), 90);
  assert.equal(routeHeading([[78, 17]]), null);
  assert.equal(routeHeading([]), null);
});

test('a player is framed around their newest base, not across cities', () => {
  const base = (centerLat, centerLng) => ({ centerLat, centerLng, boundary: [[centerLng, centerLat]] });
  const [newest, near, otherCity] = [base(17.4, 78.4), base(17.45, 78.45), base(12.3, 76.6)];
  assert.deepEqual(playerFrame([newest, otherCity, near]), [[78.4, 17.4], [78.45, 17.45]]);
  assert.deepEqual(playerFrame([]), []);
});

test('ground captured out of the middle of a base is drawn as a hole', () => {
  const boundary = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
  const hole = [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]];
  const base = { id: 'a', name: 'Base', ownerUserId: 'me', boundary };
  const rings = (value) => territoriesToGeoJSON([value], 'me').features[0].geometry.coordinates;
  assert.deepEqual(rings({ ...base, holes: [hole] }), [boundary, hole]);
  assert.deepEqual(rings(base), [boundary]);
});

test('nothing touches the map while its graphics are restarting', () => {
  const map = { style: null, getSource() { throw new Error('no style'); } };
  assert.equal(mapSource(map, 'route'), undefined);
  assert.equal(mapSource(null, 'route'), undefined);
  applyBasemap(map, 'dark');
  setMe(map, { lat: 17, lng: 78, accuracy: 10 });
  setRouteData(map, [[78, 17], [78.1, 17]]);
});
