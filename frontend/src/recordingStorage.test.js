import test from 'node:test';
import assert from 'node:assert/strict';
import { toRecords, validateRecording, withReadings } from './recordingStorage.js';

const userId = '11111111-1111-4111-8111-111111111111';
const clientActivityId = '22222222-2222-4222-8222-222222222222';
const time = '2026-01-01T06:00:00.000Z';
const point = { lat: 17.385, lng: 78.4867, accuracy: 8, speed: 1.4, ts: time };
const draft = () => ({
  version: 1, userId, clientActivityId, activityType: 0, source: 'live',
  startedAt: Date.parse(time), updatedAt: Date.parse(time), elapsedSeconds: 0,
  livePoints: [point], drawPoints: [], pending: null,
});

test('validates a recoverable account-scoped recording', () => {
  const value = draft();
  assert.equal(validateRecording(value, userId), value);
});

test('does not accept another account or an unsupported schema', () => {
  assert.throws(() => validateRecording(draft(), 'another-account'));
  assert.throws(() => validateRecording({ ...draft(), version: 3 }, userId));
  assert.throws(() => validateRecording({ userId }, userId));
});

test('readings are stored in increments and rebuilt in order', () => {
  const raw = (t) => ({ t, lat: 17.385, lng: 78.4867, accuracy: 8, speed: null });
  const value = { ...draft(), version: 2, livePoints: [], pauses: [[1, 2], [3, null]],
    readings: [{ raw: raw(1), point }, { raw: raw(2), point: null }] };
  const [main, first] = toRecords(value, 0);
  assert.equal(main.readings, undefined);
  value.readings.push({ raw: raw(3), point });
  const [, second] = toRecords(value, 2);
  assert.equal(second.readings.length, 1);
  assert.equal(toRecords(value, 3).length, 1);
  assert(first.userId < second.userId && first.userId.startsWith(`${userId}#${clientActivityId}#`));

  const rebuilt = validateRecording(withReadings(main, [first, second]), userId);
  assert.deepEqual(rebuilt.readings, value.readings);
  assert.equal(rebuilt.livePoints.length, 2);
  assert.throws(() => validateRecording({ ...rebuilt, readings: [{ raw: { t: 1 } }] }, userId));
  assert.throws(() => validateRecording({ ...rebuilt, pauses: [[5, 1]] }, userId));
});

test('rejects invalid coordinates, timestamps, IDs and elapsed values', () => {
  for (const change of [
    { clientActivityId: 'invalid' }, { elapsedSeconds: -1 }, { startedAt: 0 },
    { activityType: 2 }, { source: 'unknown' },
    { livePoints: [{ ...point, lat: 91 }] },
    { livePoints: [{ ...point, accuracy: NaN }] },
    { livePoints: [{ ...point, ts: 'not-a-date' }] },
    { drawPoints: [[181, 17]] },
  ]) assert.throws(() => validateRecording({ ...draft(), ...change }, userId));
});

test('retains frozen upload checkpoints across recovery', () => {
  const value = { ...draft(), pending: {
    source: 'live', activityType: 0, id: clientActivityId, uploaded: true,
    points: [{ ...point, recordedAt: time, isMock: false }],
  } };
  assert.equal(validateRecording(value, userId).pending.id, clientActivityId);
  assert.throws(() => validateRecording({ ...value, pending: { ...value.pending, id: null } }, userId));
  assert.throws(() => validateRecording({ ...value, pending: { ...value.pending, source: 'draw' } }, userId));
  assert.throws(() => validateRecording({ ...value, pending: {
    ...value.pending, points: [{ ...point, recordedAt: time, isMock: true }],
  } }, userId));
});
