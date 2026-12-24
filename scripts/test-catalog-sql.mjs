// Usage: node scripts/test-catalog-sql.mjs <path-to-pglite-module>
// Installs nothing in the project and never connects to a remote database.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec('create role anon; create role authenticated; create role service_role; create table public.stores(external_id text, provider text);');
  for (const file of ['supabase/migrations/20261203190000_app_records.sql',
    'supabase/migrations/20261212220000_catalog_pagination.sql',
    'supabase/migrations/20261220050000_catalog_empty_filters.sql',
    'supabase/migrations/20261223170000_catalog_quality.sql',
    'tests/catalog-pagination.sql']) {
    await db.exec(readFileSync(file, 'utf8'));
  }
  console.log('SQL catalog regression checks passed');
} finally { await db.close(); }
