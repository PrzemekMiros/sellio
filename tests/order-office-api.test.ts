import { test, mock } from "node:test";
import assert from "node:assert/strict";
let role = "owner";
const records = new Map<string, { data: unknown; etag: string }>();
mock.module("../backend/lib/app-store.ts", {
  namedExports: {
    getStore: () => ({
      get: async (key: string) =>
        key === "store:owned"
          ? { owner_id: "user", metadata: { platform: "woocommerce" } }
          : null,
      getMany: async (keys: string[]) =>
        new Map(
          keys
            .filter((k) => k === "order:owned:1")
            .map((k) => [k, { id: "1", currency: "PLN", total: "100" }]),
        ),
      getWithMetadata: async (key: string) => records.get(key),
      setJSON: async (
        key: string,
        data: unknown,
        options: { onlyIfNew?: boolean; onlyIfMatch?: string },
      ) => {
        const prev = records.get(key);
        if (prev ? prev.etag !== options.onlyIfMatch : !options.onlyIfNew)
          return { modified: false };
        const etag = crypto.randomUUID();
        records.set(key, { data, etag });
        return { modified: true, etag };
      },
    }),
  },
});
mock.module("../backend/lib/database-store.ts", {
  namedExports: {
    databaseRequest: async (path: string) => {
      if (path.startsWith("organization_members?"))
        return Response.json([
          { organization_id: "org", role, user_id: "user" },
        ]);
      if (path.startsWith("stores?")) return Response.json([{ id: "owned" }]);
      throw Error("Unexpected request");
    },
  },
});
process.env.PUBLIC_SUPABASE_URL = "https://db.example.invalid";
process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test";
mock.method(globalThis, "fetch", async () => Response.json({ id: "user" }));
const { default: handler } = await import("../backend/handlers/admin.mts");
const request = (view: string, command?: object, version = "") =>
  handler(
    new Request("https://example.invalid/v1/admin/order-office?view=" + view, {
      headers: {
        Authorization: "Bearer test",
        "Content-Type": "application/json",
      },
      method: command ? "POST" : "GET",
      body: command ? JSON.stringify({ command, version }) : undefined,
    }),
  );
test("order office validates source, permissions, section and optimistic version", async () => {
  const order = JSON.stringify(["woocommerce", "owned", "1"]);
  const c = { action: "assign", orders: [order], status: "s0" };
  assert.equal(
    (
      await request("statusy", {
        ...c,
        orders: [JSON.stringify(["woocommerce", "foreign", "1"])],
      })
    ).status,
    403,
  );
  assert.equal((await request("klienci", c)).status, 400);
  const saved = await request("statusy", c);
  assert.equal(saved.status, 200);
  assert.ok(records.has("order-office:org:statusy"));
  assert.equal((await request("statusy", c)).status, 409);
  const labels = await (await request("labels")).json();
  assert.equal(labels.assigned[order], "s0");
  assert.equal(labels.klienci, undefined);
  assert.equal(
    (
      await request("faktury", {
        action: "invoice",
        order,
        buyer: "Klient",
        seller: "Firma",
        series: "FV",
        lines: "Produkt",
        expectedGross: 10000,
        currency: "PLN",
        tax: 0,
        due: "",
      })
    ).status,
    200,
  );
  role = "member";
  assert.equal((await request("statusy", c)).status, 403);
  assert.equal((await (await request("statusy")).json()).canManage, false);
});
