import { parseSlackChannel, type SlackChannel, type SlackDispatch } from "./slack-events.ts";
import type { Office, Order } from "./order-office.ts";

export const toolPages = {
  "automatyczne-akcje": "Automatyczne akcje",
  "wydruki-i-eksporty": "Wydruki i eksporty",
  ustawienia: "Ustawienia zamówień",
};
export type ToolPage = keyof typeof toolPages;
export const events = {
  created: "Nowe zamówienie",
  status: "Zmiana statusu SellNexo",
  manual: "Uruchomienie ręczne",
};
export const fields = {
  number: "Numer",
  date: "Data",
  customer: "Klient",
  email: "E-mail",
  phone: "Telefon",
  address: "Adres",
  delivery: "Adres dostawy",
  channel: "Kanał",
  shipping: "Wysyłka",
  payment: "Płatność",
  status: "Status SellNexo",
  products: "Produkty",
  quantity: "Sztuki",
  gross: "Brutto",
  currency: "Waluta",
  tags: "Tagi",
};
export type Field = keyof typeof fields;
export type Template = {
  id: string;
  name: string;
  format: "print" | "csv";
  layout: "rows" | "cards" | "products";
  columns: Field[];
  footer: string;
};
export type Rule = {
  id: string;
  name: string;
  group: string;
  enabled: boolean;
  event: keyof typeof events;
  provider: string;
  status: string;
  min: number;
  currency: string;
  product: string;
  shipping: string;
  paid: boolean;
  slack?: SlackChannel;
  target: string;
  tag: string;
  stop: boolean;
  since?: string;
};
export type Preferences = {
  pageSize: number;
  scanner: boolean;
  defaultStatus: string;
  company: string;
  footer: string;
  separator: string;
  since?: string;
};
export type Tools = {
  rules: Rule[];
  templates: Template[];
  prefs: Preferences;
  tags: Record<string, string[]>;
  runs: {
    id: string;
    date: string;
    order: string;
    rule: string;
    action: string;
    actor: string;
  }[];
  seen: Record<string, boolean>;
};
export type ToolCommand =
  | { action: "rule"; rule: Rule }
  | { action: "template"; template: Template }
  | { action: "preferences"; prefs: Preferences }
  | { action: "removeTool"; kind: "rules" | "templates"; id: string }
  | { action: "moveRule"; id: string; direction: number }
  | { action: "execute"; id: string; orders: string[] };
export const defaultTools = (): Tools => ({
  prefs: {
    pageSize: 50,
    scanner: false,
    defaultStatus: "",
    company: "",
    footer: "",
    separator: ";",
  },
  tags: {},
  seen: {},
  runs: [],
  rules: [],
  templates: [
    {
      id: "card",
      name: "Karta zamówienia",
      format: "print",
      layout: "cards",
      columns: [
        "number",
        "date",
        "customer",
        "delivery",
        "shipping",
        "products",
        "gross",
        "currency",
      ],
      footer: "",
    },
    {
      id: "shipping",
      name: "Lista wysyłkowa",
      format: "print",
      layout: "rows",
      columns: ["number", "customer", "delivery", "phone", "shipping"],
      footer: "",
    },
    {
      id: "pick",
      name: "Lista kompletacyjna",
      format: "print",
      layout: "products",
      columns: ["products", "quantity"],
      footer: "",
    },
    {
      id: "sales",
      name: "Raport sprzedaży",
      format: "csv",
      layout: "rows",
      columns: [
        "number",
        "date",
        "channel",
        "customer",
        "products",
        "gross",
        "currency",
      ],
      footer: "",
    },
    {
      id: "emails",
      name: "Adresy e-mail kupujących",
      format: "csv",
      layout: "rows",
      columns: ["number", "email"],
      footer: "",
    },
  ],
});
export function matchesRule(r: Rule, o: Order, status: string) {
  const contains = (s: string, q: string) =>
    s.toLowerCase().includes(q.toLowerCase());
  return (
    (!r.provider || r.provider === o.provider) &&
    (!r.status || r.status === status) &&
    (!r.paid || o.paid) &&
    (!r.min || (o.currency === r.currency && o.gross >= r.min)) &&
    (!r.product ||
      o.items.some((i) => contains(i.name + " " + i.sku, r.product))) &&
    contains(o.shipping, r.shipping)
  );
}
function ensure(ok: unknown, msg = "Sprawdź dane formularza."): asserts ok {
  if (!ok) throw Error(msg);
}
function text(s: string, max = 100, required = false) {
  ensure(typeof s === "string" && s.length <= max && (!required || s.trim()));
  return s.trim();
}
export function usesStatus(t: Tools | undefined, id: string) {
  return (
    t?.prefs.defaultStatus === id ||
    t?.rules.some((r) => r.status === id || r.target === id)
  );
}
// Resolve a single event against its original status. Actions never re-enter the rules engine.
export function applyRules(
  old: Office,
  orders: Order[],
  event: keyof typeof events,
  actor: string,
  now: string,
  manualId = "",
  pending?: SlackDispatch[],
): Office {
  const t = old.tools ?? defaultTools();
  if (
    event === "created" &&
    !t.prefs.defaultStatus &&
    !t.rules.some((r) => r.enabled && r.event === "created")
  )
    return old;
  const assigned = { ...old.assigned },
    tags = { ...t.tags },
    seen = { ...t.seen },
    runs = [...t.runs];
  let changed = false;
  for (const o of orders) {
    const key = o.key;
    if (event === "created") {
      if (seen[key] || assigned[key] || !Number.isFinite(Date.parse(o.created)))
        continue;
      const eligible = (since?: string) =>
        !!since && Date.parse(o.created) >= Date.parse(since);
      if (
        !eligible(t.prefs.since) &&
        !t.rules.some(
          (r) => r.enabled && r.event === "created" && eligible(r.since),
        )
      )
        continue;
      seen[key] = true;
      changed = true;
      if (t.prefs.defaultStatus && eligible(t.prefs.since))
        assigned[key] = t.prefs.defaultStatus;
    }
    const status = assigned[key] || "";
    for (const r of t.rules) {
      if (
        !r.enabled ||
        (manualId ? r.id !== manualId : r.event !== event) ||
        !matchesRule(r, o, status)
      )
        continue;
      if (
        event === "created" &&
        (!r.since || Date.parse(o.created) < Date.parse(r.since))
      )
        continue;
      const actions: string[] = [];
      if (r.target) {
        assigned[key] = r.target;
        actions.push(old.statusy.find((s) => s.id === r.target)!.name);
      }
      if (r.tag) {
        tags[key] = [...new Set([...(tags[key] ?? []), r.tag])];
        actions.push("#" + r.tag);
      }
      if (r.slack) {
        actions.push("Slack #" + r.slack.name);
        pending?.push({ channel: r.slack, rule: r.name, subject: "Zamówienie " + o.number });
      }
      runs.unshift({
        id: crypto.randomUUID(),
        date: now,
        order: o.number,
        actor,
        rule: r.name,
        action: actions.join(" · "),
      });
      changed = true;
      if (r.stop) break;
    }
  }
  return changed
    ? {
        ...old,
        assigned,
        tools: { ...t, tags, seen, runs: runs.slice(0, 200) },
      }
    : old;
}
export function updateTools(
  old: Office,
  c: ToolCommand,
  orders: Order[],
  actor: string,
  now: string,
  pending?: SlackDispatch[],
): Office {
  const t = old.tools ?? defaultTools();
  const valid = (id: string) =>
    id === "" || old.statusy.some((s) => s.id === id);
  const next = { ...t };
  switch (c.action) {
    case "preferences": {
      const p = c.prefs;
      ensure(
        [25, 50, 100].includes(p.pageSize) &&
          typeof p.scanner === "boolean" &&
          valid(p.defaultStatus) &&
          [";", ",", "\t"].includes(p.separator),
      );
      next.prefs = {
        pageSize: p.pageSize,
        scanner: p.scanner,
        defaultStatus: p.defaultStatus,
        separator: p.separator,
        company: text(p.company, 300),
        footer: text(p.footer, 500),
        since:
          p.defaultStatus === t.prefs.defaultStatus
            ? t.prefs.since
            : p.defaultStatus
              ? now
              : undefined,
      };
      break;
    }
    case "rule": {
      const r = c.rule;
      const prev = t.rules.find((x) => x.id === r.id);
      ensure(
        (r.id === "" || prev) &&
          typeof r.event === "string" &&
          Object.hasOwn(events, r.event) &&
          valid(r.status) &&
          valid(r.target) &&
          ["", "woocommerce", "prestashop", "allegro"].includes(r.provider),
      );
      ensure(
        typeof r.enabled === "boolean" &&
          typeof r.paid === "boolean" &&
          typeof r.stop === "boolean" &&
          Number.isSafeInteger(r.min) &&
          r.min >= 0 &&
          typeof r.currency === "string" &&
          /^[A-Z]{3}$/.test(r.currency),
      );
      const tag = text(r.tag, 40);
      const slack = parseSlackChannel(r.slack);
      ensure(r.target || tag || slack, "Wybierz status, tag lub kanał Slack.");
      const rule: Rule = {
        id: prev?.id ?? crypto.randomUUID(),
        enabled: r.enabled,
        name: text(r.name, 80, true),
        group: text(r.group),
        event: r.event,
        status: r.status,
        provider: r.provider,
        product: text(r.product),
        min: r.min,
        currency: r.currency,
        paid: r.paid,
        shipping: text(r.shipping),
        tag,
        ...(slack ? { slack } : {}),
        target: r.target,
        stop: r.stop,
        since: prev?.enabled && prev.event === r.event ? prev.since : now,
      };
      next.rules = prev
        ? t.rules.map((x) => (x === prev ? rule : x))
        : [...t.rules, rule];
      ensure(next.rules.length <= 100, "Limit 100 reguł.");
      break;
    }
    case "template": {
      const p = c.template,
        prev = t.templates.find((x) => x.id === p.id);
      ensure(
        (p.id === "" || prev) &&
          ["csv", "print"].includes(p.format) &&
          ["rows", "cards", "products"].includes(p.layout),
      );
      ensure(
        Array.isArray(p.columns) &&
          p.columns.length &&
          p.columns.every(
            (k) => typeof k === "string" && Object.hasOwn(fields, k),
          ) &&
          new Set(p.columns).size === p.columns.length,
        "Wybierz kolumny.",
      );
      const template: Template = {
        id: prev?.id ?? crypto.randomUUID(),
        name: text(p.name, 80, true),
        format: p.format,
        layout: p.format === "csv" && p.layout === "cards" ? "rows" : p.layout,
        columns: p.layout === "products" ? ["products", "quantity"] : p.columns,
        footer: text(p.footer, 500),
      };
      next.templates = prev
        ? t.templates.map((x) => (x === prev ? template : x))
        : [...t.templates, template];
      ensure(next.templates.length <= 100, "Limit 100 szablonów.");
      break;
    }
    case "moveRule": {
      const rows = [...t.rules],
        i = rows.findIndex((x) => x.id === c.id),
        j = i + c.direction;
      ensure(i >= 0 && [1, -1].includes(c.direction) && rows[j]);
      [rows[i], rows[j]] = [rows[j], rows[i]];
      next.rules = rows;
      break;
    }
    case "removeTool": {
      ensure(c.kind === "rules" || c.kind === "templates");
      ensure(t[c.kind].some((x) => x.id === c.id));
      if (c.kind === "rules") next.rules = t.rules.filter((x) => x.id !== c.id);
      else next.templates = t.templates.filter((x) => x.id !== c.id);
      break;
    }
    case "execute": {
      const r = t.rules.find((x) => x.id === c.id);
      ensure(
        r?.enabled && c.orders.length,
        "Wybierz aktywną regułę i zamówienia.",
      );
      const selected = orders.filter((o) => c.orders.includes(o.key));
      ensure(
        selected.every((o) => matchesRule(r, o, old.assigned[o.key] || "")),
        "Warunki się zmieniły. Odśwież podgląd.",
      );
      return applyRules(old, selected, "manual", actor, now, c.id, pending);
    }
    default:
      throw Error("Nieznana operacja.");
  }
  return { ...old, tools: next };
}
