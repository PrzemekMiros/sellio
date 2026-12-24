import assert from "node:assert/strict";
import test from "node:test";
import { loadAllegroSettings } from "../backend/lib/allegro-settings.ts";

test("loads and sorts Allegro shipping, return and complaint settings", async () => {
  const responses: Record<string, unknown> = {
    "/sale/shipping-rates": {
      shippingRates: [
        { id: "s2", name: "Zwykły" },
        { id: "s1", name: "Allegro Smart" },
      ],
    },
    "/after-sales-service-conditions/return-policies": {
      returnPolicies: [{ id: "r1", name: "Zwroty 14 dni" }],
    },
    "/after-sales-service-conditions/implied-warranties": {
      impliedWarranties: [{ id: "w1", name: "Reklamacje 2 lata" }],
    },
  };
  const service = {
    api: async (_userId: string, path: string) =>
      Response.json(responses[path]),
  };
  const result = await loadAllegroSettings(service as any, "owner");
  assert.deepEqual(
    result.shippingRates.map((item) => item.name),
    ["Allegro Smart", "Zwykły"],
  );
  assert.equal(result.returnPolicies[0].id, "r1");
  assert.equal(result.impliedWarranties[0].id, "w1");
});

test("rejects malformed settings responses", async () => {
  const service = { api: async () => Response.json({ wrong: [] }) };
  await assert.rejects(
    loadAllegroSettings(service as any, "owner"),
    /nieprawidłową listę/,
  );
});

import { allegroDirectory } from "../backend/lib/allegro-directories.ts";
import { listingDefaults, parseRules } from "../src/lib/allegro-bindings.ts";

const choice = (id: string) => ({ id, name: id });
const rules = [
  {
    scope: "account",
    source: choice("*"),
    shipping: choice("basic"),
    person: choice("gpsr"),
    producer: choice("manufacturer"),
  },
  {
    scope: "category",
    store: "store1",
    source: choice("garden"),
    shipping: choice("express"),
    template: choice("summer"),
  },
  {
    scope: "product",
    store: "store1",
    source: choice("chair"),
    shipping: choice("large"),
    category: choice("123"),
  },
];
test("bindings inherit field by field and do not cross stores", () => {
  const valid = parseRules(rules);
  const item = { id: "chair", categories: [choice("garden")] };
  assert.deepEqual(listingDefaults(valid, "store1", item), {
    categoryId: "123",
    shippingRatesId: "large",
    responsiblePersonId: "gpsr",
    responsibleProducerId: "manufacturer",
    templateId: "summer",
  });
  assert.equal(listingDefaults(valid, "store2", item).shippingRatesId, "basic");
  assert.equal(
    listingDefaults(valid, "store1", { ...item, id: "table" }).shippingRatesId,
    "express",
  );
  assert.throws(() => parseRules([...rules, rules[1]]));
  assert.throws(() => parseRules([{ ...rules[0], category: choice("bad") }]));
});

test("scopes settings by organization, user and seller, rejects stale saves and account switches", async () => {
  let record: any;
  const store = {
    async getWithMetadata(key: string) {
      assert.equal(key, "allegro-bindings:org:user:seller");
      return record;
    },
    async setJSON(_key: string, data: any, options: any) {
      assert.deepEqual(options, { onlyIfNew: true });
      record = { data, etag: "v1" };
      return { modified: true, etag: "v1" };
    },
  };
  const service = {
    status: async () => ({
      connected: true,
      account: { id: "seller", login: "test" },
    }),
  };
  const run = (sellerId: string, version: string) =>
    allegroDirectory(
      new Request("https://example.test/bindings", {
        method: "PUT",
        body: JSON.stringify({ sellerId, version, rules }),
      }),
      service as any,
      "owner",
      store as any,
      "org",
      "user",
    );
  await run("seller", "");
  assert.deepEqual(record.data, parseRules(rules));
  await assert.rejects(run("seller", ""), { status: 409 });
  await assert.rejects(run("other", "v1"), { status: 409 });
});

test("directories use seller-bound reads and resolve delivery method names", async () => {
  const answers: Record<string, unknown> = {
    "/sale/shipping-rates": { shippingRates: [choice("standard")] },
    "/sale/shipping-rates/standard": {
      rates: [
        {
          deliveryMethod: { id: "courier" },
          firstItemRate: { amount: "12.00", currency: "PLN" },
        },
      ],
    },
    "/sale/delivery-methods": {
      deliveryMethods: [{ id: "courier", name: "Kurier" }],
    },
    "/sale/responsible-persons?limit=1000&offset=0": {
      responsiblePersons: [choice("gpsr")],
      totalCount: 1,
    },
    "/sale/responsible-producers?limit=1000&offset=0": {
      responsibleProducers: [choice("manufacturer")],
      totalCount: 1,
    },
  };
  const service = {
    status: async () => ({
      connected: true,
      account: { id: "seller", login: "test" },
    }),
    api: async (
      owner: string,
      path: string,
      init: RequestInit,
      seller: string,
    ) => {
      assert.equal(owner, "owner");
      assert.equal(seller, "seller");
      assert.deepEqual(init, {});
      return Response.json(answers[path]);
    },
  };
  const run = async (path: string): Promise<any> =>
    allegroDirectory(
      new Request("https://example.test/" + path),
      service as any,
      "owner",
      {} as any,
      "org",
      "user",
    );
  assert.equal((await run("shipping-rates")).items[0].name, "standard");
  assert.equal(
    (await run("shipping-rates?id=standard")).rates[0].name,
    "Kurier",
  );
  assert.equal((await run("responsible-persons")).items[0].id, "gpsr");
  assert.equal(
    (await run("responsible-producers")).items[0].id,
    "manufacturer",
  );
  await assert.rejects(run("shipping-rates?id=../x"), { status: 400 });
});

import { listAllegroCategories } from "../backend/lib/allegro-catalog.ts";
test("Allegro category tree validates parent and distinguishes leaves", async () => {
  const categories = [
    { id: "123", name: "Krzesła", leaf: true },
    { id: "345", name: "Stoły", leaf: false },
  ];
  const service = {
    api: async (_: string, path: string) => {
      assert.equal(path, "/sale/categories?parent.id=12");
      return Response.json({ categories });
    },
  } as any;
  await assert.rejects(listAllegroCategories(service, "owner", "12&other"), {
    status: 400,
  });
  assert.deepEqual(await listAllegroCategories(service, "owner", "12"), {
    categories,
  });
});
