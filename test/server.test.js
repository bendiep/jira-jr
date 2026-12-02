import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../src/server.js';

const PORT = 4747;
const calls = [];
let tools = {};
const jira = {
  async call(name, args) {
    calls.push({ name, args });
    if (name === 'getAccessibleAtlassianResources') {
      return { resources: [{ cloudId: 'c1', url: 'https://x.atlassian.net', products: [{ id: 'jira' }] }] };
    }
    return tools[name] ? tools[name](args) : {};
  },
  async isSignedIn() { return true; },
  async getAuthUrl() { return 'https://auth.example/authorize'; },
  async finishAuth() {},
  signOut() { calls.push({ name: 'signOut' }); },
};

async function listen(options = {}) {
  const s = createServer({ jira, port: PORT, ...options });
  await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve));
  test.after(() => s.close());
  return s;
}

const server = await listen();
const otherFieldsServer = await listen({ storyPointsField: 'customfield_20001', sprintField: 'customfield_20002' });

function request(path, { method = 'GET', host = `localhost:${PORT}`, headers = {}, to = server } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: to.address().port, path, method, headers: { host, ...headers } }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('requests for any other host are refused', async () => {
  for (const host of ['evil.example', `evil.example:${PORT}`, 'localhost:9999', `localhost.evil.example:${PORT}`]) {
    assert.equal((await request('/api/status', { host })).status, 403, host);
  }
  assert.equal((await request('/api/status', { host: `127.0.0.1:${PORT}` })).status, 200);
  assert.equal((await request('/api/status')).status, 200);
});

test('POST is only accepted for watch, and only as JSON', async () => {
  calls.length = 0;
  const watch = '/api/watch?key=ABC-1&action=watch';
  assert.equal((await request(watch, { method: 'POST' })).status, 415);
  assert.equal((await request(watch, { method: 'POST', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await request(watch, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415);
  assert.equal((await request('/api/me', { method: 'POST', headers: { 'content-type': 'application/json' } })).status, 405);
  assert.equal(calls.some((c) => c.name === 'watchJiraIssue'), false);

  const ok = await request(watch, { method: 'POST', headers: { 'content-type': 'application/json' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.find((c) => c.name === 'watchJiraIssue').args, { cloudId: 'c1', issueIdOrKey: 'ABC-1', action: 'watch' });
});

test('watching cannot be triggered by GET', async () => {
  calls.length = 0;
  assert.equal((await request('/api/watch?key=ABC-1&action=watch')).status, 405);
  assert.equal(calls.some((c) => c.name === 'watchJiraIssue'), false);
});

test('signing out needs a JSON POST, so another web page cannot trigger it', async () => {
  calls.length = 0;
  assert.equal((await request('/auth/signout')).status, 405);
  assert.equal((await request('/auth/signout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415);
  assert.equal(calls.some((c) => c.name === 'signOut'), false);

  assert.equal((await request('/auth/signout', { method: 'POST', headers: { 'content-type': 'application/json' } })).status, 200);
  assert.equal(calls.some((c) => c.name === 'signOut'), true);
});

const issueTools = ({ comments = [], total, customFields = {} } = {}) => ({
  getJiraIssue: () => ({ key: 'ABC-1', fields: { summary: 'x', customFields } }),
  listJiraIssueComments: () => ({ comments, total }),
  searchJiraIssuesUsingJql: () => ({ issues: [] }),
});

test('a ticket that does not exist is a 404, whichever call reports it first', async () => {
  const missing = (message, statusCode) => () => { throw Object.assign(new Error(message), { status: statusCode }); };
  tools = { ...issueTools(), getJiraIssue: missing('Not found', 404) };
  assert.equal((await request('/api/issue?key=UTF-8')).status, 404);
  tools = { ...issueTools(), searchJiraIssuesUsingJql: missing("An issue with key 'UTF-8' does not exist for field 'issuekey'.", 400) };
  assert.equal((await request('/api/issue?key=UTF-8')).status, 404);
  tools = { ...issueTools(), getJiraIssue: missing('Rate limited', 429) };
  assert.equal((await request('/api/issue?key=ABC-1')).status, 502);
});

test('comments say when there are more than were fetched', async () => {
  const comment = { body: 'hi' };
  tools = issueTools({ comments: [comment], total: 1 });
  assert.equal(JSON.parse((await request('/api/issue?key=ABC-1')).body).fields.comment.more, false);
  tools = issueTools({ comments: [comment], total: 240 });
  assert.equal(JSON.parse((await request('/api/issue?key=ABC-1')).body).fields.comment.more, true);
  tools = issueTools({ comments: Array(100).fill(comment) });
  assert.equal(JSON.parse((await request('/api/issue?key=ABC-1')).body).fields.comment.more, true);
});

test('story points and sprint come from the configured custom fields', async () => {
  const customFields = {
    a: { id: 'customfield_10004', value: 3 },
    b: { id: 'customfield_20001', value: 8 },
    c: { id: 'customfield_20002', value: [{ name: 'Sprint 9' }] },
  };
  tools = issueTools({ customFields });
  calls.length = 0;
  assert.equal(JSON.parse((await request('/api/issue?key=ABC-1')).body).fields.storyPoints, 3);

  calls.length = 0;
  const { fields } = JSON.parse((await request('/api/issue?key=ABC-1', { to: otherFieldsServer })).body);
  assert.equal(fields.storyPoints, 8);
  assert.deepEqual(fields.sprints, [{ name: 'Sprint 9' }]);
  assert.equal(fields.customFields, undefined);
  const requested = calls.find((c) => c.name === 'getJiraIssue').args.fields;
  assert.ok(requested.includes('customfield_20001') && requested.includes('customfield_20002'));
  assert.ok(!requested.includes('customfield_10004'));
});

test('files outside public/ are not served', async () => {
  for (const path of ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/..%5cserver.js', '/%2e%2e%2fmcp.js', '//etc/passwd', '/../../../../etc/passwd']) {
    const res = await request(path);
    assert.equal(res.status, 404, path);
    assert.doesNotMatch(res.body, /import|root:/, path);
  }
  assert.equal((await request('/app.js')).status, 200);
});

test('every response blocks framing and sets a CSP', async () => {
  for (const path of ['/', '/api/status', '/nope', '/auth/start']) {
    const { headers } = await request(path);
    assert.equal(headers['x-frame-options'], 'DENY', path);
    assert.match(headers['content-security-policy'], /frame-ancestors 'none'/, path);
    assert.match(headers['content-security-policy'], /script-src 'self'(;|$)/, path);
    assert.equal(headers['x-content-type-options'], 'nosniff', path);
  }
});

test('index.html has no inline scripts, so the CSP does not break it', async () => {
  const { body } = await request('/');
  assert.doesNotMatch(body, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(body, /\son[a-z]+=/i);
});
