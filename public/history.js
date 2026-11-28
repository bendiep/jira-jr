import { parseQuery } from './query.js';

export const HISTORY_LIMIT = 50;

export function normalizeHistory(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry) => typeof entry?.query === 'string' && entry.query.trim() && Number.isFinite(entry.lastRun))
    .slice(0, HISTORY_LIMIT);
}

// Re-running a query moves it to the top instead of adding a duplicate.
export function addToHistory(history, query, lastRun = Date.now()) {
  const q = query.trim();
  if (!q) return history;
  return [{ query: q, lastRun }, ...history.filter((entry) => entry.query !== q)].slice(0, HISTORY_LIMIT);
}

export function removeFromHistory(history, query) {
  return history.filter((entry) => entry.query !== query);
}

export function queryKind(query) {
  const parsed = parseQuery(query);
  if (!parsed) return '';
  if (parsed.key) return 'Ticket';
  return parsed.jql === query.trim() ? 'JQL' : 'Words';
}
