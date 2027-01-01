import test from 'node:test';
import assert from 'node:assert/strict';
import { isUnnamed, nameIdeas, nameLength } from './names.js';
import { validCode } from './invite.js';

test('only automatic names count as unnamed', () => {
  for (const name of ['Base #1', 'Base #23', 'Base #2 (part 3)']) assert.ok(isUnnamed(name), name);
  for (const name of ['Lake Kingdom', 'Base #1 of Ravi', 'My Base #1', '', undefined]) assert.ok(!isUnnamed(name), name);
});
test('ideas fit the limit', () => {
  const at = new Date(2027, 0, 2, 8);
  assert.deepEqual(nameIdeas({ username: 'Asha', city: 'Hyderabad', at }), ['Hyderabad Fort', 'Morning Loop', 'Asha Nagar']);
  assert.deepEqual(nameIdeas({ username: 'x'.repeat(40), city: null, at }), ['Morning Loop']);
});
test('length counts letters as people see them, not code units', () => assert.equal(nameLength(' 🏰🏰 '), 2));
test('invite codes', () => {
  assert.ok(validCode('ab3kk29xyz'));
  for (const bad of ['', null, 'a/b', '../x', 'a'.repeat(30)]) assert.ok(!validCode(bad));
});
