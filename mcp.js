import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { jiraErrorMessage, jiraErrorStatus } from './render.js';

export { UnauthorizedError };

const MCP_URL = new URL('https://mcp.atlassian.com/v2/mcp?tools=all');
const AUTH_DIR = path.join(os.homedir(), '.jira-jr');

// Anything not listed here is refused before it reaches Atlassian.
const ALLOWED_TOOLS = new Set([
  'getAccessibleAtlassianResources',
  'getJiraCurrentUser',
  'searchJiraIssuesUsingJql',
  'getJiraIssue',
  'listJiraIssueComments',
  'watchJiraIssue',
]);

export function createJira(redirectUrl, { authDir = AUTH_DIR } = {}) {
  const authFile = path.join(authDir, 'auth.json');
  let store = {};
  try { store = JSON.parse(fs.readFileSync(authFile, 'utf8')); } catch {}
  // A registration only works for the redirect URL it was made with; a new one replaces it.
  if (store.redirectUrl !== redirectUrl) store = {};

  function persist(patch) {
    store = { ...store, ...patch };
    fs.mkdirSync(authDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(authFile, JSON.stringify(store, null, 2), { mode: 0o600 });
  }

  let authUrl = null;
  let expectedState = null;
  let client = null;
  let connecting = null;
  let lastTransport = null;

  const provider = {
    get redirectUrl() { return redirectUrl; },
    get clientMetadata() {
      return {
        client_name: 'Jira Jr',
        redirect_uris: [redirectUrl],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      };
    },
    state: () => (expectedState = crypto.randomUUID()),
    clientInformation: () => store.client,
    saveClientInformation: (client) => persist({ redirectUrl, client }),
    tokens: () => store.tokens,
    saveTokens: (tokens) => persist({ tokens }),
    redirectToAuthorization: (url) => { authUrl = url.href; },
    saveCodeVerifier: (verifier) => persist({ verifier }),
    codeVerifier: () => store.verifier,
    invalidateCredentials: (scope) => {
      if (scope === 'all') persist({ client: undefined, tokens: undefined, verifier: undefined });
      else if (scope === 'client') persist({ client: undefined });
      else if (scope === 'tokens') persist({ tokens: undefined });
      else if (scope === 'verifier') persist({ verifier: undefined });
    },
  };

  async function connect() {
    const transport = new StreamableHTTPClientTransport(MCP_URL, { authProvider: provider });
    lastTransport = transport;
    const c = new Client({ name: 'jira-jr', version: '0.1.0' });
    await c.connect(transport);
    return c;
  }

  async function getClient() {
    if (client) return client;
    connecting ??= connect().finally(() => { connecting = null; });
    client = await connecting;
    return client;
  }

  return {
    provider,

    async isSignedIn() {
      try { await getClient(); return true; }
      catch (e) { if (e instanceof UnauthorizedError) return false; throw e; }
    },

    async getAuthUrl() {
      authUrl = null;
      client = null;
      try { await getClient(); } catch (e) { if (!(e instanceof UnauthorizedError)) throw e; }
      return authUrl;
    },

    async finishAuth(code, state) {
      if (!expectedState || state !== expectedState) throw new Error('Sign-in state did not match. Start sign-in again.');
      expectedState = null;
      await lastTransport.finishAuth(code);
      client = null;
      await getClient();
    },

    signOut() {
      client = null;
      persist({ tokens: undefined, verifier: undefined });
    },

    async call(name, args = {}) {
      if (!ALLOWED_TOOLS.has(name)) throw new Error(`Jira Jr does not call "${name}"`);
      let result;
      try {
        result = await (await getClient()).callTool({ name, arguments: args });
      } catch (e) {
        if (e instanceof UnauthorizedError) client = null;
        throw e;
      }
      const text = result.content?.filter((c) => c.type === 'text').map((c) => c.text).join('\n') ?? '';
      if (result.isError) {
        throw Object.assign(new Error(jiraErrorMessage(text) || `${name} failed`), { status: jiraErrorStatus(text) });
      }
      let value = result.structuredContent;
      if (!value) {
        try { value = JSON.parse(text); } catch { return text; }
      }
      return value?.data ?? value;
    },
  };
}
