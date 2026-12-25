import { test } from "node:test";
import assert from "node:assert/strict";
import {
  balances,
  emptyBook,
  updateBook,
  type Book,
  type Change,
  type Kind,
} from "../src/lib/warehouse.ts";

const sites = ["a", "b"].map((id) => ({
  kind: "warehouse" as const,
  id,
  name: id,
}));
const apply = (b: Book, c: Change, date = "2026-01-03T10:00:00Z") =>
  updateBook(b, c, sites, "owner", date);
const create = (kind: Kind, qty = 5): Change => ({
  action: "create",
  draft: {
    kind,
    site: "a",
    target: "b",
    partner: "Firma",
    due: "",
    extra: 5,
    note: "",
    lines: [{ id: "p", sku: "P", name: "Produkt", price: 100, qty }],
  },
});
const initial = apply(emptyBook(), create("PW"), "2026-01-01T10:00:00Z");
test("transfers conserve value and historical balances", () => {
  const b = apply(initial, create("MM", 2));
  assert.equal(balances(b, "a", "2026-01-02").get("p")?.qty, 5);
  assert.equal(balances(b, "a").get("p")?.amount, 303);
  assert.equal(balances(b, "b").get("p")?.amount, 202);
  assert.throws(() => apply(b, create("RW", 4)), /Za mało/);
  assert.equal(balances(b, "a").get("p")?.qty, 3);
});
test("receipt posts once, fulfillment dispatch issues WZ, cancellation does not move stock", () => {
  const plan = apply(emptyBook(), create("DS"));
  const finish: Change = {
    action: "finish",
    number: plan.records[0].number,
    actual: [4],
  };
  const booked = apply(plan, finish);
  assert.equal(booked.records[1].kind, "PZ");
  assert.equal(balances(booked, "a").get("p")?.amount, 405);
  assert.throws(() => apply(booked, finish));
  const delivery = apply(booked, create("FF", 2));
  const number = delivery.records[2].number;
  assert.equal(
    balances(apply(delivery, { action: "cancel", number }), "a").get("p")?.qty,
    4,
  );
  const sent = apply(delivery, { action: "finish", number, actual: [2] });
  assert.equal(sent.records[3].kind, "WZ");
  assert.equal(balances(sent, "a").get("p")?.qty, 2);
});
test("rejects stale counts, invalid quantities and duplicate prefixes", () => {
  const plan = apply(initial, create("IN"));
  const moved = apply(plan, create("RW", 1));
  assert.throws(
    () =>
      apply(moved, {
        action: "finish",
        number: plan.records[1].number,
        actual: [7],
      }),
    /Stan zmienił/,
  );
  assert.throws(() => apply(initial, create("PZ", -1)));
  assert.throws(() =>
    apply(initial, { action: "settings", prefixes: { PZ: "IN" }, footer: "" }),
  );
});
