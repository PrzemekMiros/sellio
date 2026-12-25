import { getStore } from "./app-store.ts";
import { databaseRequest } from "./database-store.ts";
import {
  normalize,
  type SourceOrder,
  type Office,
} from "../../src/lib/order-office.ts";
import { sendRuleNotifications } from "./slack.ts";
import type { SlackDispatch } from "../../src/lib/slack-events.ts";
import { applyRules } from "../../src/lib/order-tools.ts";

export async function automateOrders(
  org: string,
  provider: string,
  store: string,
  source: SourceOrder[],
) {
  if (!org || !source.length) return;
  const db = getStore("sellio-connector");
  const key = "order-office:" + org + ":statusy";
  for (let attempt = 0; attempt < 3; attempt++) {
    const saved = await db.getWithMetadata(key);
    const office: Office | undefined = saved?.data;
    if (!saved || !office?.tools) return;
    const pending: SlackDispatch[] = [];
    const next = applyRules(
      office,
      source.map((o) => normalize(o, provider, store)),
      "created",
      "system",
      new Date().toISOString(),
      "",
      pending,
    );
    if (next === office) return;
    const result = await db.setJSON(key, next, { onlyIfMatch: saved.etag });
    if (result.modified) return sendRuleNotifications(org, pending);
  }
  throw Error("Order automation version conflict");
}
export async function automateShopOrder(
  store: string,
  provider: string,
  owner: string,
  order: SourceOrder,
) {
  const stores = await (
    await databaseRequest(
      "stores?" +
        new URLSearchParams({
          select: "organization_id",
          external_id: "eq." + store,
          provider: "eq." + provider,
          limit: "2",
        }),
    )
  ).json();
  if (stores.length !== 1 || !stores[0].organization_id) return;
  const org = stores[0].organization_id;
  const members = await (
    await databaseRequest(
      "organization_members?" +
        new URLSearchParams({
          select: "user_id",
          organization_id: "eq." + org,
          user_id: "eq." + owner,
        }),
    )
  ).json();
  if (members.length === 1) await automateOrders(org, provider, store, [order]);
}
