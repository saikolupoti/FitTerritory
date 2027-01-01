import test from 'node:test';
import assert from 'node:assert/strict';
import { aboutSize, cut, findTargets, inside, labelSpot, landSize, metresAround, metresText, nearestEdge, rimOf, shineOf, sweep, takenLand } from './land.js';
import { landEstimate } from './landEstimate.js';

const { from } = metresAround([78.38, 17.44]);
const ring = (...corners) => [...corners, corners[0]].map(from);
const box = (x, y, w, h = w) => ring([x, y], [x + w, y], [x + w, y + h], [x, y + h]);
const base = (id, boundary, more) => ({ id, ownerUserId: 'r', ownerUsername: 'Ravi', areaSqM: 90000, capturedAt: '2026-01-01T00:00:00Z', boundary, ...more });
const size = (rings) => { const m = metresAround([78.38, 17.44]); const r = rings[0].map(m.to); return Math.abs(r.slice(1).reduce((s, p, i) => s + r[i][0] * p[1] - p[0] * r[i][1], 0) / 2); };
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);

test('distance to land', () => {
  const edge = nearestEdge(from([0, 0]), box(300, -50, 100));
  near(edge.away, 300, 1);
  assert.equal(edge.within, false);
  assert.equal(nearestEdge(from([0, 0]), box(-50, -50, 100)).within, true);
});

test('targets are rivals, unprotected and the shortest outing first', () => {
  const now = Date.parse('2026-01-02T00:00:00Z');
  const list = [base('far', box(2000, 0, 300)), base('near', box(400, 0, 300)), base('mine', box(100, 0, 300), { ownerUserId: 'me' }),
    base('fresh', box(200, 0, 300), { capturedAt: '2026-01-01T23:30:00Z' }), base('abroad', box(9000, 0, 300)), base('huge', box(50, 0, 4000)), base('broken', [])];
  assert.deepEqual(findTargets(list, 'me', from([0, 0]), now).map((t) => t.base.id), ['near', 'far']);
});

test('a label sits inside a curved area', () => {
  const u = ring([0, 0], [300, 0], [300, 300], [220, 300], [220, 60], [80, 60], [80, 300], [0, 300]);
  assert.ok(inside(labelSpot(u), u));
});

test('colour sweeps over an area', () => {
  near(size(sweep([box(0, 0, 200)], 0.5)), 20000, 50);
  near(size(sweep([box(0, 0, 200)], 1)), 40000, 50);
  near(size(sweep([box(0, 0, 200)], 0.25, 0)), 10000, 50);
});

test('only the land a walk changed counts as taken', () => {
  const before = [base('gone', box(0, 0, 300)), base('cut', box(200, 0, 300)), base('same', box(100, 100, 300)), base('other', box(0, 0, 300), { ownerUsername: 'Meera' }), base('away', box(5000, 0, 300))];
  const after = [base('cut', box(300, 0, 200), { areaSqM: 60000 }), base('same', box(100, 100, 300)), before[3]];
  assert.deepEqual(takenLand(before, after, 'Ravi', box(0, 0, 400)).map((b) => b.id), ['gone', 'cut']);
});

test('the land a loop could win leaves out the hidden start', () => {
  const walk = (...corners) => corners.slice(1).flatMap(([x, y], i) => Array.from({ length: 30 }, (_, k) =>
    from([corners[i][0] + (x - corners[i][0]) * k / 30, corners[i][1] + (y - corners[i][1]) * k / 30]))).map(([lng, lat]) => ({ lng, lat }));
  const big = landEstimate(walk([0, 0], [600, 0], [600, 600], [0, 600], [0, 50]), 200);
  near(big.area, 360000 - Math.PI * 200 ** 2 / 4, 4000);
  assert.ok(inside(big.label, big.rings[0]));
  near(landEstimate(walk([0, 0], [600, 0], [600, 600], [0, 600], [0, 50]), 0).area, 360000, 4000);
  assert.equal(landEstimate(walk([0, 0], [130, 0], [130, 130], [0, 130], [0, 10]), 200), null); // all of it is hidden
  assert.equal(landEstimate(walk([0, 0], [900, 0], [0, 0]), 200), null); // there and back the same way
  assert.ok(landEstimate(walk([0, 0], [500, 0], [500, 500], [1000, 500], [1000, 0], [400, 0], [0, 400], [0, 30]), 200).area > 2000); // crosses itself
  assert.equal(landEstimate([], 200), null);
});

test('sizes and distances read well', () => {
  assert.equal(landSize(604146.4), `${(604146).toLocaleString()} m²`);
  assert.equal(landSize(1849881), '1.85 km²');
  assert.equal(aboutSize(217900), `${(218000).toLocaleString()} m²`);
  assert.equal(aboutSize(2345), `${(2300).toLocaleString()} m²`);
  assert.equal(metresText(3), '10 m');
  assert.equal(metresText(718), '720 m');
  assert.equal(metresText(1540), '1.5 km');
});

test('the two sides of a cut make the whole area', () => {
  const ring = box(0, 0, 200), middle = (ring[0][0] + ring[2][0]) / 2;
  const left = size(cut([ring], middle, [1, 0])), right = size(cut([ring], -middle, [-1, 0]));
  near(left + right, 40000, 50);
  near(left, 20000, 50);
  assert.deepEqual(cut([ring], ring[0][0] - 1, [1, 0]), []);
});

test('glass has a rim along every edge and light across it', () => {
  const ring = box(0, 0, 200);
  const rim = rimOf(ring, 4);
  assert.equal(rim.length, 4);
  rim.forEach((quad) => near(size([quad]), 204 * 4, 5));
  assert.deepEqual(rimOf([ring[0], ring[0], ring[0], ring[0]], 4), []);
  const light = shineOf([ring]);
  assert.equal(light.length, 2);
  light.forEach((band) => assert.ok(size(band) > 0 && size(band) < 12000));
  assert.ok(rimOf(ring, 5000).flat(2).every(Number.isFinite)); // seen from very far away
});
