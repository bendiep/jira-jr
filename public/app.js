import { VIEWS, fieldJql, jqlString, parseQuery, statusCategory, statusCounts, statusLabel } from './query.js';
import { THEMES, normalizeTheme } from './theme.js';
import { addToHistory, normalizeHistory, queryKind, removeFromHistory } from './history.js';
import { buildHash, listFor, parseHash } from './route.js';
import { listAge } from './age.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const VIEW_ICONS = {
  mine: '<circle cx="8" cy="6" r="2.5"></circle><path d="M3.5 15c.4-3 1.9-4.5 4.5-4.5s4.1 1.5 4.5 4.5M13 7l1.5 1.5L17 5.5"></path>',
  recent: '<circle cx="10" cy="10" r="7"></circle><path d="M10 6v4l2.75 1.75"></path>',
  reported: '<path d="M3 10h10M10 6l4 4-4 4M16 4v12"></path>',
  watching: '<path d="M2.5 10s2.75-4.5 7.5-4.5 7.5 4.5 7.5 4.5-2.75 4.5-7.5 4.5S2.5 10 2.5 10Z"></path><circle cx="10" cy="10" r="2"></circle>',
};

const els = {
  form: $('#search-form'),
  search: $('#search'),
  views: $('#views'),
  listQuery: $('#list-query'),
  list: $('#list'),
  more: $('#more'),
  detail: $('#detail'),
  account: $('#account-name'),
  accountMenuName: $('#account-menu-name'),
  accountEmail: $('#account-email'),
  accountButton: $('#account-menu-button'),
  accountMenu: $('#account-menu'),
  signout: $('#signout'),
  theme: $('#theme-picker'),
  historyButton: $('#history-button'),
  historyLabel: $('#history-label'),
  historyDialog: $('#history-dialog'),
  historyBody: $('#history-body'),
  historyClose: $('#history-close'),
};

let siteUrl = '';
let listJql = '';
let issues = [];
let nextPage = null;
let listToken = 0;
let issueToken = 0;
let currentList = null;
let currentIssue = null;
let currentStatusSource = null;
let statusTally = [];
let collectListStatuses = false;
let issueChildren = [];
let childStatus = null;
let keyFallback = null;
const issueCache = new Map();
const ISSUE_TTL_MS = 60_000;
let refreshing = false;
let listLoadedAt = null;
const REFRESH_ICON = '<path d="M19.25 12a7.25 7.25 0 1 1-2.12-5.13M19.25 4.75v3.5h-3.5"></path>';

class SignedOut extends Error {}

let theme = normalizeTheme(document.documentElement.dataset.theme);

const THEME_ICONS = {
  system: '<rect x="3.75" y="4.75" width="16.5" height="11.5" rx="1.75"></rect><path d="M9 19.25h6M12 16.25v3"></path>',
  light: '<circle cx="12" cy="12" r="3.5"></circle><path d="M12 3.75v1.5M12 18.75v1.5M3.75 12h1.5M18.75 12h1.5M6.17 6.17l1.06 1.06M16.77 16.77l1.06 1.06M6.17 17.83l1.06-1.06M16.77 7.23l1.06-1.06"></path>',
  dark: '<path d="M19.25 14.6A7.5 7.5 0 0 1 9.4 4.75a7.5 7.5 0 1 0 9.85 9.85Z"></path>',
};

els.theme.innerHTML = THEMES.map((t) => {
  const label = `${t[0].toUpperCase()}${t.slice(1)} theme`;
  return `<button type="button" data-value="${t}" aria-label="${label}" title="${label}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${THEME_ICONS[t]}</svg>
  </button>`;
}).join('');

function renderTheme() {
  document.documentElement.dataset.theme = theme;
  for (const button of els.theme.children) button.setAttribute('aria-pressed', String(button.dataset.value === theme));
}

renderTheme();

// ---------- Search history ----------

const HISTORY_KEY = 'jira-jr-history';
const TRASH_ICON = '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 10.5v5M13.5 10.5v5"></path>';

function loadHistory() {
  try {
    return normalizeHistory(JSON.parse(localStorage.getItem(HISTORY_KEY)));
  } catch {
    return [];
  }
}

let searchHistory = loadHistory();

function saveHistory(next) {
  searchHistory = next;
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch {}
  renderHistory();
}

function renderHistory() {
  els.historyLabel.textContent = searchHistory.length ? `History (${searchHistory.length})` : 'History';
  if (!searchHistory.length) {
    els.historyBody.innerHTML = '<p class="note">No searches yet. Anything you search for will show up here.</p>';
    return;
  }
  const rows = searchHistory.map(({ query, lastRun }, i) => `<tr>
      <td class="history-query">${esc(query)}</td>
      <td class="history-kind">${esc(queryKind(query))}</td>
      <td class="history-when">${esc(new Date(lastRun).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</td>
      <td><div class="history-actions">
        <button class="history-select" type="button" data-select="${i}">Select</button>
        <button class="history-remove" type="button" data-remove="${i}" aria-label="Remove from history" title="Remove from history">
          <svg viewBox="0 0 24 24" aria-hidden="true">${TRASH_ICON}</svg>
        </button>
      </div></td>
    </tr>`).join('');
  els.historyBody.innerHTML = `<table class="history-table">
    <thead><tr><th>Query</th><th>Type</th><th>Last run</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

renderHistory();

async function api(path, params, options) {
  const res = await fetch(params ? `${path}?${new URLSearchParams(params)}` : path, options);
  const body = await res.json().catch(() => ({ error: `The Jira Jr server returned ${res.status}.` }));
  if (res.status === 401) {
    document.body.dataset.state = 'signin';
    throw new SignedOut(body.error);
  }
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Request failed with ${res.status}.`), { status: res.status });
  return body;
}

const readHash = () => parseHash(location.hash);
const hashFor = (next) => buildHash(readHash(), next);

function go(next, { replace = false } = {}) {
  const hash = hashFor(next);
  if (replace) {
    history.replaceState(null, '', hash);
    route();
  } else {
    location.hash = hash;
  }
}

function route() {
  const state = readHash();
  const { q, issue } = state;
  const { activeView, activeStatus, statusSource, listKey, jql } = listFor(state);

  if (listKey !== currentList) {
    currentList = listKey;
    if (statusSource !== currentStatusSource) {
      currentStatusSource = statusSource;
      statusTally = [];
    }
    collectListStatuses = !activeStatus;
    els.search.value = q ?? '';
    renderViews(activeView, activeStatus);
    loadList(jql);
  }
  if (issue !== currentIssue) {
    currentIssue = issue;
    if (issue) loadIssue(issue);
    else {
      issueToken++;
      renderEmptyDetail();
    }
    markSelected();
  }
  document.body.dataset.pane = issue ? 'detail' : 'list';
}

// ---------- List ----------

function renderViews(active, status) {
  const links = Object.entries(VIEWS)
    .map(([id, v]) => `<a href="${hashFor({ view: id, q: null, issue: null, status: null })}"${id === active ? ' aria-current="page"' : ''}>
      <svg class="view-icon" viewBox="0 0 20 20" aria-hidden="true">${VIEW_ICONS[id]}</svg>
      <span>${esc(v.label)}</span>
    </a>`)
    .join('');
  const options = [...new Set([...statusTally.map((t) => t.status.name), ...(status ? [status] : [])])]
    .map((name) => `<option value="${esc(name)}"${name === status ? ' selected' : ''}>${esc(statusLabel(name))}</option>`)
    .join('');
  const counts = statusTally
    .map(({ status: s, count }) => {
      const active = s.name === status;
      return `<a class="status-count" href="${hashFor({ status: active ? null : s.name, issue: null })}"${active ? ' aria-current="true"' : ''}
        title="${count} loaded ${count === 1 ? 'ticket' : 'tickets'} in ${esc(statusLabel(s.name))}">${statusHtml(s)}<span>${count}</span></a>`;
    })
    .join('');
  const refocus = document.activeElement?.id === 'refresh';
  els.views.innerHTML = `<div class="view-tabs">${links}</div>
    <div class="view-filters">
      <label class="status-filter">
        <span class="status-label">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M5.5 10h9M8 15h4"></path></svg>
          Status
        </span>
        <span class="status-select">
          <select id="status-filter"><option value="">All</option>${options}</select>
        </span>
      </label>
      <span class="list-age" id="list-age"></span>
      <button class="refresh" id="refresh" type="button" title="Refresh (r)" aria-label="Refresh" aria-disabled="${refreshing}">
        <svg viewBox="0 0 24 24" aria-hidden="true">${REFRESH_ICON}</svg>
      </button>
    </div>
    ${counts ? `<div class="status-counts">${counts}</div>` : ''}`;
  renderAge();
  if (refocus) $('#refresh').focus();
}

function renderAge() {
  const el = $('#list-age');
  if (!el) return;
  if (!listLoadedAt) {
    el.textContent = '';
    el.removeAttribute('title');
    return;
  }
  el.textContent = `searched ${listAge(listLoadedAt)}`;
  el.title = new Date(listLoadedAt).toLocaleString();
}

setInterval(renderAge, 30_000);

// keep leaves the current rows on screen until the new ones arrive.
async function loadList(jql, { append = false, keep = false } = {}) {
  const token = ++listToken;
  listJql = jql;
  els.listQuery.textContent = currentList.startsWith('q:') ? jql : '';
  if (!append && !keep) {
    issues = [];
    nextPage = null;
    listLoadedAt = null;
    renderAge();
    els.more.hidden = true;
    els.list.innerHTML = '<li class="note">Loading tickets…</li>';
  }
  els.more.disabled = true;
  try {
    const params = { jql };
    if (append && nextPage) params.next = nextPage;
    const res = await api('/api/search', params);
    if (token !== listToken) return;
    issues = append ? issues.concat(res.issues) : res.issues;
    nextPage = res.isLast ? null : res.nextPageToken;
    if (!append) {
      listLoadedAt = Date.now();
      renderAge();
    }
    if (collectListStatuses || !statusTally.length) {
      const { activeView, activeStatus } = listFor(readHash());
      statusTally = statusCounts(issues);
      renderViews(activeView, activeStatus);
    }
    renderList();
  } catch (e) {
    if (token !== listToken || e instanceof SignedOut) return;
    const error = `<li class="note error list-error">${esc(e.message)}</li>`;
    if ((append || keep) && issues.length) {
      els.list.querySelector('.list-error')?.remove();
      els.list.insertAdjacentHTML(append ? 'beforeend' : 'afterbegin', error);
      return;
    }
    listLoadedAt = null;
    renderAge();
    els.list.innerHTML = error;
  } finally {
    els.more.disabled = false;
  }
}

function renderList() {
  els.more.hidden = !nextPage;
  if (!issues.length) {
    els.list.innerHTML = '<li class="note">No tickets here. Try fewer words, or pick another list.</li>';
    return;
  }
  els.list.innerHTML = issues.map(rowHtml).join('');
  markSelected();
}

function rowHtml(issue) {
  const f = issue.fields;
  return `<li><a class="row" href="${hashFor({ issue: issue.key })}" data-row="${esc(issue.key)}">
    <span class="row-key">${esc(issue.key)}</span>
    ${statusHtml(f.status)}
    <span class="row-summary">${esc(f.summary)}</span>
    <span class="row-meta">${esc(f.issuetype?.name)} · ${esc(f.assignee?.displayName ?? 'Unassigned')} · updated ${ago(f.updated)}</span>
  </a></li>`;
}

function markSelected() {
  for (const row of els.list.querySelectorAll('.row')) {
    if (row.dataset.row === currentIssue) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  }
}

function move(step) {
  if (!issues.length) return;
  const i = issues.findIndex((x) => x.key === currentIssue);
  const next = issues[i === -1 ? 0 : Math.min(issues.length - 1, Math.max(0, i + step))].key;
  if (next === currentIssue) return;
  go({ issue: next }, { replace: true });
  els.list.querySelector(`[data-row="${next}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------- Ticket ----------

function renderEmptyDetail() {
  els.detail.innerHTML = `<div class="empty">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10v17H7zM10 8h4M10 12h4M10 16h2"></path></svg>
    <p>Select a ticket to view its details.</p>
  </div>`;
}

// A cached ticket shows at once; past the TTL it is refetched behind it and redrawn only if it changed.
// force refetches the ticket already on screen without redrawing it first.
async function loadIssue(key, { force = false } = {}) {
  const token = ++issueToken;
  if (!force) childStatus = null;
  const fallbackQuery = keyFallback?.key === key ? keyFallback.query : null;
  keyFallback = null;
  const cached = issueCache.get(key);
  if (cached) {
    if (!force) renderIssue(cached.issue);
    if (Date.now() - cached.at < ISSUE_TTL_MS) return;
  } else {
    els.detail.innerHTML = `<article class="ticket">${topHtml(key, '')}<p class="note">Loading ${esc(key)}…</p></article>`;
  }
  try {
    const issue = await api('/api/issue', { key });
    issueCache.set(key, { issue, at: Date.now() });
    if (token !== issueToken) return;
    if (!cached) renderIssue(issue);
    else if (JSON.stringify(issue) !== JSON.stringify(cached.issue)) renderIssue(issue, { keepScroll: true });
  } catch (e) {
    if (token !== issueToken || e instanceof SignedOut || cached) return;
    if (e.status === 404 && fallbackQuery) return go({ q: fallbackQuery, issue: null }, { replace: true });
    els.detail.innerHTML = `<article class="ticket">${topHtml(key, '')}<p class="note error">${esc(e.message)}</p></article>`;
  }
}

const watchLabel = (label) => `<svg class="view-icon" viewBox="0 0 20 20" aria-hidden="true">${VIEW_ICONS.watching}</svg><span>${label}</span>`;

function topHtml(key, type, watching) {
  return `<a class="back" href="${hashFor({ issue: null })}">← Back to list</a>
    <div class="ticket-top">
      <div class="stub"><span class="stub-type">${esc(type || 'Ticket')}</span><span class="stub-key">${esc(key)}</span></div>
      <div class="ticket-actions">
        ${typeof watching === 'boolean' ? `<button class="watch" type="button" data-watch="${esc(key)}" data-watching="${watching}">${watchLabel(watching ? 'Remove from Watching' : 'Add to Watching')}</button>` : ''}
        <a class="button" href="${esc(`${siteUrl}/browse/${key}`)}" target="_blank" rel="noopener noreferrer">Open in Jira ↗</a>
      </div>
    </div>`;
}

function renderIssue(issue, { keepScroll = false } = {}) {
  const f = issue.fields;
  const comments = f.comment?.comments ?? [];
  const moreComments = Boolean(f.comment?.more);
  const commentCount = moreComments ? f.comment.total ?? `${comments.length}+` : comments.length;
  const project = f.project?.key;
  const inProject = (clause) => fieldJql(clause, project);
  const projectCrumb = project ? jqlLink(fieldJql(`project = ${jqlString(f.project.name)}`), esc(f.project.name), '') : esc(f.project?.name);
  const parentProject = f.parent?.key.split('-')[0];
  const parentCrumb = f.parent && `<a href="${hashFor({ issue: f.parent.key })}" title="${esc(f.parent.fields?.summary)}">${esc(f.parent.key)}</a>`;
  const crumbs = !f.parent ? [projectCrumb]
    : parentProject === project ? [projectCrumb, parentCrumb]
    : [jqlLink(fieldJql(`project = ${parentProject}`), esc(parentProject), ''), parentCrumb, projectCrumb];
  crumbs.push(`<span aria-current="page">${esc(issue.key)}</span>`);
  const personLink = (name, user) => user && jqlLink(inProject(`${name} = ${jqlString(user.displayName)}`), esc(user.displayName));
  const listLinks = (name, values = []) => values.map((v) => jqlLink(inProject(`${name} = ${jqlString(v)}`), esc(v))).join('');
  const openSprints = (f.sprints ?? []).filter((s) => s.state !== 'closed');
  const sprints = openSprints.length ? openSprints : (f.sprints ?? []).slice(-1);
  issueChildren = issue.children?.issues ?? f.subtasks ?? [];

  els.detail.innerHTML = `<article class="ticket">
    ${topHtml(issue.key, f.issuetype?.name, Boolean(f.watches?.isWatching))}
    <h1>${esc(f.summary)}</h1>
    <p class="crumbs">${crumbs.join(' / ')}</p>

    <dl class="fields">
      ${field('Status', f.status && jqlLink(inProject(`status = ${jqlString(f.status.name)}`), esc(statusLabel(f.status.name)), `status ${esc(statusCategory(f.status))}`))}
      ${field('Priority', f.priority && jqlLink(inProject(`priority = ${jqlString(f.priority.name)}`), esc(f.priority.name)))}
      ${field('Assignee', personLink('assignee', f.assignee))}
      ${field('Reporter', personLink('reporter', f.reporter))}
      ${field('Created', f.created && chip(dateHtml(f.created)))}
      ${field('Updated', f.updated && chip(dateHtml(f.updated)))}
      ${field('Sprint', sprints.map((s) => jqlLink(fieldJql(`sprint = ${jqlString(s.name)}`), esc(s.name))).join(''))}
      ${field('Story points', f.storyPoints != null && chip(esc(f.storyPoints)))}
      ${field('Parent', f.parent && jqlLink(fieldJql(`parent = ${jqlString(f.parent.key)}`), esc(f.parent.key)))}
      ${field('Labels', listLinks('labels', f.labels))}
      ${field('Due', f.duedate && chip(esc(formatDate(f.duedate))))}
      ${field('Resolution', f.resolution && chip(esc(f.resolution.name)))}
      ${field('Components', listLinks('component', f.components?.map((c) => c.name)))}
      ${field('Fix versions', listLinks('fixVersion', f.fixVersions?.map((v) => v.name)))}
    </dl>

    <section class="card">
      <h2 class="card-head">Description</h2>
      <div class="card-body">${issue.descriptionHtml ? `<div class="prose">${issue.descriptionHtml}</div>` : '<p class="muted">No description.</p>'}</div>
    </section>

    ${issueChildren.length ? `<section class="card">
      <h2 class="card-head">Child work items <span class="count">${issueChildren.length}${issue.children?.more ? '+' : ''}</span></h2>
      <div id="children">${childrenHtml()}</div>
      ${issue.children?.more ? `<p class="card-foot">${jqlLink(`parent = ${issue.key}`, 'See all as a list', '')}</p>` : ''}
    </section>` : ''}

    ${f.issuelinks?.length ? `<section class="card">
      <h2 class="card-head">Linked tickets <span class="count">${f.issuelinks.length}</span></h2>
      ${linksHtml(f.issuelinks)}
    </section>` : ''}

    <section class="card">
      <h2 class="card-head">Comments <span class="count">${esc(commentCount)}</span>${comments.length > 1 ? '<span class="card-note">Newest first</span>' : ''}</h2>
      ${comments.length ? comments.map(commentHtml).join('') : '<p class="muted card-body">No comments yet.</p>'}
      ${moreComments ? `<p class="card-foot">Showing the newest ${comments.length}.
        <a href="${esc(`${siteUrl}/browse/${issue.key}`)}" target="_blank" rel="noopener noreferrer">See all in Jira ↗</a></p>` : ''}
    </section>
  </article>`;
  if (!keepScroll) els.detail.scrollTop = 0;
}

function linksHtml(links) {
  const groups = new Map();
  for (const link of links) {
    const other = link.outwardIssue ?? link.inwardIssue;
    const relation = link.outwardIssue ? link.type?.outward : link.type?.inward;
    if (!other) continue;
    const label = relation ?? link.type?.name ?? 'Linked';
    groups.set(label, [...(groups.get(label) ?? []), other]);
  }
  return [...groups]
    .map(([relation, list]) => `<p class="relation">This ticket ${esc(relation)}</p><ul class="related">${list.map(relatedHtml).join('')}</ul>`)
    .join('');
}

function childrenHtml() {
  const counts = statusCounts(issueChildren)
    .map(({ status, count }) => `<button class="status-count" type="button" data-child-status="${esc(status.name)}"
      aria-pressed="${status.name === childStatus}">${statusHtml(status)}<span>${count}</span></button>`)
    .join('');
  const shown = childStatus ? issueChildren.filter((c) => c.fields?.status?.name === childStatus) : issueChildren;
  return `<div class="status-counts child-counts">${counts}</div>
    <ul class="related">${shown.map(relatedHtml).join('')}</ul>`;
}

function relatedHtml(issue) {
  return `<li><a href="${hashFor({ issue: issue.key })}">
    <span class="row-key">${esc(issue.key)}</span>
    <span class="summary">${esc(issue.fields?.summary)}</span>
    ${statusHtml(issue.fields?.status)}
  </a></li>`;
}

function commentHtml(c) {
  const name = c.author?.displayName ?? 'Someone';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const photo = c.author?.avatarUrls?.['48x48'];
  return `<article class="comment">
    <span class="comment-avatar" aria-hidden="true">${esc(initials)}${/^https:\/\//.test(photo ?? '')
      ? `<img src="${esc(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>
    <div class="comment-main">
      <div class="comment-head"><strong>${esc(name)}</strong>${dateHtml(c.created)}</div>
      <div class="prose">${c.bodyHtml || '<p class="muted">Empty comment.</p>'}</div>
    </div>
  </article>`;
}

const field = (label, value) => (value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
const chip = (html) => `<span class="chip">${html}</span>`;
const jqlLink = (jql, html, cls = 'chip') =>
  `<a class="jql ${cls}" href="${hashFor({ q: jql, issue: null, status: null })}" data-jql="${esc(jql)}" title="${esc(jql)}">${html}</a>`;
const keyLink = (key) => `<a href="${hashFor({ issue: key })}">${esc(key)}</a>`;

function statusHtml(status) {
  if (!status) return '';
  return `<span class="status ${esc(statusCategory(status))}">${esc(statusLabel(status.name))}</span>`;
}

// ---------- Dates ----------

// Jira sends offsets like -0500; Safari only parses -05:00.
const parseDate = (s) => new Date(String(s).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));

function formatDate(s) {
  const d = /^\d{4}-\d\d-\d\d$/.test(s) ? new Date(`${s}T00:00`) : parseDate(s);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function ago(s) {
  if (!s) return 'never';
  const secs = (Date.now() - parseDate(s)) / 1000;
  if (secs < 3600) return `${Math.max(1, Math.round(secs / 60))}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  if (secs < 86400 * 30) return `${Math.round(secs / 86400)}d ago`;
  return formatDate(s);
}

function dateHtml(s) {
  if (!s) return '<span class="muted">Unknown</span>';
  const d = parseDate(s);
  return `<time datetime="${esc(d.toISOString())}" title="${esc(d.toLocaleString())}">${esc(ago(s))}</time>`;
}

// ---------- Refresh ----------

function setRefreshing(on) {
  refreshing = on;
  $('#refresh')?.setAttribute('aria-disabled', String(on));
}

// Every cached ticket goes stale, so others refetch in the background when next opened.
async function refresh() {
  if (refreshing || !currentList) return;
  setRefreshing(true);
  for (const entry of issueCache.values()) entry.at = 0;
  try {
    await Promise.all([loadList(listJql, { keep: true }), currentIssue && loadIssue(currentIssue, { force: true })]);
  } finally {
    setRefreshing(false);
  }
}

// ---------- Events ----------

function runSearch(input) {
  const raw = input.trim();
  const parsed = parseQuery(raw);
  if (!parsed) return go({ q: null, issue: null });
  saveHistory(addToHistory(searchHistory, raw));
  if (parsed.key) {
    els.search.blur();
    keyFallback = { key: parsed.key, query: raw };
    return go({ issue: parsed.key });
  }
  go({ q: raw, issue: null });
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch(els.search.value);
});

els.historyButton.addEventListener('click', () => {
  closeAccountMenu();
  renderHistory();
  els.historyDialog.showModal();
});

els.historyClose.addEventListener('click', () => els.historyDialog.close());

els.historyDialog.addEventListener('click', (e) => {
  if (e.target === els.historyDialog) return els.historyDialog.close();
  const select = e.target.closest('[data-select]');
  const remove = e.target.closest('[data-remove]');
  if (select) {
    const { query } = searchHistory[select.dataset.select];
    els.historyDialog.close();
    els.search.value = query;
    runSearch(query);
  } else if (remove) {
    saveHistory(removeFromHistory(searchHistory, searchHistory[remove.dataset.remove].query));
    const buttons = els.historyBody.querySelectorAll('.history-remove');
    (buttons[Math.min(Number(remove.dataset.remove), buttons.length - 1)] ?? els.historyClose).focus();
  }
});

window.addEventListener('storage', (e) => {
  if (e.key !== HISTORY_KEY) return;
  searchHistory = loadHistory();
  renderHistory();
});

els.more.addEventListener('click', () => loadList(listJql, { append: true }));

els.views.addEventListener('change', (e) => {
  if (e.target.id === 'status-filter') go({ status: e.target.value || null, issue: null });
});

// Clicking the open list's tab refreshes it, unless that also switches lists.
els.views.addEventListener('click', (e) => {
  if (e.target.closest('#refresh')) return refresh();
  const tab = e.target.closest('.view-tabs a[aria-current="page"]');
  if (!tab || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  const href = tab.getAttribute('href');
  const before = currentList;
  if (href !== location.hash) history.pushState(null, '', href);
  route();
  if (currentList === before) refresh();
});

els.theme.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-value]');
  if (!button) return;
  theme = normalizeTheme(button.dataset.value);
  try { localStorage.setItem('jira-jr-theme', theme); } catch {}
  renderTheme();
});

function closeAccountMenu({ focus = false } = {}) {
  els.accountMenu.hidden = true;
  els.accountButton.setAttribute('aria-expanded', 'false');
  if (focus) els.accountButton.focus();
}

els.accountButton.addEventListener('click', () => {
  const open = els.accountMenu.hidden;
  els.accountMenu.hidden = !open;
  els.accountButton.setAttribute('aria-expanded', String(open));
});

els.signout.addEventListener('click', async () => {
  els.signout.disabled = true;
  try {
    await api('/auth/signout', null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    location.reload();
  } catch (e) {
    els.signout.disabled = false;
    els.signout.title = e.message;
  }
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.session')) closeAccountMenu();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.accountMenu.hidden) closeAccountMenu({ focus: true });
});

// A broken avatar photo falls back to the initials underneath it.
els.detail.addEventListener('error', (e) => {
  if (e.target.matches?.('.comment-avatar img')) e.target.remove();
}, true);

els.detail.addEventListener('click', async (e) => {
  const watch = e.target.closest('[data-watch]');
  if (watch) {
    const key = watch.dataset.watch;
    const watching = watch.dataset.watching === 'true';
    const nextWatching = !watching;
    const setLabel = (label) => { watch.innerHTML = watchLabel(label); };
    watch.disabled = true;
    setLabel(watching ? 'Removing…' : 'Adding…');
    try {
      await api('/api/watch', { key, action: watching ? 'unwatch' : 'watch' }, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const cached = issueCache.get(key)?.issue;
      if (cached) cached.fields.watches = { ...cached.fields.watches, isWatching: nextWatching };
      watch.dataset.watching = String(nextWatching);
      setLabel(nextWatching ? 'Remove from Watching' : 'Add to Watching');
      watch.removeAttribute('title');
    } catch (error) {
      setLabel(watching ? 'Remove from Watching' : 'Add to Watching');
      watch.title = error.message;
    }
    watch.disabled = false;
    return;
  }
  const childChip = e.target.closest('[data-child-status]');
  if (childChip) {
    const status = childChip.dataset.childStatus;
    childStatus = childStatus === status ? null : status;
    $('#children').innerHTML = childrenHtml();
    $(`#children [data-child-status="${CSS.escape(status)}"]`)?.focus();
    return;
  }
  const jql = e.target.closest('a[data-jql]');
  if (jql) return saveHistory(addToHistory(searchHistory, jql.dataset.jql));
  const link = e.target.closest('.prose a[data-key]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  go({ issue: link.dataset.key });
});

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || els.historyDialog.open) return;
  if (e.target.matches('input, textarea')) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    els.search.focus();
    els.search.select();
  } else if (e.key === 'j' || e.key === 'k') {
    move(e.key === 'j' ? 1 : -1);
  } else if (e.key === 'o' && currentIssue) {
    window.open(`${siteUrl}/browse/${currentIssue}`, '_blank', 'noopener');
  } else if (e.key === 'r') {
    refresh();
  }
});

window.addEventListener('hashchange', route);

// ---------- Start ----------

try {
  const { signedIn } = await api('/api/status');
  if (!signedIn) {
    document.body.dataset.state = 'signin';
  } else {
    const me = await api('/api/me');
    siteUrl = me.site.url;
    els.account.textContent = `${me.user.name} · ${me.site.name}`;
    els.accountMenuName.textContent = me.user.name;
    els.accountEmail.textContent = me.user.email;
    els.accountEmail.hidden = !me.user.email;
    document.body.dataset.state = 'ready';
    route();
  }
} catch (e) {
  if (!(e instanceof SignedOut)) {
    document.body.dataset.state = 'ready';
    els.detail.innerHTML = `<div class="empty"><p class="error">Jira Jr could not reach Atlassian: ${esc(e.message)}</p></div>`;
  }
}
