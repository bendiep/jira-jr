import { VIEWS, filterByStatus, parseQuery } from './query.js';

// The hash holds the whole screen state, e.g. #view=mine&issue=ABC-1 or #q=login+bug&issue=ABC-1.
export function parseHash(hash) {
  const p = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  return { view: p.get('view'), q: p.get('q'), issue: p.get('issue'), status: p.get('status') };
}

export function buildHash(current, next) {
  const s = { ...current, ...next };
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  else p.set('view', VIEWS[s.view] ? s.view : 'mine');
  if (s.issue) p.set('issue', s.issue);
  if (s.status) p.set('status', s.status);
  return `#${p}`;
}

// The list pane only reloads when listKey changes, so opening a ticket keeps the list as it is.
export function listFor({ view, q, status }) {
  const activeView = q ? null : VIEWS[view] ? view : 'mine';
  const activeStatus = status || null;
  const statusSource = q ? `q:${q}` : `view:${activeView}`;
  const baseJql = q ? parseQuery(q)?.jql ?? VIEWS.mine.jql : VIEWS[activeView].jql;
  return {
    activeView,
    activeStatus,
    statusSource,
    listKey: `${statusSource}|status:${activeStatus ?? ''}`,
    jql: filterByStatus(baseJql, activeStatus),
  };
}
