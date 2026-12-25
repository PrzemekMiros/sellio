/** Server-only storage. Route handlers retain responsibility for user/organization authorization. */
import { openIntegration, sealIntegration } from './integration-secrets.ts';
export type WriteOptions = { onlyIfNew?: boolean; onlyIfMatch?: string };
export type RecordPage = { blobs: Array<{ key: string }> };

export async function databaseRequest(path: string, init: RequestInit = {}, fetcher: typeof fetch = fetch) {
  const base = (process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !secret) throw new Error('Brakuje serwerowej konfiguracji Supabase dla magazynu danych.');
  const headers = new Headers(init.headers);
  headers.set('apikey', secret);
  // Supabase's new secret keys are API keys, not JWT bearer tokens.
  if (!secret.startsWith('sb_secret_')) headers.set('Authorization', `Bearer ${secret}`);
  headers.set('Content-Type', 'application/json');
  const response = await fetcher(`${base}/rest/v1/${path}`, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const conflicts = ['idempotency_key_conflict', 'operation_in_progress_conflict', 'ambiguous_organization', 'publication_changed',
      'inventory_version_conflict', 'subiekt_stock_conflict_pending', 'subiekt_stock_conflict_stale', 'inventory_source_protected', 'inventory_access_denied', 'invalid_stock'];
    if (conflicts.includes(body?.message)) throw Object.assign(new Error('Operation conflict'), { code: body.message });
    throw new Error(`Magazyn Supabase: HTTP ${response.status}. Sprawdź migrację bazy i konfigurację serwera.`);
  }
  return response;
}

export class DatabaseStore {
  name: string;
  fetcher: typeof fetch;
  constructor(name: string, fetcher: typeof fetch = fetch) { this.name = name; this.fetcher = fetcher; }
  private query(params: Record<string, string>) {
    return `app_records?${new URLSearchParams({ namespace: `eq.${this.name}`, ...params })}`;
  }
  async getWithMetadata(key: string, _options?: { type?: string }) {
    const response = await databaseRequest(this.query({ record_key: `eq.${key}`, select: 'payload,version', limit: '1' }), {}, this.fetcher);
    const rows = await response.json() as Array<{ payload: any; version: string }>;
    return rows[0] ? { data: openIntegration(this.name, key, rows[0].payload), etag: rows[0].version, metadata: {} } : null;
  }
  async get(key: string, options?: { type?: string }) {
    const row = await this.getWithMetadata(key);
    if (!row) return null;
    return options?.type === 'json' ? row.data : JSON.stringify(row.data);
  }
  async getMany(keys: string[]): Promise<Map<string, any>> {
    const result = new Map<string, any>();
    const unique = [...new Set(keys)];
    // At most four 50-key requests at once; a large catalog must not fan out
    // thousands of independent HTTP calls or monopolize the database pool.
    for (let start = 0; start < unique.length; start += 200) {
      await Promise.all([0, 50, 100, 150].map(async step => {
      const batch = unique.slice(start + step, Math.min(start + step + 50, unique.length));
      if (!batch.length) return;
      let offset = 0;
      for (;;) {
        const response = await databaseRequest(this.query({
          record_key: `in.(${batch.map(key => JSON.stringify(key)).join(',')})`,
          select: 'record_key,payload', order: 'record_key.asc', limit: '50', offset: String(offset),
        }), {}, this.fetcher);
        const rows = await response.json() as Array<{ record_key: string; payload: any }>;
        if (!Array.isArray(rows)) throw new Error('Magazyn Supabase zwrócił nieprawidłową listę rekordów.');
        if (!rows.length) break;
        for (const row of rows) result.set(row.record_key, openIntegration(this.name, row.record_key, row.payload));
        offset += rows.length;
        if (offset >= batch.length) break;
      }
      }));
    }
    return result;
  }
  async setJSON(key: string, value: unknown, options: WriteOptions = {}) {
    if (options.onlyIfNew && options.onlyIfMatch) throw new Error('Sprzeczne warunki zapisu.');
    const response = await databaseRequest('rpc/write_app_record', {
      method: 'POST', body: JSON.stringify({ p_namespace: this.name, p_key: key, p_payload: sealIntegration(this.name, key, value),
        p_only_if_new: options.onlyIfNew ?? false, p_expected_version: options.onlyIfMatch ?? null }),
    }, this.fetcher);
    return await response.json() as { modified: boolean; etag?: string };
  }
  async delete(key: string) {
    await databaseRequest(this.query({ record_key: `eq.${key}` }), { method: 'DELETE' }, this.fetcher);
  }
  private async *pages(prefix: string): AsyncGenerator<RecordPage> {
    let after = '';
    for (;;) {
      const response = await databaseRequest('rpc/list_app_records', { method: 'POST', body: JSON.stringify({
        p_namespace: this.name, p_prefix: prefix, p_after: after, p_limit: 500,
      }) }, this.fetcher);
      const rows = await response.json() as Array<{ record_key: string }>;
      if (!rows.length) return;
      yield { blobs: rows.map(row => ({ key: row.record_key })) };
      after = rows[rows.length - 1].record_key;
      // Do not stop at a short page: PostgREST may enforce a smaller row cap.
    }
  }
  list(options: { prefix?: string; paginate: true }): AsyncIterable<RecordPage>;
  list(options?: { prefix?: string; paginate?: false }): Promise<RecordPage>;
  list(options: { prefix?: string; paginate?: boolean } = {}): AsyncIterable<RecordPage> | Promise<RecordPage> {
    const pages = this.pages(options.prefix || '');
    if (options.paginate) return pages;
    return (async () => { const blobs: RecordPage['blobs'] = []; for await (const page of pages) blobs.push(...page.blobs); return { blobs }; })();
  }
}
