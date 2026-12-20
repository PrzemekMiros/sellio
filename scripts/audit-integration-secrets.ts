/** Run with server env loaded. Default is a count-only report; --apply encrypts legacy records using CAS. */
import { databaseRequest, DatabaseStore } from '../backend/lib/database-store.ts';
import { openIntegration } from '../backend/lib/integration-secrets.ts';
const apply = process.argv.includes('--apply');
const store = new DatabaseStore('sellio-connector');
let after = '', legacy = 0, migrated = 0, conflicts = 0;
for (;;) {
  const query = new URLSearchParams({ namespace: 'eq.sellio-connector', record_key: 'like.store:*', select: 'record_key,payload,version', order: 'record_key', limit: '100' });
  if (after) query.set('and', `(record_key.gt.${after})`);
  const rows = await (await databaseRequest(`app_records?${query}`)).json();
  for (const row of rows) {
    const metadata = row.payload?.metadata;
    if (!metadata?.catalog_token && !metadata?.api_token) continue;
    legacy++;
    if (apply) {
      const saved = await store.setJSON(row.record_key, openIntegration('sellio-connector', row.record_key, row.payload), { onlyIfMatch: String(row.version) });
      if (saved.modified) migrated++; else conflicts++;
    }
  }
  if (rows.length < 100) break;
  after = rows.at(-1).record_key;
}
console.log(JSON.stringify({ mode: apply ? 'encrypt' : 'report', legacy, migrated, conflicts }));
console.log(JSON.stringify({ orphanReport: await (await databaseRequest('rpc/audit_orphan_records', { method: 'POST', body: '{}' })).json() }));
if (conflicts) process.exitCode = 1;
