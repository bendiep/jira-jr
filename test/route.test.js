import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHash, listFor, parseHash } from '../public/route.js';
import { VIEWS } from '../public/query.js';

test('the hash is read with or without its #', () => {
  const state = { view: 'mine', q: null, issue: 'ABC-1', status: 'In Progress' };
  assert.deepEqual(parseHash('#view=mine&issue=ABC-1&status=In+Progress'), state);
  assert.deepEqual(parseHash('view=mine&issue=ABC-1&status=In%20Progress'), state);
  assert.deepEqual(parseHash(''), { view: null, q: null, issue: null, status: null });
});

test('a search replaces the view, and an unknown view falls back to Assigned', () => {
  assert.equal(buildHash({}, {}), '#view=mine');
  assert.equal(buildHash({ view: 'nope' }, {}), '#view=mine');
  assert.equal(buildHash({ view: 'watching' }, { q: 'login bug' }), '#q=login+bug');
  assert.equal(buildHash({ q: 'login bug' }, { q: null, view: 'recent' }), '#view=recent');
});

test('opening a ticket keeps the list, and null clears a part', () => {
  const current = parseHash('#q=project+%3D+ABC&status=Done');
  assert.equal(buildHash(current, { issue: 'ABC-1' }), '#q=project+%3D+ABC&issue=ABC-1&status=Done');
  assert.equal(buildHash({ ...current, issue: 'ABC-1' }, { issue: null, status: null }), '#q=project+%3D+ABC');
});

test('any search text survives a round trip through the hash', () => {
  const q = 'summary ~ "a&b=c" OR text ~ "#1 50%"';
  assert.equal(parseHash(buildHash({}, { q })).q, q);
});

test('a view lists its JQL, filtered by status before sorting', () => {
  assert.deepEqual(listFor(parseHash('#view=watching')), {
    activeView: 'watching',
    activeStatus: null,
    statusSource: 'view:watching',
    listKey: 'view:watching|status:',
    jql: VIEWS.watching.jql,
  });
  assert.equal(
    listFor(parseHash('#view=reported&status=Done')).jql,
    '(reporter = currentUser()) AND status = "Done" ORDER BY created DESC',
  );
});

test('a search lists by how it parses', () => {
  assert.equal(listFor({ q: 'project = ABC' }).jql, 'project = ABC');
  assert.equal(listFor({ q: 'login bug' }).jql, 'text ~ "login bug" ORDER BY updated DESC');
  assert.equal(listFor({ q: 'utf-8' }).jql, 'text ~ "utf-8" ORDER BY updated DESC');
  assert.equal(listFor({ q: 'login bug' }).activeView, null);
});

test('the list reloads for a new search or status, not for a new ticket', () => {
  const base = listFor(parseHash('#view=mine'));
  assert.equal(listFor(parseHash('#view=mine&issue=ABC-1')).listKey, base.listKey);
  assert.notEqual(listFor(parseHash('#view=mine&status=Done')).listKey, base.listKey);
  assert.equal(listFor(parseHash('#view=mine&status=Done')).statusSource, base.statusSource);
  assert.notEqual(listFor(parseHash('#q=x')).listKey, listFor(parseHash('#q=y')).listKey);
});
