import assert from 'node:assert/strict';
import test from 'node:test';
import { readGoal, weekDays } from './week.js';

test('weekDays runs from Monday to today', () => {
  const days = (y, m, d) => weekDays(new Date(y, m, d, 15, 30)).map(([from]) => from.getDate());
  assert.deepEqual(days(2026, 11, 28), [28]); // a Monday
  assert.deepEqual(days(2027, 0, 3), [28, 29, 30, 31, 1, 2, 3]); // a Sunday, across the new year
  for (const [from, to] of weekDays(new Date(2026, 9, 31, 12))) {
    const hours = (to - from) / 3600e3;
    assert.ok(hours >= 23 && hours <= 25); // the server accepts at most 26 hours
  }
});

test('readGoal accepts whole kilometres from 1 to 100 and otherwise uses 10', () => {
  const read = (value) => { globalThis.localStorage = { getItem: () => value }; return readGoal('u'); };
  assert.deepEqual(['1', '23', '30', '100'].map(read), [1, 23, 30, 100]); // 30 was one of the old choices
  assert.deepEqual([null, '', '0', '101', '7.5', 'x'].map(read), [10, 10, 10, 10, 10, 10]);
  delete globalThis.localStorage;
});
