// How long ago the list was searched, e.g. "just now", "5 min ago", "3 h ago", "2 d ago".
export function listAge(loadedAt, now = Date.now()) {
  const mins = Math.floor((now - loadedAt) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`;
  return `${Math.floor(mins / 1440)} d ago`;
}
