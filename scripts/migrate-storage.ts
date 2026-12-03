import { getStore } from '@netlify/blobs';
import { DatabaseStore, databaseRequest } from '../netlify/lib/database-store.ts';
import { namespaces, migrationAction, canonical } from './lib/storage-migration.ts';

// Run with writes paused on BOTH backends, including connector events and schedules.
// No source mutation. No product import. Counts only: never print tokens or payloads.
async function main() {
  const args = new Set(process.argv.slice(2));
  if ([...args].some(arg => !['--apply', '--verify', '--writes-paused'].includes(arg)) || (args.has('--apply') && args.has('--verify'))) throw new Error('Use --apply OR --verify, or no arguments for a dry run.');
  const apply = args.has('--apply'), verify = args.has('--verify');
  if ((apply || verify) && !args.has('--writes-paused')) throw new Error('Pause production writes first, then pass --writes-paused.');
  const siteID = process.env.NETLIFY_SITE_ID, token = process.env.NETLIFY_AUTH_TOKEN;
  if (!siteID || !token) throw new Error('Set NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN in the process environment.');
  const registeredStores = new Set<string>();
  let after = '';
  for (;;) {
    const params = new URLSearchParams({ select: 'id,external_id', order: 'id.asc', limit: '500', ...(after ? { id: `gt.${after}` } : {}) });
    const rows = await (await databaseRequest(`stores?${params}`)).json() as Array<{ id: string; external_id: string | null }>;
    if (!rows.length) break;
    rows.forEach(row => { if (row.external_id) registeredStores.add(row.external_id); });
    after = rows[rows.length - 1].id;
  }
  for (const namespace of namespaces) {
    const source = getStore({ name: namespace, siteID, token, consistency: 'strong' });
    const target = new DatabaseStore(namespace);
    const counts = { eligible: 0, copied: 0, verified: 0, skipped: 0 };
    for await (const page of source.list({ paginate: true })) {
      for (const entry of page.blobs) {
        // Avoid downloading large product payloads that are explicitly excluded.
        if (namespace === 'sellio-connector' && /^(product|product-override|allegro-draft):/.test(entry.key)) { counts.skipped++; continue; }
        const row = await source.getWithMetadata(entry.key, { type: 'json' });
        if (!row) throw new Error('Source changed during migration; keep writes paused and retry.');
        const action = migrationAction(namespace, entry.key, row.data, registeredStores);
        if ('skip' in action) { counts.skipped++; continue; }
        counts.eligible++;
        if (apply) {
          const result = await target.setJSON(entry.key, action.data, { onlyIfNew: true });
          if (result.modified) counts.copied++;
        }
        if (apply || verify) {
          const saved = await target.get(entry.key, { type: 'json' });
          if (canonical(saved) !== canonical(action.data)) throw new Error('Target missing or different from source; migration stopped without overwriting existing data.');
          counts.verified++;
        }
      }
    }
    // The target must be fresh. Do not silently carry excluded records from an older migration.
    if ((apply || verify) && namespace === 'sellio-connector') {
      for (const prefix of ['product:', 'product-override:', 'allegro-draft:']) {
        if ((await target.list({ prefix })).blobs.length) throw new Error('Target contains excluded product records. Do not switch production.');
      }
      for (const entry of (await target.list({ prefix: 'store:' })).blobs) {
        if (!registeredStores.has(entry.key.slice(6))) throw new Error('Target contains a removed connection. Do not switch production.');
      }
    }
    console.log(JSON.stringify({ namespace, mode: apply ? 'apply' : verify ? 'verify' : 'dry-run', ...counts }));
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message : 'Storage migration failed.'); process.exitCode = 1; });
