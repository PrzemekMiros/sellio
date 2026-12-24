# Catalog pagination rollout

1. Apply the catalog migrations in order before deploying the application. Review index creation on large databases during a maintenance window.
   - `supabase/migrations/20261212220000_catalog_pagination.sql`
   - `supabase/migrations/20261220050000_catalog_empty_filters.sql`
   - `supabase/migrations/20261223170000_catalog_quality.sql` adds dashboard counts and the issue predicate. Reapplying the original pagination migration overwrites this predicate. Verify that `select public.catalog_matches('{"sku":"present"}', '{"issue":"sku"}')` returns `false` and that the same call with an empty product returns `true`.
2. Deploy the frontend and Node API together. The catalog uses the new service-role-only RPC; the API validates access to every requested store. Without the migration, the endpoint returns 503 (it does not fall back to an unbounded fetch).
3. Check two pages, search, numeric sorting, advanced filters, editor save and reopen against real account data. Check query plans and API timings on the production-sized catalog before claiming latency improvements.

The list defaults to 50 records and the API caps responses at 50. Product overrides are joined in one RPC; descriptions, full images and variants are fetched when needed by the editor or AI generation. The old per-store list endpoints remain unchanged for other screens.

Connection metadata is cached for 60 seconds and the last catalog page for 30 seconds in browser memory, scoped to the current access token. Identical concurrent reads are coalesced. Mutations invalidate before and after the request; storage changes and page exit also clear the cache. This cache does not write to persistent storage.

Local verification: `npm run check`, `npm run build`, the catalog Playwright spec, catalog API tests, and `scripts/test-catalog-sql.mjs` with PGlite. SQL tests run in an isolated database, not production. Existing `(namespace, record_key)` primary key supports exact lookups; the migration adds catalog-store, name, SKU and updated-at indexes. Index usefulness for merged, substring searches must be checked using real query plans; these indexes do not guarantee index-only search.

Rollback: roll back application deployment first; leave the additive SQL migration in place until no application version uses the RPCs.
