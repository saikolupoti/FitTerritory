import assert from 'node:assert/strict';
import test from 'node:test';
import { lastPlace, locationProblem, roughNote, watchMe } from './location.js';

function fakeGeo() {
  const geo = { watchPosition(ok, fail, options) { Object.assign(geo, { ok, fail, options }); return 7; }, clearWatch(id) { geo.cleared = id; } };
  geo.fix = (lat, accuracy, timestamp) => geo.ok({ coords: { latitude: lat, longitude: 78, accuracy }, timestamp });
  return geo;
}

test('watchMe asks for a fresh, precise position and can be stopped', () => {
  const geo = fakeGeo();
  watchMe(() => {}, () => {}, geo)();
  assert.equal(geo.options.enableHighAccuracy, true);
  assert.equal(geo.options.maximumAge, 0);
  assert.equal(geo.cleared, 7);
});

test('watchMe improves a rough position and ignores a short slip back', () => {
  const geo = fakeGeo(), seen = [];
  watchMe((fix) => seen.push(fix.lat), () => {}, geo);
  geo.fix(1, 5000, 1000);
  geo.fix(2, 12, 2000);
  geo.fix(3, 3000, 3000);     // slip back to a guess
  geo.fix(NaN, 10, 3500);
  geo.fix(4, 15, 4000);
  geo.fix(5, 3000, 90000);    // GPS really is gone
  assert.deepEqual(seen, [1, 2, 4, 5]);
});

test('watchMe reports a problem only while there is no position', () => {
  const geo = fakeGeo(), problems = [];
  watchMe(() => {}, (error) => problems.push(error.code), geo);
  geo.fail({ code: 3 });
  geo.fix(1, 10, 1000);
  geo.fail({ code: 3 });
  watchMe(() => {}, (error) => problems.push(error.code), null);
  assert.deepEqual(problems, [3, 0]);
});

test('messages say what is wrong', () => {
  assert.match(locationProblem({ code: 1 }), /turned off for this site/);
  assert.match(locationProblem({ code: 3 }), /could not be found/);
  assert.equal(roughNote({ accuracy: 40 }), '');
  assert.match(roughNote({ accuracy: 640 }), /600 m/);
  assert.match(roughNote({ accuracy: 5200 }), /5 km/);
});

test('watchMe shows the position the phone already has until GPS answers', () => {
  const geo = fakeGeo(), seen = [];
  let known;
  geo.getCurrentPosition = (ok, fail, options) => { known = ok; geo.quick = options; };
  const at = (latitude) => ({ coords: { latitude, longitude: 78, accuracy: 60 }, timestamp: 1000 });

  watchMe((fix) => seen.push(fix.lat), () => {}, geo);
  assert.equal(geo.quick.enableHighAccuracy, false);
  known(at(1));
  geo.fix(2, 10, 2000);
  assert.deepEqual(seen, [1, 2]);
  assert.equal(lastPlace().lat, 2);

  watchMe((fix) => seen.push(fix.lat), () => {}, geo);
  geo.fix(3, 10, 3000);
  known(at(4)); // too late: GPS is better
  watchMe((fix) => seen.push(fix.lat), () => {}, geo)();
  known(at(5)); // the page was left
  assert.deepEqual(seen, [1, 2, 3]);
});
