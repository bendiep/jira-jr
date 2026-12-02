import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createJira, UnauthorizedError } from './mcp.js';
import { renderMarkdown } from './render.js';

const PUBLIC_DIR = path.join(import.meta.dirname, '..', 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' https: data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

// Custom field IDs differ per Jira site; the MCP returns them under fields.customFields.
const customField = (fields, id) => Object.values(fields.customFields ?? {}).find((c) => c.id === id)?.value;

const ISSUE_FIELDS = [
  'summary', 'description', 'status', 'issuetype', 'priority', 'labels', 'components', 'fixVersions',
  'assignee', 'reporter', 'created', 'updated', 'duedate', 'resolution', 'project', 'parent', 'subtasks',
  'issuelinks', 'watches',
];
const COMMENT_LIMIT = 100;

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function redirect(res, location) {
  res.writeHead(302, { ...SECURITY_HEADERS, Location: location });
  res.end();
}

function serveStatic(res, pathname) {
  const file = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 404, 'Not found', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(file)] ?? 'application/octet-stream');
  });
}

export function createServer({ jira, port, storyPointsField = 'customfield_10004', sprintField = 'customfield_10007' }) {
  const origin = `http://localhost:${port}`;
  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);

  let sitePromise = null;
  async function getSite() {
    sitePromise ??= jira.call('getAccessibleAtlassianResources').then(({ resources }) => {
      const site = resources.find((s) => s.products?.some((product) => product.id === 'jira')) ?? resources[0];
      if (!site) throw new Error('Your Atlassian account has no Jira sites.');
      const url = site.url.startsWith('http') ? site.url : `https://${site.url}`;
      return {
        id: site.cloudId,
        url,
        name: new URL(url).hostname.replace(/\.atlassian\.net$/, ''),
      };
    }).catch((e) => { sitePromise = null; throw e; });
    return sitePromise;
  }

  const api = {
    async '/api/me'() {
      const site = await getSite();
      const user = await jira.call('getJiraCurrentUser', { cloudId: site.id });
      return {
        site: { name: site.name, url: site.url },
        user: { name: user.displayName, email: user.emailAddress ?? '' },
      };
    },

    async '/api/search'(q) {
      const { id } = await getSite();
      const jql = q.get('jql')?.trim();
      if (!jql) throw new Error('Enter a JQL query.');
      const args = {
        cloudId: id,
        jql,
        maxResults: 50,
        fields: ['summary', 'status', 'issuetype', 'priority', 'assignee', 'updated', 'project'],
      };
      if (q.get('next')) args.nextPageToken = q.get('next');
      return jira.call('searchJiraIssuesUsingJql', args);
    },

    async '/api/issue'(q) {
      const { id } = await getSite();
      const key = q.get('key')?.trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key ?? '')) throw new Error('That is not a ticket key, e.g. ABC-123.');
      const [issue, comments, watched, children] = await Promise.all([
        jira.call('getJiraIssue', {
          cloudId: id,
          issueIdOrKey: key,
          // The default "compact" view drops most of these fields even when requested.
          view: 'full',
          fields: [...ISSUE_FIELDS, storyPointsField, sprintField],
          fieldsByKeys: true,
          responseContentFormat: 'markdown',
          updateHistory: true,
        }),
        jira.call('listJiraIssueComments', {
          cloudId: id,
          issueIdOrKey: key,
          orderBy: '-created',
          maxResults: COMMENT_LIMIT,
          responseContentFormat: 'markdown',
        }),
        jira.call('searchJiraIssuesUsingJql', {
          cloudId: id,
          jql: `issuekey = ${key} AND watcher = currentUser()`,
          maxResults: 1,
          fields: ['summary'],
        }),
        // Covers epic children and subtasks alike; a failure here shouldn't hide the ticket.
        jira.call('searchJiraIssuesUsingJql', {
          cloudId: id,
          jql: `parent = ${key} ORDER BY rank ASC`,
          maxResults: 100,
          fields: ['summary', 'status', 'issuetype'],
        }).catch(() => null),
      ]).catch((e) => {
        // Each tool words a missing key differently, and whichever call fails first is the one reported.
        if (e.status === 404 || /does not exist/i.test(e.message)) e.status = 404;
        throw e;
      });
      issue.children = children && { issues: children.issues ?? [], more: children.isLast === false };
      issue.fields.watches = { ...issue.fields.watches, isWatching: Boolean(watched.issues?.length) };
      const commentList = comments.comments ?? [];
      issue.fields.comment = {
        comments: commentList,
        total: comments.total ?? null,
        more: comments.total > commentList.length || commentList.length >= COMMENT_LIMIT,
      };
      issue.fields.storyPoints = customField(issue.fields, storyPointsField) ?? null;
      issue.fields.sprints = customField(issue.fields, sprintField) ?? [];
      delete issue.fields.customFields;
      issue.descriptionHtml = renderMarkdown(issue.fields.description);
      for (const c of issue.fields.comment.comments) c.bodyHtml = renderMarkdown(c.body);
      return issue;
    },
  };

  // Writes live apart from `api` so they can never be reached by GET.
  const writes = {
    async '/api/watch'(q) {
      const { id } = await getSite();
      const key = q.get('key')?.trim().toUpperCase();
      const action = q.get('action');
      if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key ?? '')) throw new Error('That is not a ticket key, e.g. ABC-123.');
      if (!['watch', 'unwatch'].includes(action)) throw new Error('Watch action must be watch or unwatch.');
      await jira.call('watchJiraIssue', { cloudId: id, issueIdOrKey: key, action });
      return { ok: true };
    },

    async '/auth/signout'() {
      jira.signOut();
      sitePromise = null;
      return { ok: true };
    },
  };

  return http.createServer(async (req, res) => {
    // Blocks DNS-rebinding pages from reaching the signed-in session.
    if (!allowedHosts.has(req.headers.host)) return send(res, 403, 'Forbidden', 'text/plain');
    const url = new URL(req.url, origin);
    try {
      if (req.method === 'POST') {
        const write = writes[url.pathname];
        if (!write) return send(res, 405, 'Method not allowed', 'text/plain');
        if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, 'Expected JSON', 'text/plain');
        return send(res, 200, await write(url.searchParams));
      }
      if (req.method !== 'GET') return send(res, 405, 'Method not allowed', 'text/plain');
      if (url.pathname === '/auth/start') return redirect(res, (await jira.getAuthUrl()) ?? '/');
      if (url.pathname === '/oauth/callback') {
        if (url.searchParams.get('error')) throw new Error(url.searchParams.get('error_description') ?? url.searchParams.get('error'));
        await jira.finishAuth(url.searchParams.get('code'), url.searchParams.get('state'), url.searchParams.get('iss') ?? undefined);
        sitePromise = null;
        return redirect(res, '/');
      }
      if (url.pathname === '/api/status') {
        return send(res, 200, { signedIn: await jira.isSignedIn() });
      }
      if (writes[url.pathname]) return send(res, 405, 'Method not allowed', 'text/plain');
      const handler = api[url.pathname];
      if (handler) return send(res, 200, await handler(url.searchParams));
      serveStatic(res, url.pathname);
    } catch (e) {
      if (e instanceof UnauthorizedError) return send(res, 401, { error: 'Sign in to Atlassian to continue.' });
      console.error(`${url.pathname}:`, e.message);
      if (url.pathname.startsWith('/api/')) return send(res, e.status === 404 ? 404 : 502, { error: e.message });
      send(res, 500, `Sign-in failed: ${e.message}`, 'text/plain');
    }
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const port = Number(process.env.PORT) || 4747;
  const origin = `http://localhost:${port}`;
  const jira = createJira(`${origin}/oauth/callback`);
  createServer({
    jira,
    port,
    storyPointsField: process.env.JIRA_STORY_POINTS_FIELD || undefined,
    sprintField: process.env.JIRA_SPRINT_FIELD || undefined,
  }).listen(port, '127.0.0.1', () => console.log(`Jira Jr running at ${origin}`));
}
