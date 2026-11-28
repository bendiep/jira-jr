<p align="center">
  <img src="public/favicon.svg" alt="Jira Jr logo" width="64" height="64">
</p>

<h1 align="center">Jira Jr</h1>

Browse assigned, recent, created and watched Jira Cloud tickets in your browser. Search by ticket key, plain text or JQL, read ticket details and comments, or open a ticket in Jira. Jira Jr connects through Atlassian's MCP server.

## Demo

### Light theme

![Jira Jr in light theme showing John Doe’s assigned tickets and an open ticket](docs/images/jira-jr-demo.png)

### Dark theme

![Jira Jr in dark theme showing John Doe’s assigned tickets and the same open ticket](docs/images/jira-jr-demo-dark.png)

## Quick start

You need Node.js 20.11 or newer and a Jira Cloud account with MCP access enabled by your Atlassian organisation.

```sh
git clone https://github.com/bendiep/jira-jr.git
cd jira-jr
npm install
npm start
```

Open <http://localhost:4747>, click **Sign in with Atlassian**, and approve **Jira Jr**.

## Usage

| To                   | Search for                                 |
| -------------------- | ------------------------------------------ |
| Open a ticket        | `ABC-123`                                  |
| Find tickets by text | `login timeout`                            |
| Run a JQL query      | `project = ABC AND status = "In Progress"` |

| Key       | Action                               |
| --------- | ------------------------------------ |
| `/`       | Focus search                         |
| `j` / `k` | Next or previous ticket              |
| `o`       | Open the ticket in Jira              |
| `r`       | Refresh the list and the open ticket |

Note:

- Jira Jr runs locally for a single user
- Search history is stored in your browser’s local storage

## More details

- [Setup and troubleshooting](docs/setup-and-troubleshooting.md) covers Atlassian sign-in, configuration, and common issues.
- [User guide](docs/usage.md) covers ticket views, search, and keyboard shortcuts.

Run the local tests with `npm test`.
