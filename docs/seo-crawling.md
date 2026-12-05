# Robots and sitemap

## Markdown content negotiation

### P0: deploy the Netlify build

`scripts/build-markdown.mjs` converts built public pages from the sitemap into Markdown using Turndown, GFM tables and LinkeDOM. The generated `netlify/generated/markdown.js` module is bundled into `netlify/edge-functions/markdown.js`; it is ignored by Git and regenerated on every build. The converter keeps headings, text, lists, tables, code and absolute links from `<main>`, excluding navigation, footer, forms, scripts and the illustrative dashboard. Publishing an article updates both representations on the next deployment. Review conversion output when introducing new content components.

`netlify.toml` registers the Edge Function on `/*`. Only exact canonical public paths in the generated map are handled, and only GET/HEAD; private/admin/auth/API routes, assets, unknown paths and other methods pass through unchanged. Noncanonical paths retain their existing redirect behavior. The Edge Function uses the explicit `Accept: text/markdown` preference, honors q=0 and HTML preference weights, and defaults to HTML for missing Accept or wildcards. Equal explicit HTML/Markdown preferences favor HTML.

Expected Markdown response:

```http
HTTP/2 200
Content-Type: text/markdown; charset=utf-8
Content-Language: pl
Vary: Accept
Cache-Control: no-store
```

Both public representations use `Vary: Accept` and `no-store` (also for the Netlify CDN), with no Edge Function cache opt-in. This conservatively prevents cache mixing; it trades HTML response caching for correctness. Assets retain their normal caching. Do not enable representation caching without proving Accept-based separation at the deployed CDN. `x-markdown-tokens` is omitted because no model-specific tokenizer is used; it is optional. This implements the negotiation on Netlify and does not require enabling Cloudflare's product or changing DNS.

Run `npm run build` and deploy through the existing Netlify workflow, including Edge Function bundling. Uploading only `dist` is insufficient. The build runs tests for preferences, q=0, HTML/Markdown alternation, HEAD, public content conversion and excluded routes. Astro dev/preview alone does not run this Edge Function. After a clean checkout, build before importing or testing the function so its generated module exists.

### P1: verify deployed responses

```powershell
npm run verify:markdown -- https://sellnexo.pl
curl.exe -i -H "Accept: text/markdown" https://sellnexo.pl/
curl.exe -i -H "Accept: text/html" https://sellnexo.pl/
```

The remote verifier alternates representations at the same URLs, checks HTTP 200 without redirects, MIME type, Vary and content, tests q=0, probes the homepage with four User-Agents, and covers all sitemap pages. If blocked, inspect Edge Function deployment/logs, redirect rules, CDN cache, site password protection and WAF/bot rules. A User-Agent probe does not establish access from actual crawler IPs. Check from an external network as well when protection is enabled. Re-run the original AEO Markdown Negotiation audit only after these checks pass; local tests do not establish its score.

### P2: monitor regressions

Keep the build tests enabled and run `npm run verify:markdown -- https://sellnexo.pl` after production deployments and in the daily external monitor alongside the existing SEO commands. Alert on nonzero exit status. An external schedule is not provisioned by this change.

References: https://docs.netlify.com/build/edge-functions/api/ ; https://docs.netlify.com/build/edge-functions/declarations/ ; https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/

## HTTP Link discovery (RFC 8288)

P0: `netlify.toml` adds this response header on the static homepage `/`:

```http
Link: </docs/>; rel="service-doc"; type="text/html"
```

The target is the existing public integration documentation in `src/pages/docs.astro`. The trailing slash avoids the production redirect from `/docs`. `service-doc` is registered by IANA for human-readable service documentation. RFC 9727's `api-catalog` is optional here: do not advertise a nonexistent catalog or imply that authenticated admin APIs are public.

`npm run build` also runs `scripts/verify-discovery.mjs`, checking the Netlify rule and built documentation. Netlify applies this header at deployment; Astro dev/preview does not emulate Netlify response headers.

P1: after deploying, run:

```powershell
npm run verify:discovery -- https://sellnexo.pl
curl.exe -sS -D - -o NUL https://sellnexo.pl/
curl.exe -sS -D - -o NUL https://sellnexo.pl/docs/
```

The verifier requires HTTP 200 without redirects, HTML MIME types, the expected homepage Link value, and recognizable documentation content. It repeats anonymous requests for a diagnostic agent, Googlebot, bingbot and OAI-SearchBot. CDN-added Link values are permitted. These User-Agent checks do not prove access from actual crawler IPs. If verification fails, inspect the published Netlify headers, redirects, CDN cache, site password protection and WAF rules; preserve authentication on private API routes. Re-run the original AEO Link headers scan after the public check passes; its score cannot be confirmed locally.

P2: run `verify:discovery` after every deployment and in the same daily monitor as `verify:seo`, alerting on nonzero exit status. This repository provides build guards and verification commands; it does not provision an external scheduler.

Baseline on 2026-12-05: production homepage returned HTTP 200 HTML with no Link header. Local configuration is awaiting deployment.

References: https://www.rfc-editor.org/rfc/rfc8288.html ; https://www.rfc-editor.org/rfc/rfc9727.html ; https://www.iana.org/assignments/link-relations/ ; https://docs.netlify.com/manage/routing/headers/

Canonical origin: `https://sellnexo.pl`, configured as `site` in `astro.config.mjs`.

## P0: publish these changes

- `public/robots.txt` is copied to `/robots.txt`. The wildcard group and explicit AI groups allow public pages and exclude `/admin`, `/logowanie`, `/api/` and `/.netlify/`. Each named group repeats the exclusions because wildcard rules are not inherited. The file references the canonical sitemap.
- `src/pages/sitemap.xml.ts` produces `/sitemap.xml` during each build. It discovers static public Astro pages and uses the same Markdown guide list as the article routes. Adding or removing an article updates the sitemap on the next build/deployment. Private, authentication and explicit noindex routes are excluded. `/integracja-allegro` retains its existing noindex and is intentionally omitted; crawlers may still fetch it to read that directive.
- `netlify.toml` sets text/plain and application/xml UTF-8 MIME types and short cache lifetimes. Both resources are static files, outside application authentication.
- `lastmod`, priority and changefreq are omitted rather than inventing modification dates or crawl promises.

Run `npm run build`. The build includes `scripts/verify-seo.mjs`: it fails when the artifacts are missing, malformed, contain duplicate/private URLs, or do not match the public built pages. Deploy the resulting `dist` through the existing Netlify workflow.

Robots rules control crawling, not authorization or guaranteed de-indexing. Keep authentication in place. Do not treat this file as protection for private data.

## P1: verify after deployment

```powershell
npm run verify:seo -- https://sellnexo.pl
curl.exe -i https://sellnexo.pl/robots.txt
curl.exe -i https://sellnexo.pl/sitemap.xml
```

The remote verifier uses anonymous GET requests with redirects disabled. It checks status, MIME type and content for a diagnostic agent, Googlebot, bingbot and all five named AI crawlers, then checks every sitemap URL for HTTP 200 and indexing restrictions. Google-Extended is validated as a robots token, not probed as a separate HTTP crawler identity. This is a useful access check, not proof that requests from real crawler IP ranges bypass every WAF rule. Repeat from an external network if protection is enabled.

Expected: robots.txt HTTP 200, `text/plain`; sitemap.xml HTTP 200, `application/xml`; no redirects, login page, HTML fallback or WAF challenge. The sitemap URLs must use the HTTPS apex domain and the site's trailing-slash convention (except `/`). If the check fails, inspect Netlify deployment output, domain redirects, CDN caches, site password protection and WAF/bot rules. Do not disable application authentication to fix access to these two static resources.

Re-run the same AEO audit after the deployment passes the HTTP checks. Submit `https://sellnexo.pl/sitemap.xml` in the site's Search Console account. A local build or valid XML does not confirm the remote AEO score, crawling or indexing.

## P2: monitor regressions

Keep the build verifier enabled. Run the remote verifier after each production deployment and from a daily scheduled monitor, alerting on a nonzero exit code. The repository includes the command but does not provision an external monitoring service or schedule.

If the domain or excluded routes change, update robots.txt, Astro site, the verifier and the exclusion expression in the sitemap generator together. Check the rendered canonical links too.

References: https://www.rfc-editor.org/rfc/rfc9309.html ; https://www.sitemaps.org/protocol.html ; https://docs.astro.build/en/guides/endpoints/ ; https://docs.netlify.com/manage/routing/headers/

## Explicit AI crawler policy

### P0: publish public/robots.txt

The existing wildcard policy allowed crawling of public pages. The explicit groups preserve that policy, including training access; this change does not introduce a training opt-out.

| Token | Purpose | Public pages | Excluded paths |
| --- | --- | --- | --- |
| OAI-SearchBot | OpenAI search | Allow | /admin, /logowanie, /api/, /.netlify/ |
| Claude-SearchBot | Anthropic search | Allow | Same exclusions |
| PerplexityBot | Perplexity search | Allow | Same exclusions |
| GPTBot | OpenAI model development/training | Allow | Same exclusions |
| ClaudeBot | Anthropic model development/training | Allow | Same exclusions |
| Google-Extended | Google usage control, including training and grounding in Gemini products | Allow | Same exclusions |

Google-Extended is not a separate HTTP User-Agent. Its controls do not determine inclusion/ranking in Google Search, but can affect grounding in Gemini products. Do not equate it with a training-only control. If a training opt-out is later chosen, revise the named groups and policy tests together, considering the Gemini tradeoff separately.

RFC 9309 uses the matching named group instead of the wildcard fallback. A named group containing only `Allow: /` would drop the private-path exclusions, so each group repeats the complete policy. Robots rules do not replace authentication or guarantee that a bot will cite the website.

### P1: verify after deployment

Run `npm run build`, deploy through Netlify, then run:

```powershell
npm run verify:seo -- https://sellnexo.pl
curl.exe -i -A "OAI-SearchBot" https://sellnexo.pl/robots.txt
curl.exe -i -A "Claude-SearchBot" https://sellnexo.pl/robots.txt
curl.exe -i -A "PerplexityBot" https://sellnexo.pl/robots.txt
```

Expected: HTTP 200, text/plain, no redirect/authentication/challenge, six explicit named entries with the documented rules and the sitemap reference. The verifier checks each group independently, not merely the presence of rule strings somewhere in the file. Baseline on 2026-12-05: production /robots.txt returned 404 text/html; local changes still require deployment. If the check fails, inspect the published artifact, CDN cache, redirects, password protection and WAF rules. Verify real crawlers against provider-published identity guidance and server logs; a spoofed User-Agent alone does not establish access from crawler IPs. Re-run the original AEO check after live HTTP verification succeeds.

### P2: guard against regressions

The build checks the policy with `scripts/lib/robots-policy.mjs` and runs `tests/robots-policy.test.mjs`, including missing-group, missing-exclusion and accidental full-block cases. Keep `verify:seo` in post-deployment checks and a daily external monitor. The repository provides the command but does not provision that schedule.

Sources:
- https://www.rfc-editor.org/rfc/rfc9309.html#section-2.2.1
- https://developers.openai.com/api/docs/bots
- https://privacy.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
- https://docs.perplexity.ai/docs/resources/perplexity-crawlers
- https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers#google-extended

## Content Signals usage preferences

P0: `public/robots.txt` declares the following in the wildcard group and all six explicit AI groups:

```text
Content-Signal: ai-train=yes, search=yes, ai-input=yes
```

This makes the previously maintained open public-content policy explicit: training/fine-tuning (`ai-train`), search indexing/results (`search`), and input to AI answers such as retrieval and grounding (`ai-input`). Search alone does not include AI-generated summaries. The audit's `ai-train=no, ai-input=no` example is not used because it would change the current policy. Existing Disallow rules for admin, login and API paths remain in every group. Usage preferences do not remove those crawl exclusions or application authentication.

Content Signals is an extension/convention published by Cloudflare, not a required directive in RFC 9309 or a guarantee of adoption by all crawlers. Do not equate this syntax with a finalized IETF standard; AI preference drafts may use other syntax. No Cloudflare account, managed-robots feature or DNS change is required to serve this text on Netlify.

P1: build and deploy through the existing Netlify workflow, then run:

```powershell
npm run verify:seo -- https://sellnexo.pl
curl.exe -i -A "OAI-SearchBot" https://sellnexo.pl/robots.txt
```

Expected: HTTP 200 without redirects, `Content-Type: text/plain`, all three valid yes/no values in every group, and the existing sitemap and crawl exclusions. The local and remote verifier now checks the signals per group and rejects missing, duplicate, contradictory or invalid values. If an edge service later prepends managed rules, review the final public response for conflicting policies. Inspect CDN caches, WAF rules and authentication if the response fails; check actual crawler requests in logs because User-Agent probes do not prove access from provider IPs. Re-run the same AEO Content Signals scan after the public check passes; its score is not verified by a local build.

P2: existing build tests now cover missing signals, incomplete declarations, changed policy values, conflicting duplicates and invalid values. Keep `verify:seo` in post-deployment checks and a daily external monitor. No external monitoring schedule is provisioned here.

Sources: https://contentsignals.org/ ; https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/
