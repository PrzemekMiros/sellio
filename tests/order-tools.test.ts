import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  changeOffice,
  emptyOffice,
  type Office,
  type Command,
} from "../src/lib/order-office.ts";
import { defaultTools, applyRules, type Rule } from "../src/lib/order-tools.ts";
import { csv, report } from "../src/lib/order-output.ts";

const raw = {
  id: "1",
  created_at: "2026-03-02T10:00:00Z",
  currency: "PLN",
  total: "100",
  is_paid: true,
  shipping_method: "Kurier DPD",
  items: [{ sku: "K-1", name: "Kubek", quantity: 2 }],
};
const order = normalize(raw, "woocommerce", "shop");
const rule: Rule = {
  id: "",
  name: "Test",
  group: "",
  enabled: true,
  event: "created",
  status: "s0",
  provider: "woocommerce",
  paid: true,
  shipping: "dpd",
  product: "k-1",
  min: 10000,
  currency: "PLN",
  target: "s1",
  tag: "Pilne",
  stop: true,
};
const now = "2026-03-01T10:00:00Z";
const run = (o: Office, c: Command) =>
  changeOffice(o, c, [order], "owner", now);
const configured = run(emptyOffice(), {
  action: "preferences",
  prefs: { ...defaultTools().prefs, defaultStatus: "s0" },
});
const active = run(configured, { action: "rule", rule });
test("new order gets defaults, matches rule once, ignores historical imports", () => {
  const first = applyRules(active, [order, order], "created", "system", now);
  assert.equal(first.assigned[order.key], "s1");
  assert.deepEqual(first.tools?.tags[order.key], ["Pilne"]);
  assert.equal(first.tools?.runs.length, 1);
  assert.equal(applyRules(first, [order], "created", "system", now), first);
  assert.equal(
    applyRules(
      active,
      [{ ...order, created: "2025-01-01" }],
      "created",
      "system",
      now,
    ),
    active,
  );
  for (const alt of [
    { provider: "prestashop" },
    { gross: 9999 },
    { currency: "EUR" },
    { paid: false },
    { shipping: "Poczta" },
    { items: [] },
  ]) {
    assert.equal(
      applyRules(active, [{ ...order, ...alt }], "created", "system", now)
        .assigned[order.key],
      "s0",
    );
  }
});
test("status changes run once without cycles, disabled and stale manual execution rejected", () => {
  const rules = run(emptyOffice(), {
    action: "rule",
    rule: { ...rule, event: "status" },
  });
  const c: Command = { action: "assign", orders: [order.key], status: "s0" };
  const result = run(rules, c);
  assert.equal(result.assigned[order.key], "s1");
  assert.equal(result.tools?.runs.length, 1);
  const r = rules.tools!.rules[0];
  assert.throws(() =>
    run(rules, { action: "execute", id: r.id, orders: [order.key] }),
  );
  assert.throws(() => run(rules, { action: "delete", id: "s0" }));
  assert.throws(() => run(rules, { action: "delete", id: "s1" }));
  const disabled = run(rules, {
    action: "rule",
    rule: { ...r, enabled: false },
  });
  assert.equal(run(disabled, c).assigned[order.key], "s0");
  assert.throws(() =>
    run(disabled, { action: "execute", orders: [order.key], id: r.id }),
  );
});
test("exports retain column order, combine identical SKUs and escape spreadsheet formulas", () => {
  const t = defaultTools();
  const pick = t.templates.find((x) => x.id === "pick")!;
  assert.deepEqual(report(pick, [order, order], active, t).rows, [
    ["K-1 · Kubek", "4"],
  ]);
  assert.deepEqual(
    report(
      { ...pick, layout: "rows", columns: ["number", "gross"] },
      [order],
      active,
      t,
    ).rows,
    [["1", "100.00"]],
  );
  assert.equal(csv([["=SUM(A1)", 'A"B']], ";"), '\ufeff"\'=SUM(A1)";"A""B"');
  assert.throws(() =>
    run(active, { action: "template", template: { ...pick, columns: [] } }),
  );
  assert.throws(() =>
    run(active, {
      action: "preferences",
      prefs: { ...t.prefs, pageSize: 100000 },
    }),
  );
});

test("Slack-only order rules route independently and skip duplicate imports", () => {
  const pending: import("../src/lib/slack-events.ts").SlackDispatch[] = [];
  let office = configured;
  for (const id of ["C123", "C456"]) {
    office = run(office, { action: "rule", rule: {
      ...rule, tag: "", target: "", name: id, stop: false,
      slack: { id, team: "T123", name: id.toLowerCase() },
    } });
  }
  const first = applyRules(office, [order, order], "created", "system", now, "", pending);
  applyRules(first, [order], "created", "system", now, "", pending);
  assert.deepEqual(pending.map(item => item.channel.id), ["C123", "C456"]);
  assert.throws(() => run(office, { action: "rule", rule: {
    ...rule, slack: { team: "T123", id: "D123", name: "dm" },
  } }));
});
