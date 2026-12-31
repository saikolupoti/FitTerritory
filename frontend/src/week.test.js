import assert from 'node:assert/strict';
import test from 'node:test';
import { weekDays } from './week.js';

test('weekDays runs from Monday to today', () => {
  const days = (y, m, d) => weekDays(new Date(y, m, d, 15, 30)).map(([from]) => from.getDate());
  assert.deepEqual(days(2026, 11, 28), [28]); // a Monday
  assert.deepEqual(days(2027, 0, 3), [28, 29, 30, 31, 1, 2, 3]); // a Sunday, across the new year
  for (const [from, to] of weekDays(new Date(2026, 9, 31, 12))) {
    const hours = (to - from) / 3600e3;
    assert.ok(hours >= 23 && hours <= 25); // the server accepts at most 26 hours
  }
});
