import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describe, isFault } from './errors.js';

test('lost signal and server answers are not reported', () => {
  assert.equal(isFault(new TypeError('Failed to fetch')), false);
  assert.equal(isFault(new TypeError('Load failed')), false);
  assert.equal(isFault(Object.assign(new Error('Too many requests.'), { fromServer: true })), false);
  assert.equal(isFault('text'), false);
  assert.equal(isFault(new TypeError("Cannot read properties of undefined (reading 'x')")), true);
});

test('a report names the error and the file, not the address', () => {
  const error = new TypeError('x is not a function');
  error.stack = 'TypeError: x is not a function\n    at f (https://example.com/assets/index-abc.js:1:20)';
  assert.deepEqual(describe(error, '/map'), { page: '/map', message: 'TypeError: x is not a function', line: 'at f (/assets/index-abc.js:1:20)' });
});
