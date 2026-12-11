/** "12s ago" / "5m ago" / "3h ago" / absolute date for old timestamps. */
export function formatSeen(iso, now = Date.now()) {
  if (!iso) return 'never';
  const delta = Math.round((now - Date.parse(iso)) / 1000);
  if (delta < 0) return 'just now';
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  return new Date(iso).toLocaleString();
}
