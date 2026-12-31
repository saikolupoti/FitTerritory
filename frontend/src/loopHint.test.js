import assert from 'node:assert/strict';
import test from 'node:test';
import { loopHint } from './loopHint.js';

const at = (x, y) => ({ lat: 17.44 + y / 111195, lng: 78.38 + x / 106083 });
const line = (corners) => corners.slice(1).flatMap(([x, y], i) => Array.from({ length: 20 }, (_, s) =>
  at(corners[i][0] + (x - corners[i][0]) * s / 20, corners[i][1] + (y - corners[i][1]) * s / 20))).concat([at(...corners.at(-1))]);

test('loopHint guides a walker back to the start', () => {
  assert.equal(loopHint([]), null);
  assert.equal(loopHint(line([[0, 0], [250, 0]])), null); // too short to talk about loops
  const out = loopHint(line([[0, 0], [500, 0]]));
  assert.equal(out.closed, false);
  assert.ok(Math.abs(out.away - 500) <= 2);
  const square = [[0, 0], [300, 0], [300, 300], [0, 300]];
  assert.equal(loopHint(line([...square, [0, 90]])).closed, false);
  assert.equal(loopHint(line([...square, [0, 60]])).closed, true);
  // The live position counts, not only the last kept point.
  assert.equal(loopHint(line([...square, [0, 90]]), [], at(0, 40)).closed, true);
});

test('loopHint stays quiet when a loop would not be filled', () => {
  assert.equal(loopHint(line([[0, 0], [60, 0], [0, 0], [60, 0], [0, 0], [60, 0], [0, 0], [60, 0]])), null); // pacing on the spot
  const gappy = [...line([[0, 0], [300, 0]]), ...line([[300, 300], [0, 300], [0, 20]])];
  assert.equal(loopHint(gappy, [21]), null); // a third of it was not recorded
});
