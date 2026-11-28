import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldJql, filterByStatus, jqlString, parseQuery, statusCounts, statusLabel } from '../public/query.js';

test('a ticket key opens the ticket, with a text search to fall back to', () => {
  assert.deepEqual(parseQuery(' rtpf-3224 '), { key: 'RTPF-3224', jql: 'text ~ "rtpf-3224" ORDER BY updated DESC' });
  assert.equal(parseQuery('A11Y-7').key, 'A11Y-7');
  assert.deepEqual(parseQuery('utf-8'), { key: 'UTF-8', jql: 'text ~ "utf-8" ORDER BY updated DESC' });
});

test('JQL runs as written', () => {
  for (const q of ['project = RTPF', 'summary ~ markets', 'status in (Done)', 'assignee is EMPTY', 'created > -7d', 'order by created']) {
    assert.deepEqual(parseQuery(q), { jql: q });
  }
});

test('plain words become a quoted text search', () => {
  assert.deepEqual(parseQuery('login bug in prod'), { jql: 'text ~ "login bug in prod" ORDER BY updated DESC' });
  assert.deepEqual(parseQuery('say "hi" \\o/'), { jql: 'text ~ "say \\"hi\\" \\\\o/" ORDER BY updated DESC' });
});

test('blank input is ignored', () => {
  assert.equal(parseQuery('   '), null);
});

test('status filters go before sorting', () => {
  assert.equal(
    filterByStatus('assignee = currentUser() ORDER BY updated DESC', 'In Progress'),
    '(assignee = currentUser()) AND status = "In Progress" ORDER BY updated DESC',
  );
  assert.equal(
    filterByStatus('project = JR', 'Ready "Now"'),
    '(project = JR) AND status = "Ready \\"Now\\""',
  );
});

test('ticket fields link to a search in the same project', () => {
  assert.equal(fieldJql(`labels = ${jqlString('say "hi"')}`, 'RTPF'), 'project = RTPF AND labels = "say \\"hi\\"" ORDER BY updated DESC');
  assert.equal(fieldJql('sprint = 98985'), 'sprint = 98985 ORDER BY updated DESC');
  assert.deepEqual(parseQuery(fieldJql('assignee is EMPTY', 'RTPF')), { jql: 'project = RTPF AND assignee is EMPTY ORDER BY updated DESC' });
});

test('status counts come from the current tickets, in lifecycle order', () => {
  const status = (name, category) => ({ fields: { status: { name, statusCategory: { name: category } } } });
  const issues = [
    status('Done', 'Done'),
    status('In Progress', 'In Progress'),
    status('Backlog', 'To Do'),
    status('Build', 'In Progress'),
    status('In Progress', 'In Progress'),
    { fields: {} },
  ];
  assert.deepEqual(
    statusCounts(issues).map(({ status, count }) => [status.name, count]),
    [['Backlog', 1], ['Build', 1], ['In Progress', 2], ['Done', 1]],
  );
});

test('status labels capitalise only the first letter of each word', () => {
  assert.equal(statusLabel('BACKLOG'), 'Backlog');
  assert.equal(statusLabel('in PROGRESS'), 'In Progress');
  assert.equal(statusLabel('No Longer Required'), 'No Longer Required');
});

test('status labels keep known acronyms uppercase', () => {
  assert.equal(statusLabel('READY FOR QA'), 'Ready For QA');
  assert.equal(statusLabel('PR Review'), 'PR Review');
  assert.equal(statusLabel('WIP'), 'WIP');
  assert.equal(statusLabel('UAT'), 'UAT');
  assert.equal(statusLabel('E2E Testing'), 'E2E Testing');
  assert.equal(statusLabel('Blocked - SGX'), 'Blocked - SGX');
});
