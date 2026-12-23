# Conversation filter performance

## Two-filter measurements, 2026-12-23

Local Chromium, 240 conversations per channel, every third conversation needing
a reply and every other conversation unread. Each simulated mailbox response
waits 25 ms. Times are medians of three Playwright runs, including UI interaction
and assertion polling. The first “Odpowiedz” click follows the initial status checks.

| First “Odpowiedz” click | Before | After | Additional mailbox requests |
| --- | --- | --- | --- |
| Allegro | 1690 ms | 1245 ms | 63 → 46 |
| eBay | 1005 ms | 990 ms | 3 → 3 |

The pager stops after the first group that confirms a following page and keeps
unchecked rows for that page. It still checks at most three threads concurrently.
Switching back and forth within the browser cache made no further mailbox requests.

The browser fixture also uses the backend status cache to simulate a reload
with unchanged threads. The next Allegro “Odpowiedz” click took 899 ms and
three list requests. The initial list and active history are fetched separately.
The API tests cover integration with the admin handler.

Each API process keeps up to 5,000 entries for ten minutes, keyed by account
owner and thread ID. Only a scoped hash of the latest author's login and the
message timestamp are needed to infer reply status on a fresh list. Missing or
changed timestamps require another check. Sending a reply invalidates the entry.
No message bodies are stored. A restart or a different API instance can cause
more misses. These measurements do not represent production provider latency.

## Historical baseline with three filters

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
