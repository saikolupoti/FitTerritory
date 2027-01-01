import assert from 'node:assert/strict';
import test from 'node:test';
import { readGoal } from './week.js';

test('readGoal accepts whole kilometres from 1 to 100 and otherwise uses 10', () => {
  const read = (value) => { globalThis.localStorage = { getItem: () => value }; return readGoal('u'); };
  assert.deepEqual(['1', '23', '30', '100'].map(read), [1, 23, 30, 100]); // 30 was one of the old choices
  assert.deepEqual([null, '', '0', '101', '7.5', 'x'].map(read), [10, 10, 10, 10, 10, 10]);
  delete globalThis.localStorage;
});
