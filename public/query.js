export const KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/i;
const JQL_RE = /[=~<>]|\b(not\s+)?in\s*\(|\bis\s+(not\s+)?empty\b|\border\s+by\b/i;

export const VIEWS = {
  mine: {
    label: 'Assigned',
    jql: 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC',
  },
  recent: { label: 'Recent', jql: 'issuekey in issueHistory() ORDER BY lastViewed DESC' },
  reported: { label: 'Created', jql: 'reporter = currentUser() ORDER BY created DESC' },
  watching: {
    label: 'Watching',
    jql: 'watcher = currentUser() ORDER BY updated DESC',
  },
};

export function filterByStatus(jql, status) {
  if (!status) return jql;
  const orderAt = jql.search(/\s+order\s+by\b/i);
  const quotedStatus = String(status).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const clause = `status = "${quotedStatus}"`;
  if (orderAt === -1) return `(${jql}) AND ${clause}`;
  return `(${jql.slice(0, orderAt)}) AND ${clause}${jql.slice(orderAt)}`;
}

const STATUS_ACRONYMS = new Set(['QA', 'UAT', 'PR', 'WIP', 'SGX', 'E2E']);

export const statusLabel = (name) => String(name ?? '').replace(/\S+/g, (word) => {
  const upper = word.toUpperCase();
  return STATUS_ACRONYMS.has(upper) ? upper : upper[0] + word.slice(1).toLowerCase();
});

const STATUS_CATEGORY_KEYS = { 'to do': 'new', 'in progress': 'indeterminate', done: 'done' };
const CATEGORY_ORDER = ['new', 'indeterminate', 'done'];

// Search results only carry the category name, not its key.
export function statusCategory(status) {
  return status?.statusCategory?.key
    ?? STATUS_CATEGORY_KEYS[status?.statusCategory?.name?.toLowerCase()]
    ?? 'new';
}

const categoryRank = (status) => {
  const i = CATEGORY_ORDER.indexOf(statusCategory(status));
  return i === -1 ? 0 : i;
};

export function statusCounts(issues) {
  const counts = new Map();
  for (const issue of issues) {
    const status = issue.fields?.status;
    if (!status?.name) continue;
    const entry = counts.get(status.name) ?? { status, count: 0 };
    entry.count++;
    counts.set(status.name, entry);
  }
  return [...counts.values()].sort((a, b) =>
    categoryRank(a.status) - categoryRank(b.status) || a.status.name.localeCompare(b.status.name));
}

export const jqlString = (s) => `"${String(s).replace(/["\\]/g, '\\$&')}"`;

// The search a ticket field links to, kept to the ticket's project unless the clause already narrows it.
export function fieldJql(clause, project) {
  return `${project ? `project = ${project} AND ` : ''}${clause} ORDER BY updated DESC`;
}

// A ticket key opens that ticket, anything that looks like JQL runs as-is, plain words search ticket text.
// Words like utf-8 also look like keys, so a key carries the text search to fall back to if it doesn't exist.
export function parseQuery(input) {
  const q = input.trim();
  if (!q) return null;
  const text = `text ~ ${jqlString(q)} ORDER BY updated DESC`;
  if (KEY_RE.test(q)) return { key: q.toUpperCase(), jql: text };
  if (JQL_RE.test(q)) return { jql: q };
  return { jql: text };
}
