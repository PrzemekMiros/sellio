# Conversation filter performance

Local Chromium fixture: 240 Allegro conversations, one in three requiring a reply,
25 ms delay per API response, same filter sequence and initial status check.
Measurements include Playwright interaction and rendering time, not production latency.

| Change | Before | After | Result |
| --- | --- | --- | --- |
| Shared 60-second cache, saved filtered pages, counting only on request, up to 3 concurrent status checks | First reply filter 3387 ms; repeat 3408 ms | First 1739 ms; repeat 308 ms | Kept |
| Request count over initial load and six filter changes | 240 | 84 | 65% fewer requests |
| Subsequent switches using cached pages | Repeated API calls | 0 requests, 286–429 ms | Kept |

The cache is per mounted mailbox, kept only in memory, and limited to 300 request
entries. Concurrent identical reads share a promise. Failed reads are retryable.
Refreshing or successfully sending a message invalidates cached lists and filtered
pages; navigating after 60 seconds expires the cache. Message history remains fresh.
No cache records are written to the database or browser storage.

Filter changes cancel obsolete scans between requests and ignore their late results.
Full filtered pages still contain up to 20 matches (25 for live eBay), including
matches on later provider pages. Rare matches may require a longer first scan.
The total page count is fetched only with “Policz wszystkie strony”, or learned
when reaching the end. Provider-supplied totals are used directly.

Validation:

- `npx playwright test --config playwright.message-filters.config.ts`
- `node --experimental-strip-types --test tests/message-list-cache.test.ts tests/filtered-message-pages.test.ts`
- `npm run check`

Browser cases cover cached switching, refresh, expiration, interrupted scans,
pagination, drafts, retry after failures, and sending replies on Allegro and eBay.
