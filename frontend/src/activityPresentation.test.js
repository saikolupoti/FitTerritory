import assert from 'node:assert/strict';
import test from 'node:test';
import { timeAgo } from './activityPresentation.js';

test('timeAgo reads naturally and falls back to a date', () => {
  const now = Date.UTC(2026, 5, 15, 12);
  const ago = (minutes) => timeAgo(now - minutes * 60000, now);
  assert.equal(ago(0), 'Just now');
  assert.equal(ago(-5), 'Just now'); // the phone clock may be behind the server
  assert.equal(ago(1), '1 minute ago');
  assert.equal(ago(59), '59 minutes ago');
  assert.equal(ago(60), '1 hour ago');
  assert.equal(ago(1439), '23 hours ago');
  assert.equal(ago(1440), '1 day ago');
  assert.equal(ago(6 * 1440), '6 days ago');
  assert.match(ago(8 * 1440), /2026/);
  assert.equal(timeAgo('nonsense', now), 'Date unavailable');
});
