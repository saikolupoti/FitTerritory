import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRoute, createGpsTracker, findBreaks, haversine, routeMeters, splitAtBreaks } from './gpsFilter.js';

const point = { lat: 17.385, lng: 78.4867, accuracy: 8, speed: 1.4 };
const START = 1_000_000;

// A repeatable walk east from `point`: one reading per second with GPS-like wander.
function walk(seconds, { speed = 1.4, from = 0, at = START, wander = 4, reportSpeed = true } = {}) {
  let seed = 7, ex = 0, ey = 0;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  return Array.from({ length: seconds }, (_, i) => {
    ex = ex * 0.96 + random() * wander; ey = ey * 0.96 + random() * wander;
    return {
      lat: point.lat + ey / 111195, lng: point.lng + (from + speed * i + ex) / (111195 * Math.cos(point.lat * Math.PI / 180)),
      accuracy: 6, speed: reportSpeed ? speed : null, t: at + i * 1000,
    };
  });
}
const metres = (route) => routeMeters(route, findBreaks(route));
const follow = (readings, tracker = createGpsTracker()) => readings.map((r) => ({ t: r.t, ...tracker.push(r, r.t) }));
const locked = () => {
  const tracker = createGpsTracker();
  for (const t of [1000, 2000, 3000]) tracker.push(point, t);
  return tracker;
};

test('invalid and inaccurate readings never count towards a route', () => {
  const tracker = createGpsTracker();
  for (const update of [{ lat: NaN }, { lng: Infinity }, { lat: 91 }, { lng: -181 },
    { accuracy: -1 }, { accuracy: 0 }, { accuracy: NaN }, { accuracy: 100 }]) {
    assert.equal(tracker.push({ ...point, ...update }, 1000).accepted, false);
  }
  assert.equal(tracker.push(point, NaN).accepted, false);
  assert.equal(tracker.push(point, 0).accepted, false);
  assert.equal(tracker.push(point, 1000).reason, 'locking');
  assert.equal(tracker.push(point, 2000).reason, 'locking');
  assert.equal(tracker.push(point, 3000).accepted, true);
});

test('duplicate and out-of-order timestamps cannot rewind the filter', () => {
  const tracker = locked();
  assert.equal(tracker.push(point, 3000).reason, 'stale-reading');
  assert.equal(tracker.push(point, 500).reason, 'stale-reading');
  assert.equal(tracker.push({ ...point, lat: 17.3851 }, 13000).accepted, true);
});

test('jump outliers are rejected and ordinary movement still works afterward', () => {
  const tracker = locked();
  assert.equal(tracker.push({ ...point, lat: 18 }, 4000).reason, 'jump');
  assert.equal(tracker.push({ ...point, lat: 17.3851 }, 13000).accepted, true);
});

test('distance stays finite for coincident and antipodal coordinates', () => {
  assert.equal(haversine(17, 78, 17, 78), 0);
  assert(Number.isFinite(haversine(0, 0, 0, 180)));
});

test('a wrong first fix is forgotten instead of starting the route', () => {
  const readings = [{ ...point, lat: point.lat + 0.004, t: START - 1000 }, ...walk(200)];
  for (const route of [cleanRoute(readings), follow(readings).filter((r) => r.accepted).map((r) => r.point)]) {
    assert(haversine(route[0].lat, route[0].lng, point.lat, point.lng) < 20);
  }
});

test('a walk keeps its length, live and after the final clean', () => {
  const readings = walk(600); // 839 m
  assert(Math.abs(metres(cleanRoute(readings)) - 839) < 839 * 0.05);
  const live = follow(readings).filter((r) => r.accepted).map((r) => ({ ...r.point, t: r.t }));
  assert(Math.abs(metres(live) - 839) < 839 * 0.1);
});

test('waiting at a crossing adds almost no distance', () => {
  for (const reportSpeed of [true, false]) {
    const before = walk(200, { reportSpeed });
    const wait = walk(300, { speed: 0, from: 280, at: START + 200_000, reportSpeed });
    const after = walk(200, { from: 280, at: START + 500_000, reportSpeed });
    const total = metres(cleanRoute([...before, ...wait, ...after]));
    assert(Math.abs(total - 560) < 560 * 0.12, `${total} m with speed reported: ${reportSpeed}`);
  }
});

test('a phone that always reports zero speed still records a walk', () => {
  const readings = walk(600).map((r) => ({ ...r, speed: 0, accuracy: 30 }));
  assert(metres(cleanRoute(readings)) > 700);
});

test('lost signal leaves a gap that is neither joined nor counted', () => {
  const readings = [...walk(200), ...walk(200, { from: 780, at: START + 500_000 })];
  const route = cleanRoute(readings);
  const breaks = findBreaks(route);
  assert.equal(breaks.length, 1);
  assert(Math.abs(routeMeters(route, breaks) - 558) < 40);
  assert.deepEqual(splitAtBreaks(route, breaks).flat(), route);
});

test('walking on after a pause and a drive keeps both walks', () => {
  const readings = [...walk(400), ...walk(400, { from: 20_560, at: START + 1_000_000 })];
  for (const route of [cleanRoute(readings), follow(readings).filter((r) => r.accepted).map((r) => ({ ...r.point, t: r.t }))]) {
    assert.equal(findBreaks(route).length, 1);
    assert(Math.abs(metres(route) - 1117) < 1117 * 0.1, `${metres(route)} m`);
  }
});

test('a phone that updates only every 40 seconds still records a walk', () => {
  const readings = walk(800).filter((_, i) => i % 40 === 0);
  assert(Math.abs(metres(cleanRoute(readings)) - 1092) < 1092 * 0.1);
});

test('a short dropout and a pause on the spot do not split the route', () => {
  const dropout = [...walk(100), ...walk(100, { from: 168, at: START + 120_000 })];
  const pause = [...walk(100), ...walk(100, { from: 140, at: START + 700_000 })];
  for (const readings of [dropout, pause]) assert.deepEqual(findBreaks(cleanRoute(readings)), []);
});

test('walking and running in one recording both keep their length', () => {
  const readings = [...walk(300), ...walk(300, { speed: 3.3, from: 420, at: START + 300_000 }),
    ...walk(300, { from: 1410, at: START + 600_000 })]; // 420 + 990 + 420 m
  const meters = routeMeters(cleanRoute(readings));
  assert.ok(Math.abs(meters - 1830) < 75, `${meters} m`);
});
