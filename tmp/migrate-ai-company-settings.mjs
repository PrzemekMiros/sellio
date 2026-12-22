// backend/lib/integration-secrets.ts
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
var fields = ["catalog_token", "api_token"];
function key() {
  const value = Buffer.from(process.env.SELLIO_INTEGRATION_ENCRYPTION_KEY || "", "base64");
  if (value.length !== 32) throw new Error("Integration encryption key is not configured");
  return value;
}
function sealIntegration(namespace, recordKey, value) {
  if (namespace !== "sellio-connector" || !recordKey.startsWith("store:") || !value?.metadata) return value;
  const metadata = { ...value.metadata }, secrets = {};
  for (const field of fields) if (typeof metadata[field] === "string" && metadata[field]) {
    secrets[field] = metadata[field];
    delete metadata[field];
  }
  if (!Object.keys(secrets).length) return value;
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(recordKey));
  const body = Buffer.concat([cipher.update(JSON.stringify(secrets), "utf8"), cipher.final()]);
  metadata.sealed_credentials = Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  return { ...value, metadata };
}
function openIntegration(namespace, recordKey, value) {
  if (namespace !== "sellio-connector" || !recordKey.startsWith("store:") || !value?.metadata?.sealed_credentials) return value;
  const data = Buffer.from(value.metadata.sealed_credentials, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(recordKey));
  decipher.setAuthTag(data.subarray(12, 28));
  const secrets = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
  return { ...value, metadata: { ...value.metadata, ...secrets } };
}

// backend/lib/database-store.ts
async function databaseRequest(path, init = {}, fetcher = fetch) {
  const base = (process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !secret) throw new Error("Brakuje serwerowej konfiguracji Supabase dla magazynu danych.");
  const headers = new Headers(init.headers);
  headers.set("apikey", secret);
  if (!secret.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${secret}`);
  headers.set("Content-Type", "application/json");
  const response = await fetcher(`${base}/rest/v1/${path}`, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(3e4) });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const conflicts = ["idempotency_key_conflict", "operation_in_progress_conflict", "ambiguous_organization", "publication_changed"];
    if (conflicts.includes(body?.message)) throw Object.assign(new Error("Operation conflict"), { code: body.message });
    throw new Error(`Magazyn Supabase: HTTP ${response.status}. Sprawd\u017A migracj\u0119 bazy i konfiguracj\u0119 serwera.`);
  }
  return response;
}
var DatabaseStore = class {
  name;
  fetcher;
  constructor(name, fetcher = fetch) {
    this.name = name;
    this.fetcher = fetcher;
  }
  query(params) {
    return `app_records?${new URLSearchParams({ namespace: `eq.${this.name}`, ...params })}`;
  }
  async getWithMetadata(key2, _options) {
    const response = await databaseRequest(this.query({ record_key: `eq.${key2}`, select: "payload,version", limit: "1" }), {}, this.fetcher);
    const rows = await response.json();
    return rows[0] ? { data: openIntegration(this.name, key2, rows[0].payload), etag: rows[0].version, metadata: {} } : null;
  }
  async get(key2, options) {
    const row = await this.getWithMetadata(key2);
    if (!row) return null;
    return options?.type === "json" ? row.data : JSON.stringify(row.data);
  }
  async getMany(keys) {
    const result = /* @__PURE__ */ new Map();
    const unique = [...new Set(keys)];
    for (let start = 0; start < unique.length; start += 200) {
      await Promise.all([0, 50, 100, 150].map(async (step) => {
        const batch = unique.slice(start + step, Math.min(start + step + 50, unique.length));
        if (!batch.length) return;
        let offset = 0;
        for (; ; ) {
          const response = await databaseRequest(this.query({
            record_key: `in.(${batch.map((key2) => JSON.stringify(key2)).join(",")})`,
            select: "record_key,payload",
            order: "record_key.asc",
            limit: "50",
            offset: String(offset)
          }), {}, this.fetcher);
          const rows = await response.json();
          if (!Array.isArray(rows)) throw new Error("Magazyn Supabase zwr\xF3ci\u0142 nieprawid\u0142ow\u0105 list\u0119 rekord\xF3w.");
          if (!rows.length) break;
          for (const row of rows) result.set(row.record_key, openIntegration(this.name, row.record_key, row.payload));
          offset += rows.length;
          if (offset >= batch.length) break;
        }
      }));
    }
    return result;
  }
  async setJSON(key2, value, options = {}) {
    if (options.onlyIfNew && options.onlyIfMatch) throw new Error("Sprzeczne warunki zapisu.");
    const response = await databaseRequest("rpc/write_app_record", {
      method: "POST",
      body: JSON.stringify({
        p_namespace: this.name,
        p_key: key2,
        p_payload: sealIntegration(this.name, key2, value),
        p_only_if_new: options.onlyIfNew ?? false,
        p_expected_version: options.onlyIfMatch ?? null
      })
    }, this.fetcher);
    return await response.json();
  }
  async delete(key2) {
    await databaseRequest(this.query({ record_key: `eq.${key2}` }), { method: "DELETE" }, this.fetcher);
  }
  async *pages(prefix) {
    let after = "";
    for (; ; ) {
      const response = await databaseRequest("rpc/list_app_records", { method: "POST", body: JSON.stringify({
        p_namespace: this.name,
        p_prefix: prefix,
        p_after: after,
        p_limit: 500
      }) }, this.fetcher);
      const rows = await response.json();
      if (!rows.length) return;
      yield { blobs: rows.map((row) => ({ key: row.record_key })) };
      after = rows[rows.length - 1].record_key;
    }
  }
  list(options = {}) {
    const pages = this.pages(options.prefix || "");
    if (options.paginate) return pages;
    return (async () => {
      const blobs = [];
      for await (const page of pages) blobs.push(...page.blobs);
      return { blobs };
    })();
  }
};

// backend/lib/app-store.ts
function getStore(options) {
  return new DatabaseStore(typeof options === "string" ? options : options.name);
}

// backend/lib/ai-descriptions.ts
import { createCipheriv as createCipheriv2, createDecipheriv as createDecipheriv2, randomBytes as randomBytes2, randomUUID } from "node:crypto";
var storage = getStore({ name: "sellio-ai", consistency: "strong" });
var AIError = class extends Error {
  status;
  constructor(message, status = 500) {
    super(message);
    this.status = status;
  }
};
function encryptionKey() {
  const key2 = Buffer.from(process.env.SELLIO_AI_ENCRYPTION_KEY || "", "base64");
  if (key2.length !== 32) throw new AIError("Administrator musi ustawi\u0107 na serwerze zmienn\u0105 SELLIO_AI_ENCRYPTION_KEY (32 bajty w Base64).", 503);
  return key2;
}
function seal(scope, record) {
  const iv = randomBytes2(12), cipher = createCipheriv2("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(scope));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(record), "utf8"), cipher.final()]);
  return { sealed: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64") };
}
async function read(scope, namespace = "settings") {
  const stored = await storage.get(`${namespace}:${scope}`, { type: "json" });
  if (!stored?.sealed) return null;
  try {
    const data = Buffer.from(stored.sealed, "base64"), decipher = createDecipheriv2("aes-256-gcm", encryptionKey(), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(scope));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
  } catch {
    throw new AIError("Nie mo\u017Cna odczyta\u0107 konfiguracji AI. Sprawd\u017A serwerowy klucz szyfrowania.", 503);
  }
}
async function migrateAISettingsToOrganization(sourceUserId2, organizationId2, apply = false) {
  const targetScope = `organization:${organizationId2}`;
  const prepared = await Promise.all(["settings", "responder"].map(async (namespace) => ({
    namespace,
    source: await read(sourceUserId2, namespace),
    target: await read(targetScope, namespace)
  })));
  const results = [];
  for (const { namespace, source, target } of prepared) {
    if (target) {
      results.push({ module: namespace, status: "already-configured" });
      continue;
    }
    if (!source?.apiKey) {
      results.push({ module: namespace, status: "source-missing" });
      continue;
    }
    if (!apply) {
      results.push({ module: namespace, status: "ready" });
      continue;
    }
    const saved = await storage.setJSON(`${namespace}:${targetScope}`, seal(targetScope, source), { onlyIfNew: true });
    results.push({ module: namespace, status: saved.modified ? "copied" : "already-configured" });
  }
  return results;
}

// scripts/migrate-ai-company-settings.ts
var [organizationId, sourceUserId, mode] = process.argv.slice(2);
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!uuid.test(organizationId || "") || !uuid.test(sourceUserId || "") || mode && mode !== "--apply") {
  throw new Error("Usage: node --experimental-strip-types scripts/migrate-ai-company-settings.ts ORGANIZATION_ID SOURCE_USER_ID [--apply]");
}
var memberships = await (await databaseRequest(`organization_members?${new URLSearchParams({
  user_id: `eq.${sourceUserId}`,
  select: "organization_id,role"
})}`)).json();
if (!Array.isArray(memberships) || memberships.length !== 1 || memberships[0].organization_id !== organizationId) {
  throw new Error("Source must belong exclusively to the target organization; migration stopped.");
}
var owners = await (await databaseRequest(`organization_members?${new URLSearchParams({
  organization_id: `eq.${organizationId}`,
  role: "eq.owner",
  select: "user_id"
})}`)).json();
if (!Array.isArray(owners) || owners.length !== 1) throw new Error("Target organization must have one owner.");
console.log(JSON.stringify(await migrateAISettingsToOrganization(sourceUserId, organizationId, mode === "--apply")));
