# Poppy public website discovery

## P0: publish the current website capability

`public/.well-known/poppy.json` is copied into `dist/.well-known/poppy.json` by Astro:

```json
{
  "protocol_version": "0.1",
  "organization": {
    "name": "Sellnexo",
    "domain": "sellnexo.pl"
  },
  "web": {}
}
```

This declares the public website only. It does not advertise an agent, an API, authenticated browser sessions, or an OAuth issuer. Sellnexo's existing Supabase login and connector tokens are not a Poppy session implementation. The supplied audit explicitly permits website-only `web: {}` without `auth`, so OAuth discovery is not required for this declaration.

Version caveat (2026-12-05): the supplied audit requires `protocol_version: "0.1"`, whereas https://personalagentprotocol.org/ now announces 1.0 with updated discovery examples. This file is intentionally pinned to the requested 0.1 audit contract; it does not claim current 1.0 compatibility. Confirm the scanner's supported version before upgrading the document and verifier together.

`netlify.toml` sets `application/json; charset=utf-8`, a five-minute cache lifetime and `nosniff`. The Markdown Edge Function passes this path through unchanged. No authentication is required. Deploy through the existing Netlify workflow after `npm run build`; the build validates the source, copied artifact, website-only scope, canonical domain and MIME rule.

## P1: verify public deployment

```powershell
npm run verify:poppy -- https://sellnexo.pl
curl.exe -i https://sellnexo.pl/.well-known/poppy.json
```

Expected: HTTP 200, JSON MIME, the declared organization domain equal to the requested hostname (ignoring leading www), and the exact supported structure. The remote verifier probes three User-Agents without cookies. It requires direct HTTP 200, which is stricter than the audit's allowance for HTTPS redirects: it follows no redirects and cannot downgrade to HTTP. Use the canonical HTTPS origin; HTTP is allowed only for localhost diagnostics. Local checks validate the canonical domain rather than requiring it to equal localhost.

If the resource returns 404, inspect whether the deployment includes the `.well-known` directory. For redirects or authentication/challenges, inspect Netlify rules, site password protection, CDN caches and WAF/bot rules. A User-Agent probe does not establish access from actual crawler IPs. Check production logs where needed. Re-run the original Poppy AEO scan after live checks pass and record the actual score; local validation does not establish that result or runtime session support.

## P2: monitor and expand deliberately

Run `verify:poppy` after every production deployment and from the daily external monitor, alerting on nonzero exit status. The command and build guard are included; an external schedule is not provisioned.

Before adding agent/API/session capabilities, implement the actual authorization flow and pin a protocol revision. Under the supplied 0.1 contract, `auth.issuer` must exactly equal the RFC 8414 issuer, metadata must bind the organization through `poppy_domains`, and token/revocation plus applicable authorization/device endpoints must work. Under the published 1.0 protocol, review the changed discovery requirements instead of copying the older schema. Test registration/consent, permissions, token expiry and revocation separately from this discovery check. See `docs/agent-auth.md` for current authentication limitations.

Source: https://personalagentprotocol.org/
