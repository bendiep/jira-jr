import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, jiraErrorMessage, jiraErrorStatus } from '../src/render.js';

test('raw HTML in ticket text is shown, not run', () => {
  const html = renderMarkdown('hi <img src=x onerror=alert(1)> <script>alert(1)</script>');
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&#60;script&#62;/);
});

test('only http and mailto links become links', () => {
  assert.doesNotMatch(renderMarkdown('[x](javascript:alert(1))'), /<a/);
  assert.doesNotMatch(renderMarkdown('![x](data:text/html,hi)'), /<a|<img/);
  assert.match(renderMarkdown('[docs](https://example.com/a"b)'), /href="https:\/\/example.com\/a(%22|&#34;)b"/);
});

test('Jira smart links and mentions are unwrapped', () => {
  const html = renderMarkdown('<custom data-type="smartlink" data-id="id-0">https://fanduel.atlassian.net/browse/RTPF-3081</custom> cc <custom data-type="mention" data-id="id-1">@Ben Chow</custom>');
  assert.match(html, /<a href="https:\/\/fanduel.atlassian.net\/browse\/RTPF-3081" data-key="RTPF-3081"[^>]*>RTPF-3081<\/a>/);
  assert.match(html, /cc @Ben Chow/);
  assert.doesNotMatch(html, /custom/);
});

test('HTML descriptions from the MCP are rendered through an allowlist', () => {
  const html = renderMarkdown('<p data-local-id="a">Part of the E2E Test Requirements:</p><ul data-local-id="b"><li data-local-id="c"><p data-local-id="d"><a data-local-id="e" href="https://fanduel.atlassian.net/browse/RTPF-3081" data-card-appearance="inline">https://fanduel.atlassian.net/browse/RTPF-3081</a> </p><pre data-local-id="f" data-wrap="true"><code>- Have markets been created for game\n- Markets viewable in the NHL UI</code></pre></li></ul>');
  assert.match(html, /^<p>Part of the E2E Test Requirements:<\/p><ul><li><p>/);
  assert.match(html, /<a href="https:\/\/fanduel.atlassian.net\/browse\/RTPF-3081" data-key="RTPF-3081"[^>]*>RTPF-3081<\/a>/);
  assert.match(html, /<pre><code>- Have markets been created for game\n- Markets viewable in the NHL UI<\/code><\/pre>/);
  assert.doesNotMatch(html, /data-local-id|data-card/);
});

test('HTML descriptions cannot run script', () => {
  const html = renderMarkdown('<p onclick="x()">a<img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">b</a><a href="https://x.com" onmouseover="y()">c</a></p>');
  assert.doesNotMatch(html, /onclick|onerror|onmouseover|<img|<script|javascript:/);
  assert.match(html, /<a>b<\/a>/);
  assert.match(html, /<a href="https:\/\/x.com" target="_blank" rel="noopener noreferrer">c<\/a>/);
});

test('Jira error text is reduced to the useful message', () => {
  const jql = '{"error":true,"message":"Failed to search issues: Bad Request. {\\"errorMessages\\":[\\"Error in JQL Query: Expecting a value.\\"],\\"errors\\":{}}","statusCode":400}';
  assert.equal(jiraErrorMessage(jql), 'Error in JQL Query: Expecting a value.');
  assert.equal(jiraErrorMessage('{"message":"Field \'x\' does not exist"}'), "Field 'x' does not exist");
  assert.equal(jiraErrorMessage('plain failure'), 'plain failure');
  assert.equal(jiraErrorStatus(jql), 400);
  assert.equal(jiraErrorStatus('plain failure'), undefined);
});
