import test from 'node:test';
import assert from 'node:assert/strict';
import { createGpsTracker, haversine } from './gpsFilter.js';

const point = { lat: 17.385, lng: 78.4867, accuracy: 8, speed: 1.4 };

test('invalid and inaccurate readings cannot initialize the route', () => {
  const tracker = createGpsTracker();
  for (const update of [{ lat: NaN }, { lng: Infinity }, { lat: 91 }, { lng: -181 },
    { accuracy: -1 }, { accuracy: 0 }, { accuracy: NaN }, { accuracy: 100 }]) {
    assert.equal(tracker.push({ ...point, ...update }, 1000).accepted, false);
  }
  assert.equal(tracker.push(point, NaN).accepted, false);
  assert.equal(tracker.push(point, 0).accepted, false);
  assert.equal(tracker.push(point, 1000).accepted, true);
});

test('duplicate and out-of-order timestamps cannot rewind the filter', () => {
  const tracker = createGpsTracker();
  tracker.push(point, 1000);
  assert.equal(tracker.push(point, 1000).reason, 'stale-reading');
  assert.equal(tracker.push(point, 500).reason, 'stale-reading');
  assert.equal(tracker.push({ ...point, lat: 17.3851 }, 11000).accepted, true);
});

test('jump outliers are rejected and ordinary movement still works afterward', () => {
  const tracker = createGpsTracker();
  tracker.push(point, 1000);
  assert.equal(tracker.push({ ...point, lat: 18 }, 2000).reason, 'jump');
  assert.equal(tracker.push({ ...point, lat: 17.3851 }, 11000).accepted, true);
});

test('distance stays finite for coincident and antipodal coordinates', () => {
  assert.equal(haversine(17, 78, 17, 78), 0);
  assert(Number.isFinite(haversine(0, 0, 0, 180)));
});
