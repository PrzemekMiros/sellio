import type { Entry, Settings, Values } from "./product-settings.ts";
import { parseSlackChannel, type SlackChannel, type SlackDispatch } from "./slack-events.ts";

export const events = {
  first: "Pierwszy zapis danych katalogowych",
  save: "Każdy zapis danych katalogowych",
  stock: "Zmiana stanu magazynowego",
  price: "Zmiana ceny",
  tags: "Zmiana tagów",
  manual: "Uruchomienie ręczne",
};
export const operations = {
  eq: "Równa się",
  neq: "Nie równa się",
  lt: "Mniej niż",
  lte: "Nie więcej niż",
  gt: "Więcej niż",
  gte: "Co najmniej",
  contains: "Zawiera",
  empty: "Brak wartości",
  present: "Ma wartość",
  has: "Ma tag",
  lacks: "Nie ma tagu",
  set: "Ustaw wartość",
  add: "Dodaj kwotę",
  subtract: "Odejmij kwotę",
  multiply: "Pomnóż cenę",
  tag: "Dodaj tag",
  untag: "Usuń tag",
  locate: "Ustaw lokalizację",
  clear: "Wyczyść pole",
};
export type Op = keyof typeof operations;
export type Step = {
  target: string;
  op: Op;
  value?: string | number;
  source?: string;
};
export type Rule = {
  slack?: SlackChannel;
  id: string;
  name: string;
  group: string;
  enabled: boolean;
  catalog: string;
  event: keyof typeof events;
  conditions: Step[];
  actions: Step[];
  stop: boolean;
};
export type Run = { at: string; names: string[] };
export function choices(entry: Entry, action: boolean): Op[] {
  if (entry.kind === "tag") return action ? ["tag", "untag"] : ["has", "lacks"];
  if (action) {
    if (entry.kind === "warehouse") return ["locate"];
    if (entry.kind === "price") return ["set", "multiply", "add", "subtract"];
    return entry.required ? ["set"] : ["set", "clear"];
  }
  const ops: Op[] = ["eq", "neq"];
  if (
    entry.kind !== "field" ||
    entry.format === "number" ||
    entry.format === "date"
  )
    ops.push("lt", "lte", "gt", "gte");
  else if (entry.format !== "choice") ops.push("contains");
  return [...ops, "empty", "present"];
}
export const needsValue = (op: Op) =>
  !["empty", "present", "has", "lacks", "tag", "untag", "clear"].includes(op);
export const arithmetic = (op: Op) =>
  ["multiply", "add", "subtract"].includes(op);
export function targets(settings: Settings, catalogId: string) {
  const catalog = settings.entries.find(
    (e) => e.id === catalogId && e.kind === "catalog" && !e.archived,
  );
  return catalog
    ? settings.entries.filter(
        (e) =>
          e.kind !== "catalog" &&
          !e.archived &&
          (!catalog.links || catalog.links.includes(e.id)),
      )
    : [];
}
export function ruleIssue(rule: Rule, settings: Settings): string {
  const entries = targets(settings, rule.catalog);
  if (!entries.length)
    return "Wybierz aktywny katalog z dostępnymi ustawieniami.";
  if (
    (rule.event === "stock" && !entries.some((e) => e.kind === "warehouse")) ||
    (rule.event === "price" && !entries.some((e) => e.kind === "price")) ||
    (rule.event === "tags" && !entries.some((e) => e.kind === "tag"))
  )
    return "Wybrane zdarzenie nie jest dostępne w tym katalogu.";
  for (const [steps, action] of [
    [rule.conditions, false],
    [rule.actions, true],
  ] as const) {
    for (const step of steps) {
      const entry = entries.find((e) => e.id === step.target);
      if (!entry || !choices(entry, action).includes(step.op))
        return "Sprawdź pola i operacje. Jedna z pozycji jest niedostępna.";
      if (
        arithmetic(step.op) &&
        !entries.some(
          (e) =>
            e.id === step.source &&
            e.kind === "price" &&
            e.currency === entry.currency,
        )
      )
        return "Wybierz cenę źródłową w tej samej walucie.";
      if (!needsValue(step.op)) continue;
      const v = step.value;
      const error = "Sprawdź wartość dla „" + entry.name + "”.";
      if (step.op === "locate") {
        if (typeof v !== "string" || !v.trim() || v.length > 80) return error;
      } else if (entry.kind !== "field" || entry.format === "number") {
        if (
          typeof v !== "number" ||
          !Number.isFinite(v) ||
          (entry.kind !== "field" && v < 0) ||
          (entry.kind === "warehouse" && !Number.isSafeInteger(v)) ||
          (entry.kind === "price" &&
            (Number(v.toFixed(step.op === "multiply" ? 6 : 2)) !== v ||
              !Number.isSafeInteger(
                Math.round(v * (step.op === "multiply" ? 1e6 : 100)),
              )))
        )
          return error;
      } else if (
        typeof v !== "string" ||
        !v.trim() ||
        v.length > 255 ||
        (entry.format === "choice" && !entry.options?.includes(v)) ||
        (entry.format === "date" &&
          (!/^\d{4}-\d\d-\d\d$/.test(v) ||
            !Number.isFinite(Date.parse(v)) ||
            new Date(v).toISOString().slice(0, 10) !== v))
      )
        return error;
    }
  }
  return "";
}
export function parseRules(rules: Rule[], settings: Settings): Rule[] {
  if (!Array.isArray(rules) || rules.length > 100)
    throw Error("Możesz zapisać maksymalnie 100 reguł.");
  const ids = new Set<string>();
  const names = new Set<string>();
  return rules.map((r) => {
    if (
      !r ||
      typeof r.id !== "string" ||
      !/^[a-z0-9-]{1,64}$/.test(r.id) ||
      ids.has(r.id) ||
      typeof r.name !== "string" ||
      !r.name.trim() ||
      r.name.length > 100 ||
      typeof r.group !== "string" ||
      r.group.length > 60 ||
      typeof r.catalog !== "string" ||
      typeof r.event !== "string" ||
      !Object.hasOwn(events, r.event) ||
      typeof r.enabled !== "boolean" ||
      typeof r.stop !== "boolean" ||
      !Array.isArray(r.conditions) ||
      !Array.isArray(r.actions) ||
      (!r.actions.length && !r.slack) ||
      r.actions.length > 10 ||
      r.conditions.length > 10
    )
      throw Error("Sprawdź nazwę, zdarzenie i działania reguły.");
    const name = r.name.trim().toLocaleLowerCase("pl");
    if (names.has(name)) throw Error("Reguła o tej nazwie już istnieje.");
    ids.add(r.id);
    names.add(name);
    const clean = (s: Step): Step => {
      if (
        !s ||
        typeof s.target !== "string" ||
        typeof s.op !== "string" ||
        !Object.hasOwn(operations, s.op) ||
        (s.value != null && !["number", "string"].includes(typeof s.value)) ||
        (s.source != null && typeof s.source !== "string")
      )
        throw Error("Nieprawidłowy warunek lub działanie.");
      return {
        target: s.target,
        op: s.op,
        ...(needsValue(s.op) ? { value: s.value } : {}),
        ...(arithmetic(s.op) ? { source: s.source } : {}),
      };
    };
    const slack = parseSlackChannel(r.slack);
    const rule = {
      ...(slack ? { slack } : {}),
      id: r.id,
      name: r.name.trim(),
      group: r.group.trim(),
      enabled: r.enabled,
      catalog: r.catalog,
      event: r.event,
      stop: r.stop,
      conditions: r.conditions.map(clean),
      actions: r.actions.map(clean),
    };
    const issue = ruleIssue(rule, settings);
    if (issue && rule.enabled) throw Error(issue);
    return rule;
  });
}

function matches(step: Step, values: Values) {
  const a = values.fields[step.target],
    b = step.value!;
  const present = a != null && a !== "";
  switch (step.op) {
    case "has":
      return values.tags.includes(step.target);
    case "lacks":
      return !values.tags.includes(step.target);
    case "empty":
      return !present;
    case "present":
      return present;
    case "eq":
      return present && a === b;
    case "neq":
      return present && a !== b;
    case "contains":
      return (
        present &&
        String(a)
          .toLocaleLowerCase("pl")
          .includes(String(b).toLocaleLowerCase("pl"))
      );
    case "lt":
      return present && a < b;
    case "lte":
      return present && a <= b;
    case "gt":
      return present && a > b;
    case "gte":
      return present && a >= b;
    default:
      return false;
  }
}

// Events come from the user's changes only. Later conditions see earlier actions.
export function evaluate(
  settings: Settings,
  submitted: Values,
  previous?: Values,
  manual?: string,
  pending?: SlackDispatch[],
) {
  const next = structuredClone(submitted);
  const entries = targets(settings, next.catalog);
  const rules = (settings.rules || []).filter(
    (rule) =>
      rule.enabled &&
      rule.catalog === next.catalog &&
      !ruleIssue(rule, settings),
  );
  if (manual && !rules.some((r) => r.id === manual && r.event === "manual"))
    throw Error("Wybrana akcja ręczna jest niedostępna.");
  const changed = (kind: string) =>
    entries.some(
      (e) =>
        e.kind === kind && submitted.fields[e.id] !== previous?.fields[e.id],
    );
  const names: string[] = [];
  for (const r of rules) {
    const trigger =
      r.event === "save" ||
      (r.event === "first" && !previous) ||
      (r.event === "manual" && r.id === manual) ||
      (r.event === "stock" && changed("warehouse")) ||
      (r.event === "price" && changed("price")) ||
      (r.event === "tags" &&
        entries.some(
          (e) =>
            e.kind === "tag" &&
            submitted.tags.includes(e.id) !== !!previous?.tags.includes(e.id),
        ));
    if (!trigger || !r.conditions.every((c) => matches(c, next))) continue;
    for (const { op, target, value, source } of r.actions) {
      if (op === "tag") {
        if (!next.tags.includes(target)) next.tags.push(target);
      } else if (op === "untag")
        next.tags = next.tags.filter((t) => t !== target);
      else if (op === "locate") next.locations[target] = String(value).trim();
      else if (op === "set") next.fields[target] = value!;
      else if (op === "clear") delete next.fields[target];
      else if (arithmetic(op)) {
        const base = next.fields[source!];
        if (typeof base !== "number")
          throw Error("Reguła „" + r.name + "” wymaga ceny źródłowej.");
        // Work in minor units and round half up once, after multiplication.
        const cents = Math.round(base * 100);
        const amount = Math.round(
          Number(value) * (op === "multiply" ? 1e6 : 100),
        );
        const price =
          op === "multiply"
            ? Number((BigInt(cents) * BigInt(amount) + 500000n) / 1000000n)
            : op === "add"
              ? cents + amount
              : cents - amount;
        if (price < 0 || !Number.isSafeInteger(price))
          throw Error("Reguła „" + r.name + "” wylicza nieprawidłową cenę.");
        next.fields[target] = price / 100;
      }
    }
    if (r.slack) pending?.push({ channel: r.slack, rule: r.name, subject: "Produkt" });
    names.push(r.name);
    if (r.stop) break;
  }
  return { next, names };
}
