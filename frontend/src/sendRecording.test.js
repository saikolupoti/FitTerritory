import test from 'node:test';
import assert from 'node:assert/strict';
import { carryOnPauses, carryOnState, notReached, pausedBetween } from './sendRecording.js';
import { keptText } from './activityPresentation.js';

const now = Date.parse('2027-01-02T10:00:00Z');
const draft = (more = {}) => ({ version: 2, source: 'live', updatedAt: now - 6 * 60000, pauses: [], livePoints: [{ lat: 17.44, lng: 78.38 }], ...more });

test('a walk goes on only soon after and close to where it stopped', () => {
  const near = { lat: 17.4404, lng: 78.38 }, far = { lat: 17.48, lng: 78.38 };
  assert.deepEqual([carryOnState(draft(), near, now).can, carryOnState(draft(), near, now).minutes], [true, 6]);
  assert.equal(carryOnState(draft(), far, now).why, 'far');
  assert.equal(carryOnState(draft(), null, now).why, 'unknown');
  assert.equal(carryOnState(draft({ updatedAt: now - 31 * 60000 }), near, now).why, 'late');
  assert.equal(carryOnState(draft({ livePoints: [] }), near, now).why, 'short');
  assert.equal(carryOnState(draft({ source: 'draw' }), near, now).can, false);
});

test('the time away is a pause', () => {
  assert.deepEqual(carryOnPauses(draft(), now), [[now - 6 * 60000, now]]);
  assert.deepEqual(carryOnPauses(draft({ pauses: [[1, 2], [5000, null]] }), now), [[1, 2], [5000, now]]);
  assert.equal(pausedBetween(carryOnPauses(draft(), now), now - 10 * 60000, now), 360);
});

test('only an unreachable server makes a walk wait', () => {
  assert.equal(notReached(new TypeError('Failed to fetch')), true);
  assert.equal(notReached(Object.assign(new Error('x'), { fromServer: true, status: 503 })), true);
  assert.equal(notReached(Object.assign(new Error('x'), { fromServer: true, status: 400 })), false);
  assert.equal(notReached(new Error('storage')), false);
});

test('players who keep land in a giant loop are named', () => {
  assert.equal(keptText(null), '');
  assert.equal(keptText({ keptOwners: 0 }), '');
  assert.match(keptText({ keptOwners: 1, keptOwnerUsername: 'Ravi' }), /^Ravi keeps the base/);
  assert.match(keptText({ keptOwners: 3, keptOwnerUsername: 'Ravi' }), /^Ravi and 2 others keep/);
});
