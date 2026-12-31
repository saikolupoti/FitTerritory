import assert from 'node:assert/strict';
import test from 'node:test';
import { publicRoute } from './shareImage.js';
import { haversine } from './gpsFilter.js';

const at = (x, y) => [78.38 + x / 106083, 17.44 + y / 111195];
const box = (x0, y0, x1, y1) => ({ boundary: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)], holes: [] });
const meters = (a, b) => haversine(a[1], a[0], b[1], b[0]);
const route = [at(0, 0), at(1000, 0)];

test('a shared picture shows nothing outside bases', () => {
  assert.deepEqual(publicRoute(route, [], [], 200), []);
  const lines = publicRoute(route, [], [box(400, -20, 700, 20)], 200);
  assert.equal(lines.length, 1);
  for (const point of lines[0]) assert.ok(meters(point, at(0, 0)) >= 399 && meters(point, at(0, 0)) <= 701);
});

test('the start and finish are left out even when a base covers them', () => {
  const lines = publicRoute(route, [], [box(-50, -50, 1050, 50)], 250);
  assert.equal(lines.length, 1);
  for (const point of lines[0]) assert.ok(meters(point, route[0]) >= 249 && meters(point, route[1]) >= 249);
  assert.deepEqual(publicRoute([at(0, 0), at(350, 0)], [], [box(-50, -50, 1050, 50)], 200), []);
});

test('holes and GPS gaps are not drawn', () => {
  const base = { ...box(-50, -50, 1050, 50), holes: [box(450, -30, 550, 30).boundary] };
  assert.equal(publicRoute(route, [], [base], 200).length, 2);
  const gap = [at(0, 0), at(400, 0), at(600, 0), at(1000, 0)];
  const lines = publicRoute(gap, [2], [box(-50, -50, 1050, 50)], 100);
  assert.equal(lines.length, 2);
  for (const point of lines.flat()) assert.ok(!(meters(point, at(0, 0)) > 405 && meters(point, at(0, 0)) < 595));
});
