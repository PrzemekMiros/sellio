import { test, mock } from "node:test";
import assert from "node:assert/strict";
import {
  changeOffice,
  emptyOffice,
  type Office,
} from "../src/lib/order-office.ts";
import { defaultTools } from "../src/lib/order-tools.ts";

let ownerMatches = true;
let attempts = 0;
let state = changeOffice(
  emptyOffice(),
  {
    action: "preferences",
    prefs: { ...defaultTools().prefs, defaultStatus: "s1" },
  },
  [],
  "owner",
  "2026-01-01T10:00:00Z",
);
mock.module("../backend/lib/database-store.ts", {
  namedExports: {
    databaseRequest: async (path: string) =>
      Response.json(
        path.startsWith("stores?")
          ? [{ organization_id: "one" }]
          : ownerMatches
            ? [{ user_id: "owner" }]
            : [],
      ),
  },
});
mock.module("../backend/lib/app-store.ts", {
  namedExports: {
    getStore: () => ({
      getWithMetadata: async (key: string) => {
        assert.equal(key, "order-office:one:statusy");
        return { data: state, etag: "v" + attempts };
      },
      setJSON: async (
        key: string,
        data: Office,
        options: { onlyIfMatch: string },
      ) => {
        assert.equal(key, "order-office:one:statusy");
        assert.equal(options.onlyIfMatch, "v" + attempts);
        if (!attempts++) {
          state = { ...state, assigned: { other: "s3" } };
          return { modified: false };
        }
        state = data;
        return { modified: true };
      },
    }),
  },
});
const { automateShopOrder } =
  await import("../backend/lib/order-automation.ts");
test("shop hook verifies membership, preserves concurrent changes and deduplicates replayed imports", async () => {
  const receive = () =>
    automateShopOrder("store", "woocommerce", "owner", {
      id: "1",
      created_at: "2026-02-01T10:00:00Z",
    });
  ownerMatches = false;
  await receive();
  assert.equal(attempts, 0);
  ownerMatches = true;
  await receive();
  await receive();
  assert.equal(attempts, 2);
  assert.deepEqual(state.assigned, {
    other: "s3",
    '["woocommerce","store","1"]': "s1",
  });
});
