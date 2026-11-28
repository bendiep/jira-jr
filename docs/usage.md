# Using Jira Jr

The left pane has four lists.

- Assigned shows your open tickets.
- Recent shows tickets you viewed lately.
- Created shows tickets you reported.
- Watching shows tickets you watch.

The search box accepts three kinds of input.

- A ticket key such as `ABC-123` opens that ticket. If no such ticket exists, as with `utf-8` or `covid-19`, it searches ticket text instead.
- Anything that looks like JQL, such as `project = ABC AND status = "In Progress"`, runs as typed.
- Plain words search ticket text.

Clicking a status, priority, person, label or sprint on a ticket runs a search for that value. Past searches are under History.

A ticket you have already opened shows straight away. If you last loaded it more than a minute ago, Jira Jr fetches it again in the background and updates the page if anything changed. A ticket shows its newest 100 comments, with a link to the rest in Jira when there are more.

To fetch the list and the open ticket again, click the refresh button under the list tabs, press `r`, or click the tab of the list you are on. The text beside the refresh button shows how long ago the list was fetched, and hovering over it shows the exact time. A refresh reloads only the first page of the list, so tickets loaded with "Load more" have to be loaded again.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `/` | Focus search |
| `j` / `k` | Next or previous ticket |
| `o` | Open the ticket in Jira |
| `r` | Refresh the list and the open ticket |

[Back to the README](../README.md)
