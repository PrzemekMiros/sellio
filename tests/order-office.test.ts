import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  emptyOffice,
  changeOffice,
  type Command,
  type Office,
} from "../src/lib/order-office.ts";
const order = normalize(
  {
    id: "1",
    currency: "PLN",
    total: "100",
    items: [{ id: "p", name: "Produkt", quantity: 2 }],
  },
  "woocommerce",
  "store",
);
const run = (o: Office, c: Command) =>
  changeOffice(o, c, [order], "owner", "2026-03-01T10:00:00Z");
const ref = { order: order.key, expectedGross: 10000, currency: "PLN" };
const invoice: Command = {
  action: "invoice",
  ...ref,
  seller: "Firma",
  buyer: "Klient",
  series: "FV",
  lines: "2 × Produkt",
  tax: 2000,
  due: "",
};
const rma: Command = {
  action: "return",
  ...ref,
  kind: "Zwrot",
  items: [{ key: order.items[0].key, qty: 1 }],
  gross: 5000,
  note: "Zwrot częściowy",
  tracking: "",
};
test("invoices use source amounts and corrections cannot exceed remaining net or tax", () => {
  const first = run(emptyOffice(), invoice);
  assert.equal(first.faktury[0].id, "FV/2026/00001");
  assert.throws(() => run(first, invoice));
  assert.throws(() => run(emptyOffice(), { ...invoice, expectedGross: 9000 }));
  assert.throws(() => run(emptyOffice(), { ...invoice, order: "other" }));
  const correction: Command = {
    action: "correct",
    id: first.faktury[0].id,
    gross: 6000,
    tax: 1000,
    note: "Zwrot",
  };
  const second = run(first, correction);
  assert.equal(second.faktury[0].gross, -6000);
  assert.throws(() => run(second, correction));
  assert.throws(() => run(second, { ...correction, gross: 4000, tax: 0 }));
});
test("rejected claims release units, closed claims and confirmed refunds remain protected", () => {
  const first = run(emptyOffice(), rma);
  const next: Command = {
    action: "progress",
    id: first.zwroty[0].id,
    stage: "Odrzucony",
    tracking: "",
    note: "",
    refund: false,
  };
  assert.throws(() => run(first, { ...next, refund: true }));
  const rejected = run(first, next);
  assert.throws(() => run(rejected, next));
  const two = run(run(rejected, rma), rma);
  assert.throws(() => run(two, { ...rma, gross: 0 }));
  assert.throws(() => run(first, { ...rma, gross: 5001 }));
  assert.throws(() =>
    run(first, { ...rma, items: [...rma.items, ...rma.items] }),
  );
});
test("status changes are scoped to order source and protect assigned statuses", () => {
  const old = emptyOffice();
  const assigned = run(old, {
    action: "assign",
    orders: [order.key],
    status: "s0",
  });
  assert.equal(assigned.assigned[order.key], "s0");
  assert.throws(() => run(assigned, { action: "delete", id: "s0" }));
  assert.throws(() =>
    run(assigned, { action: "assign", orders: ["other"], status: "s0" }),
  );
  assert.deepEqual(old.assigned, {});
  const cleared = run(assigned, {
    action: "assign",
    orders: [order.key],
    status: "",
  });
  assert.equal(run(cleared, { action: "delete", id: "s0" }).statusy.length, 3);
});
test("client emails are normalized and unique", () => {
  const c: Command = {
    action: "client",
    profile: {
      id: "",
      name: "Klient",
      email: "TEST@example.invalid",
      address: "",
      group: "",
      note: "",
      phone: "",
      taxId: "",
      archived: false,
    },
  };
  const first = run(emptyOffice(), c);
  assert.equal(first.klienci[0].email, "test@example.invalid");
  assert.throws(() => run(first, c));
});
