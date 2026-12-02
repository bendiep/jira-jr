# Setup and troubleshooting

## Configuration

To use a different port, set `PORT`, for example `PORT=5000 npm start`. Atlassian ties the app registration to the port, so changing the port means signing in again. The new sign-in replaces the old one, and switching back means signing in once more.

## Limitations

- Run one copy per person. The server holds a single sign-in, so if you host it for others, everyone sees Jira as the first person who signed in. It only listens on `127.0.0.1` for this reason.
- If your account can reach several Jira sites, Jira Jr uses the first one. You can't pick a site.
- Story points and sprint come from `customfield_10004` and `customfield_10007` by default. These IDs are different on each Jira site. On another site, set your own, for example `JIRA_STORY_POINTS_FIELD=customfield_10016 JIRA_SPRINT_FIELD=customfield_10020 npm start`. Until you do, those two fields will be blank.

## How sign-in works

Jira Jr connects only to Atlassian's MCP server. It does not accept API tokens, personal access tokens or basic auth.

On first sign-in, Jira Jr registers itself with Atlassian as a new OAuth app and signs you in with PKCE. Atlassian returns a client secret with the registration even though Jira Jr asks to be a public client. Jira Jr saves the registration, client secret and your tokens in `~/.jira-jr/auth.json` in your home folder, which only your user account can read. Treat this plain JSON file as a secret. Jira Jr stores it outside the macOS keychain.

Sign out from the account menu to delete your tokens.

Jira Jr calls only these MCP tools and refuses any other: `getAccessibleAtlassianResources`, `getJiraCurrentUser`, `searchJiraIssuesUsingJql`, `getJiraIssue`, `listJiraIssueComments` and `watchJiraIssue`. Watching a ticket is the only change it can make in Jira.

## If it stops working

If Atlassian refuses sign-in because MCP access is disabled, ask your Atlassian admin to enable it.

1. Sign out and sign in again.
2. If sign-in still fails, stop the server, delete `~/.jira-jr/auth.json`, start the server and sign in again.
3. If searches or tickets fail with an error from Atlassian, the MCP tools have probably changed. Compare the tool names and arguments in [`mcp.js`](../src/mcp.js) and [`server.js`](../src/server.js) with what the MCP server lists today.

## Atlassian connection test record

Jira Jr now uses `@modelcontextprotocol/client` 2.4.0. The table records the November 26 test run with the previous SDK.

| Checked on | Result |
|---|---|
| Date | 2026-11-26, 17:08 AEDT (UTC+11) |
| Atlassian MCP server | `https://mcp.atlassian.com/v2/mcp` |
| `@modelcontextprotocol/sdk` | 1.32.2 |
| Node | 24.18.0 |
| Jira site | `fanduel.atlassian.net` |

On that date, sign-in, the current user lookup, JQL search and the full ticket view all returned data. Watching and unwatching a ticket was not tested.

Jira Jr depends on Atlassian's MCP tools, and Atlassian can change their names, arguments or responses without a version bump. If the date above is old, expect that something may have broken. When you confirm it still works, update the table.

## Tests

```sh
npm test
```

The tests cover markdown rendering, HTML sanitising, query parsing, URL hash routing, themes and search history. They also cover the server's guards: the Host check, POST-only JSON writes and sign-out, the static file path check, security headers, the MCP tool allowlist, the OAuth state check and how the auth file is saved. They also check how the server shapes a ticket: missing tickets, the comment limit and custom fields. They don't contact Atlassian, so passing tests don't mean the MCP connection still works. There are no browser tests for the page itself.

[Back to the README](../README.md)
