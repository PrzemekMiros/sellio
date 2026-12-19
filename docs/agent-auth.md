# Agent registration audit: current support and implementation plan

## Assessment (2026-12-05)

The requested check is not just static SEO metadata. Its full pass requires an operational agent identity/credential lifecycle. Repository evidence:

- `src/pages/logowanie.astro`: human signup/login through Supabase.
- `backend/handlers/admin.mts`: validates Supabase sessions, checks ownership and creates connector secrets when connecting a store.
- `backend/handlers/connector.mts`: checks a hashed per-store bearer secret and `X-Sellio-Store-Id`. This is not an OAuth token exchange.
- Marketplace OAuth code acts as a client of Allegro/eBay; it is not a Sellnexo authorization server.
- No agent registration, claim, token exchange or independent revocation service is implemented.

Live baseline: `/auth.md`, `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` all returned HTTP 404 HTML.

## P0: truthful public instructions (implemented locally)

`public/auth.md` describes existing owner-led setup and explicitly declares that automated agent registration is unsupported. The static Node server serves it as `text/markdown; charset=utf-8` with revalidation. It contains placeholders, not credentials. The file is copied by Astro; no DNS or identity-provider changes are required.

Do not publish fabricated OAuth metadata pointing to a login screen or connector token endpoint. The two well-known resources remain absent until their backing protocol exists. This change improves discoverability of the current authentication process but does not satisfy the full Auth.md registration audit.

## P1: implement the actual registration service before publishing metadata

First pin the WorkOS protocol revision and agree the scope of the agent API. The reference retrieved for this audit uses `agent_auth.identity_endpoint`, token exchange and revocation; the scanner's `register_uri` wording differs. Confirm which revision the scanner validates before adding compatibility fields. Do not copy illustrative credentials or example hosts into production.

Recommended implementation sequence:

1. Use a dedicated authorization service or a configured provider supporting the selected protocol. Retain Supabase as the human login mechanism; map verified users to existing organizations. Reusing an existing session validator alone does not provide an OAuth authorization server.
2. Add durable agent identity, claim, grant and credential records, bound to user and organization. Enforce expiry, single-use claim approval, least privilege and revocation. Establish the initial supported API operations; connector tokens must not grant access to admin APIs.
3. Implement agent identity creation and a human claim/consent page. An unclaimed identity receives no access to tenant data. Verify trusted issuer, audience, signature, expiry and replay protection before accepting identity assertions. Do not enable identity types that are not implemented.
4. Implement token exchange and revocation, with rate limits and audit events. Validate audience, scopes, organization and revoked/expired status on every agent API request. Store secrets safely; never expose them in metadata.
5. Add cross-tenant, replay, expired-token, denied-consent and immediate-revocation integration tests. Keep existing human and connector authentication passing.
6. Only then add public JSON metadata routes and update `auth.md` to the actual registration flow. Select a stable resource identifier matching the API and token audience. Publish the real issuer, token/revocation endpoints, supported identities/grants and the matching `agent_auth` fields. Provide a resource-specific well-known path if the resource identifier includes an API path, as required by RFC 9728. Return `application/json`, HTTP 200, without authentication. Link the protected API's 401 `WWW-Authenticate` response to its resource metadata.

Proposed new code areas, not currently implemented: `backend/handlers/agent-identity.mts`, `agent-token.mts`, `agent-revoke.mts`, an authenticated consent UI, persistent agent grant tables, and shared authorization middleware. A production issuer, credential lifecycle and permissions must be established before these routes can be correctly advertised. This is a separate authentication feature, not a way to improve an SEO score by adding empty files.

## P2: deployment verification and regression checks

```powershell
npm run build
# After deploying through the Hostinger workflow described in `docs/hostinger.md`:
npm run verify:auth-doc -- https://sellnexo.pl
curl.exe -i https://sellnexo.pl/auth.md
```

The build checks the document and static server MIME handling. The remote check requires HTTP 200 without redirects, Markdown MIME, and expected content for three User-Agents. Astro dev may serve a different static Markdown MIME type; the production MIME rule is applied by the static Node server. Inspect the deployed artifact, CDN cache, WAF and site password rules if blocked. User-Agent probes do not prove reachability from actual crawler IPs.

After P1 is implemented, verify both JSON discovery documents, every advertised endpoint, owner approval, token issuance, permitted API use, cross-tenant denial and revocation end to end. Then re-run the original AEO audit and record the actual result. Until then, mark this audit unsupported/incomplete rather than claiming a passing score. Run document checks after each deployment and in daily monitoring; no external schedule is provisioned here.

Sources:
- https://github.com/workos/auth.md
- https://raw.githubusercontent.com/workos/auth.md/main/AUTH.md
- https://www.rfc-editor.org/rfc/rfc9728.html
