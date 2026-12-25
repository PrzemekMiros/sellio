import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialSettings,
  parseSettings,
  parseValues,
  updateSnapshot,
  type Settings,
} from "../src/lib/product-settings.ts";
const base = {
  catalog: "catalog-main",
  tags: [],
  fields: { "warehouse-main": 3, "price-main": 10 },
  locations: { "warehouse-main": "B7" },
};
test("archived and unlinked product data survives unrelated edits", () => {
  const settings = structuredClone(initialSettings);
  settings.entries[1].archived = true;
  settings.entries[0].links = [];
  const data = parseValues(
    { ...base, fields: {}, locations: {} },
    settings,
    base,
  );
  assert.deepEqual(data, base);
  assert.deepEqual(parseValues(data, initialSettings), base);
});
test("settings enforce permissions, unique names and valid defaults", () => {
  assert.throws(
    () =>
      updateSnapshot(
        { settings: initialSettings, canManage: false, version: "" },
        {} as any,
        false,
      ),
    /uprawnień/,
  );
  assert.throws(() =>
    parseSettings(
      { ...initialSettings, defaultId: "price-main" },
      initialSettings,
    ),
  );
  assert.throws(() =>
    parseSettings(
      {
        ...initialSettings,
        entries: [
          ...initialSettings.entries,
          { kind: "catalog", id: "other", name: " KATALOG GŁÓWNY " },
        ],
      },
      initialSettings,
    ),
  );
});
test("prices, stock, choice fields and dates are checked server-side", () => {
  const settings: Settings = {
    ...initialSettings,
    entries: [
      ...initialSettings.entries,
      {
        id: "size",
        kind: "field",
        name: "Rozmiar",
        format: "choice",
        options: ["S", "M"],
      },
      { id: "expiry", kind: "field", name: "Data", format: "date" },
    ],
  };
  for (const [key, value] of [
    ["warehouse-main", -1],
    ["warehouse-main", 0.5],
    ["price-main", 12.001],
    ["size", "XL"],
    ["expiry", "2026-02-31"],
  ]) {
    assert.throws(() =>
      parseValues({ ...base, fields: { [key]: value } }, settings),
    );
  }
});

import { parseRules, type Rule } from "../src/lib/product-automations.ts";
import { simulate } from "../src/lib/product-settings.ts";
const manual: Rule = {
  id: "markup",
  event: "manual",
  name: "Narzut",
  group: "Ceny",
  stop: false,
  enabled: true,
  catalog: base.catalog,
  conditions: [
    { target: "warehouse-main", op: "lte", value: 3 },
    { target: "price-main", op: "present" },
  ],
  actions: [
    {
      target: "price-main",
      op: "multiply",
      source: "price-main",
      value: 1.005,
    },
    { target: "warehouse-main", op: "locate", value: "C4" },
  ],
};
test("manual action, ordered conditions, rounding, stopping and no recursive price trigger", () => {
  const later: Rule = {
    ...manual,
    id: "next",
    name: "Po zmianie",
    event: "save",
    stop: true,
    conditions: [{ target: "price-main", op: "eq", value: 10.05 }],
    actions: [{ target: "warehouse-main", op: "locate", value: "C5" }],
  };
  const settings = {
    ...initialSettings,
    rules: parseRules(
      [
        manual,
        { ...manual, id: "price", event: "price", name: "Cena" },
        later,
        { ...manual, id: "end", name: "Koniec", event: "save" },
      ],
      initialSettings,
    ),
  };
  const result = simulate(settings, base, base, manual.id);
  assert.deepEqual(result.names, ["Narzut", "Po zmianie"]);
  assert.equal(result.values.fields["price-main"], 10.05);
  assert.equal(result.values.locations["warehouse-main"], "C5");
  assert.equal(base.locations["warehouse-main"], "B7");
  assert.deepEqual(simulate(settings, base, base).names, ["Koniec"]);
  assert.deepEqual(
    simulate(
      settings,
      { ...base, fields: { ...base.fields, "warehouse-main": 4 } },
      base,
      manual.id,
    ).names,
    [],
  );
  assert.throws(() => simulate(settings, base, base, "next"));
});
test("invalid actions cannot execute and archiving pauses affected rules", () => {
  const settings = { ...initialSettings, rules: [manual] };
  assert.throws(() =>
    parseRules(
      [
        {
          ...manual,
          actions: [{ target: "warehouse-main", op: "set", value: 8 }],
        },
      ],
      settings,
    ),
  );
  assert.throws(() => parseRules([manual, manual], settings));
  const edited = structuredClone(settings);
  edited.entries[2].archived = true;
  assert.equal(parseSettings(edited, settings).rules?.[0].enabled, false);
  const negative: Rule = {
    ...manual,
    actions: [{ ...manual.actions[0], op: "subtract", value: 11 }],
  };
  assert.throws(
    () => simulate({ ...settings, rules: [negative] }, base, base, manual.id),
    /cenę/,
  );
  assert.equal(base.fields["price-main"], 10);
});

test("tags and custom fields survive reload, do not retrigger, and preserve hidden tags", () => {
  const settings: Settings = {
    ...initialSettings,
    entries: [
      ...initialSettings.entries,
      { kind: "tag", id: "hidden", name: "Archiwum", archived: true },
      { kind: "tag", id: "low", name: "Niski stan" },
      { kind: "field", id: "note", name: "Uwagi", format: "text" },
    ],
  };
  settings.rules = parseRules(
    [
      { ...manual, event: "stock", actions: [{ op: "tag", target: "low" }] },
      {
        ...manual,
        id: "note",
        name: "Uzupełnij",
        event: "save",
        conditions: [{ op: "has", target: "low" }],
        actions: [{ op: "set", target: "note", value: "Zamów" }],
      },
      {
        ...manual,
        id: "untag",
        name: "Usuń",
        event: "tags",
        conditions: [],
        actions: [{ op: "untag", target: "low" }],
      },
    ],
    settings,
  );
  const snapshot = {
    settings,
    version: "v1",
    canManage: true,
    values: {
      ...base,
      tags: ["hidden"],
      fields: { ...base.fields, "warehouse-main": 5 },
    },
  };
  const proposed = {
    ...snapshot,
    values: { ...base, runs: [{ at: "fake", names: ["fake"] }] },
  };
  assert.throws(
    () => updateSnapshot({ ...snapshot, canManage: false }, proposed, true),
    /uprawnień/,
  );
  const saved = updateSnapshot(snapshot, proposed, true);
  assert.deepEqual(saved.values?.tags, ["low", "hidden"]);
  assert.equal(saved.values?.fields.note, "Zamów");
  assert.deepEqual(
    saved.values?.runs?.map((r) => r.names),
    [["Narzut", "Uzupełnij"]],
  );
  const reload = JSON.parse(JSON.stringify(saved));
  const next = updateSnapshot(
    reload,
    { ...reload, values: { ...reload.values, tags: ["low"] } },
    true,
  );
  assert.deepEqual(next.values?.runs?.[0].names, ["Uzupełnij"]);
  assert.deepEqual(next.values?.tags, ["low", "hidden"]);
});

test("product notification uses only the matched rule's Slack channel", () => {
  const pending: import("../src/lib/slack-events.ts").SlackDispatch[] = [];
  const snapshot = { settings: initialSettings, canManage: true, version: "1" };
  const slack = { team: "T123", id: "C111", name: "magazyn" };
  const rule = { id: "test", name: "Stan", catalog: base.catalog, group: "", enabled: true,
    event: "stock" as const, conditions: [], actions: [], stop: false, slack };
  const configured = updateSnapshot(snapshot, { ...snapshot, rules: [rule] }, false, pending);
  assert.equal(pending.length, 0);
  const updated = updateSnapshot(configured, { ...configured, values: base }, true, pending);
  updateSnapshot(updated, { ...updated, values: base }, true, pending);
  assert.deepEqual(pending.map(item => item.channel), [slack]);
});
