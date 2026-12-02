import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createJira } from '../src/mcp.js';

const authDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jira-jr-test-'));
test.after(() => fs.rmSync(authDir, { recursive: true, force: true }));

const jiraOn = (port) => createJira(`http://localhost:${port}/oauth/callback`, { authDir });

test('tools outside the allowlist are refused before connecting', async () => {
  const jira = jiraOn(4747);
  for (const name of ['deleteJiraIssue', 'editJiraIssue', 'createJiraIssue', 'addCommentToJiraIssue', 'transitionJiraIssue', '']) {
    await assert.rejects(jira.call(name, {}), /does not call/, name);
  }
});

test('the OAuth callback is refused unless its state matches the one issued', async () => {
  const jira = jiraOn(4747);
  await assert.rejects(jira.finishAuth('code', 'anything'), /state did not match/);
  await assert.rejects(jira.finishAuth('code', null), /state did not match/);

  const issued = jira.provider.state();
  await assert.rejects(jira.finishAuth('code', `${issued}x`), /state did not match/);
  await assert.rejects(jira.finishAuth('code', undefined), /state did not match/);
});

test('one sign-in is kept, readable only by the user, and a new port replaces it', () => {
  const authFile = path.join(authDir, 'auth.json');
  const a = jiraOn(4747);
  a.provider.saveClientInformation({ client_id: 'a' });
  a.provider.saveTokens({ access_token: 'a' });
  assert.equal(fs.statSync(authFile).mode & 0o777, 0o600);
  assert.equal(jiraOn(4747).provider.tokens().access_token, 'a');

  const b = jiraOn(5000);
  assert.equal(b.provider.clientInformation(), undefined);
  assert.equal(b.provider.tokens(), undefined);
  b.provider.saveClientInformation({ client_id: 'b' });
  b.provider.saveTokens({ access_token: 'b' });

  assert.deepEqual(fs.readdirSync(authDir), ['auth.json']);
  assert.equal(jiraOn(5000).provider.tokens().access_token, 'b');
  assert.equal(jiraOn(4747).provider.tokens(), undefined);
});
