import test from 'node:test';
import assert from 'node:assert/strict';
import { listAge } from '../public/age.js';

const MIN = 60_000;
const at = (ms) => listAge(0, ms);

test('under a minute, or a clock that runs behind, is just now', () => {
  assert.equal(at(0), 'just now');
  assert.equal(at(MIN - 1), 'just now');
  assert.equal(at(-5 * MIN), 'just now');
});

test('minutes, hours and days each start at their boundary', () => {
  assert.equal(at(MIN), '1 min ago');
  assert.equal(at(60 * MIN - 1), '59 min ago');
  assert.equal(at(60 * MIN), '1 h ago');
  assert.equal(at(1440 * MIN - 1), '23 h ago');
  assert.equal(at(1440 * MIN), '1 d ago');
  assert.equal(at(10 * 1440 * MIN), '10 d ago');
});

test('the current time is the default', () => {
  assert.equal(listAge(Date.now() - 2 * MIN), '2 min ago');
});
