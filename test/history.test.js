import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_LIMIT, addToHistory, normalizeHistory, queryKind, removeFromHistory } from '../public/history.js';

test('new searches go to the top and repeats move up instead of duplicating', () => {
  let history = addToHistory([], 'project = ABC', 1);
  history = addToHistory(history, 'login bug', 2);
  history = addToHistory(history, '  project = ABC ', 3);
  assert.deepEqual(history, [
    { query: 'project = ABC', lastRun: 3 },
    { query: 'login bug', lastRun: 2 },
  ]);
});

test('blank searches are not stored and history is capped', () => {
  assert.deepEqual(addToHistory([], '   ', 1), []);
  let history = [];
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) history = addToHistory(history, `q${i}`, i);
  assert.equal(history.length, HISTORY_LIMIT);
  assert.equal(history[0].query, `q${HISTORY_LIMIT + 4}`);
});

test('removing drops only that query', () => {
  const history = [{ query: 'a', lastRun: 2 }, { query: 'b', lastRun: 1 }];
  assert.deepEqual(removeFromHistory(history, 'a'), [{ query: 'b', lastRun: 1 }]);
});

test('stored history that is broken or tampered with is ignored', () => {
  assert.deepEqual(normalizeHistory(null), []);
  assert.deepEqual(normalizeHistory({ query: 'a' }), []);
  assert.deepEqual(normalizeHistory([{ query: 'a', lastRun: 1 }, { query: 2, lastRun: 1 }, { query: 'b' }, null]), [
    { query: 'a', lastRun: 1 },
  ]);
});

test('queries are labelled by how they run', () => {
  assert.equal(queryKind('abc-12'), 'Ticket');
  assert.equal(queryKind('assignee = currentUser()'), 'JQL');
  assert.equal(queryKind('login bug'), 'Words');
});
