/** Session-only preferences, isolated by route and demo/admin mode. No product edits. */
const key = (name: string) => `sellnexo:table:${location.pathname.replace(/\/$/, '')}:${name}`;
export function readTablePreference<T>(name: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key(name));
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    return typeof value === typeof fallback ? value : fallback;
  } catch { return fallback; }
}
export function writeTablePreference(name: string, value: unknown) {
  try { sessionStorage.setItem(key(name), JSON.stringify(value)); } catch { /* Optional browser storage. */ }
}
