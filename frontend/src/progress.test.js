import test from 'node:test';
import assert from 'node:assert/strict';
import { BADGES, badgeProgress, daysLeft, newlyEarned, nextBadge, ordinal, streakText, weekCompare } from './progress.js';

test('streak words match each state', () => {
  assert.match(streakText({ count: 4, state: 'due', nextRestDay: null }).title, /keep your 4\u2011day streak/);
  assert.match(streakText({ count: 4, state: 'due', nextRestDay: null }).detail, /ready/);
  assert.match(streakText({ count: 4, state: 'safe', nextRestDay: '2026-12-16' }).detail, /16/);
  assert.match(streakText({ count: 4, state: 'resting', nextRestDay: '2026-12-16' }).detail, /covered yesterday/);
  assert.match(streakText({ count: 0, state: 'none', nextRestDay: null }).title, /Start/);
  const short = streakText({ count: 4, state: 'due', nextRestDay: null, dailyMeters: 250 }, 100.4);
  assert.match(short.title, /^150 m more keeps/);
  assert.ok(Math.abs(short.part - 0.4) < 0.01);
  assert.match(streakText({ count: 0, state: 'none', nextRestDay: null }, 100).title, /starts a streak/);
  assert.match(streakText({ count: 4, state: 'safe', nextRestDay: null }, 100).title, /Done/);
});

test('weeks are compared fairly', () => {
  assert.equal(weekCompare(5000, 0), null);
  assert.equal(weekCompare(5000, 3000), '2.0 km ahead of this time last week');
  assert.equal(weekCompare(1000, 3000), '2.0 km behind this time last week');
  assert.equal(weekCompare(3040, 3000), 'Level with this time last week');
});

test('places and days left', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 30].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '30th']);
  assert.equal(daysLeft(new Date(2026, 11, 7)), '7 days left');
  assert.equal(daysLeft(new Date(2026, 11, 12)), '2 days left');
  assert.equal(daysLeft(new Date(2026, 11, 13)), 'Ends tonight');
});

test('only new badges are announced', () => {
  const badge = (key, value, target) => ({ key, value, target });
  const progress = { totalActivities: 5, bests: { longestMeters: 1200 }, badges: [badge('first-walk', 5, 1), badge('first-base', 1, 1), badge('long-5', 1.2, 5), badge('from-the-future', 1, 1)] };
  assert.deepEqual(newlyEarned(progress, { distanceMeters: 1200 }, ['first-walk']), { now: ['first-walk', 'first-base'], badges: ['first-base'], longest: true });
  assert.deepEqual(newlyEarned(progress, { distanceMeters: 900 }, null).badges, []); // a new phone, not new badges
  assert.equal(newlyEarned(progress, { distanceMeters: 900 }, null).longest, false);
  assert.deepEqual(newlyEarned({ ...progress, totalActivities: 1 }, { distanceMeters: 1200 }, null).badges, ['first-walk', 'first-base']);
  assert.ok(Object.values(BADGES).every((b) => b.title && b.hint && b.icon));
});

test('the next badge is the closest one that is not earned yet', () => {
  const badges = [{ key: 'first-walk', value: 3, target: 1 }, { key: 'total-25', value: 18.27, target: 25 },
    { key: 'streak-7', value: 2, target: 7 }, { key: 'unknown', value: 9, target: 10 }];
  assert.equal(nextBadge(badges).key, 'total-25');
  assert.equal(badgeProgress(badges[1]), '18.2 of 25 km');
  assert.equal(badgeProgress(badges[2]), '2 of 7');
  assert.equal(nextBadge(badges.slice(0, 1)), undefined);
});
