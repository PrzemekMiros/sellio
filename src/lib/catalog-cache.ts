// Private, short-lived memory cache. No product data is persisted in browser storage.
import { authenticatedFetch, accessToken, isLocalPreview } from './auth';
let owner = '';
let generation = 0;
let latestPage = '';
const entries = new Map<string, { expires: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();
export function invalidateCatalogCache() { entries.clear(); pending.clear(); latestPage = ''; generation++; }
if (typeof window !== 'undefined') {
  window.addEventListener('catalog:invalidate', invalidateCatalogCache);
  window.addEventListener('storage', invalidateCatalogCache);
  window.addEventListener('pagehide', invalidateCatalogCache);
}
export async function cachedCatalogJSON<T>(url: string, ttl = 30_000): Promise<T> {
  const identity = isLocalPreview() ? 'preview' : await accessToken();
  if (owner !== identity) { invalidateCatalogCache(); owner = identity; }
  const isRegistry = url === '/v1/admin/integrations/stores';
  if (!isRegistry) latestPage = url;
  const cached = entries.get(url);
  if (cached && cached.expires > Date.now()) return cached.value as T;
  if (pending.has(url)) return pending.get(url) as Promise<T>;
  const revision = generation;
  const task = (async () => {
  const response = await authenticatedFetch(url);
  const value = await response.json();
  if (!response.ok) throw new Error(value?.error || 'Nie udało się pobrać katalogu.');
  if (revision === generation && owner === identity && (isRegistry || latestPage === url)) {
    // Keep connection registry and only the most recently requested catalog page.
    if (!isRegistry) for (const key of entries.keys()) if (key !== '/v1/admin/integrations/stores' && key !== url) entries.delete(key);
    entries.set(url, { expires: Date.now() + ttl, value });
  }
  return value;
  })();
  pending.set(url, task);
  try { return await task; } finally { if (pending.get(url) === task) pending.delete(url); }
}
