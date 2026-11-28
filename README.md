<p align="center">
  <img src="public/favicon.svg" alt="Jira Jr logo" width="64" height="64">
</p>

<h1 align="center">Jira Jr</h1>

Jira Jr is a small local web app for browsing and searching Jira Cloud tickets. It connects through Atlassian's MCP server.

*John Doe’s Assigned view with an open ticket, shown with fictional Jira data.*

**Light theme**

![Jira Jr in light theme showing John Doe’s assigned tickets and an open ticket](docs/images/jira-jr-demo.png)

**Dark theme**

![Jira Jr in dark theme showing John Doe’s assigned tickets and the same open ticket](docs/images/jira-jr-demo-dark.png)

## What it does

- Browse your assigned, recent, created and watched tickets.
- Search by ticket key, plain text or JQL.
- Read ticket details and comments, or open the ticket in Jira.

## Quick start

You need Node.js 20.11 or newer and a Jira Cloud account with MCP access enabled by your Atlassian organisation.

```sh
npm install
npm start
```

Open [localhost:4747](http://localhost:4747), click **Sign in with Atlassian**, and approve **Jira Jr**. The app runs locally for one user and keeps you signed in on this computer.

## Usage

| To | Search for |
|---|---|
| Open a ticket | `ABC-123` |
| Find tickets by text | `login timeout` |
| Run a JQL query | `project = ABC AND status = "In Progress"` |

| Key | Action |
|---|---|
| `/` | Focus search |
| `j` / `k` | Next or previous ticket |
| `o` | Open the ticket in Jira |
| `r` | Refresh the list and the open ticket |

## Docs

- [User guide](docs/usage.md)
- [Setup and troubleshooting](docs/setup-and-troubleshooting.md)

Run the local tests with `npm test`.
