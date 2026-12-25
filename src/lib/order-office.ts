import {
  applyRules,
  updateTools,
  usesStatus,
  type Tools,
  type ToolCommand,
} from "./order-tools.ts";
export const sections = {
  faktury: "Faktury",
  zwroty: "Zwroty",
  klienci: "Klienci",
  statusy: "Statusy zamówień",
};
export type Section = keyof typeof sections;
export const colors = [
  "blue",
  "cyan",
  "green",
  "gold",
  "orange",
  "red",
  "purple",
  "magenta",
  "default",
];
export const stages = [
  "Zgłoszony",
  "Odebrany",
  "Zaakceptowany",
  "Odrzucony",
  "Zamknięty",
];
export type SourceOrder = {
  id: string | number;
  number?: string;
  email?: string;
  phone?: string;
  created_at?: string;
  currency?: string;
  total?: string | number;
  total_tax?: string;
  billing?: Record<string, string>;
  shipping?: Record<string, string>;
  date_paid?: string | null;
  is_paid?: boolean;
  shipping_method?: string;
  payment_method?: string;
  items?: {
    id?: string;
    name: string;
    sku?: string;
    quantity: number;
    total?: string | number;
    total_tax?: string | number;
  }[];
};
export type Order = {
  shipping: string;
  payment: string;
  paid: boolean;
  created: string;
  delivery: string;
  key: string;
  store: string;
  number: string;
  channel: string;
  provider: string;
  customer: string;
  address: string;
  email: string;
  phone: string;
  taxId: string;
  currency: string;
  gross: number;
  tax: number | null;
  items: {
    key: string;
    name: string;
    qty: number;
    sourceAmount: number | null;
    sku: string;
  }[];
  date: string;
  id: string;
};
export function normalize(
  o: SourceOrder,
  provider: string,
  store: string,
  channel = "",
): Order {
  const b = o.billing ?? {};
  const ship = o.shipping ?? {};
  const cents = (x: unknown) =>
    x == null || String(x).trim() === "" ? null : Math.round(Number(x) * 100);
  return {
    key: JSON.stringify([provider, store, String(o.id)]),
    id: String(o.id),
    number: String(o.number || o.id),
    store,
    channel,
    provider,
    created: String(o.created_at || ""),
    delivery: [
      ship.first_name,
      ship.last_name,
      ship.company,
      ship.address_1,
      ship.address_2,
      ship.postcode,
      ship.city,
      ship.country,
    ]
      .filter(Boolean)
      .join(" "),
    shipping: String(o.shipping_method || ""),
    payment: String(o.payment_method || ""),
    paid: !!o.date_paid || o.is_paid === true,
    customer:
      b.company ||
      [b.first_name, b.last_name].filter(Boolean).join(" ") ||
      o.email ||
      "—",
    address: [b.address_1, b.address_2, b.postcode, b.city, b.country]
      .filter(Boolean)
      .join(" "),
    email: (o.email || b.email || "").trim().toLowerCase(),
    phone: o.phone || b.phone || "",
    taxId: b.nip || b.vat_id || "",
    currency: String(o.currency || "").toUpperCase(),
    gross: cents(o.total) ?? -1,
    tax: cents(o.total_tax),
    date: String(o.created_at || "").slice(0, 10),
    items: (o.items || []).map((l, i) => ({
      key: JSON.stringify([l.id ?? i, l.sku || "", l.name]),
      name: l.name,
      qty: Number(l.quantity),
      sourceAmount: cents(l.total),
      sku: String(l.sku || ""),
    })),
  };
}
export type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  note: string;
  group: string;
  archived: boolean;
};
export type Status = {
  id: string;
  name: string;
  group: string;
  color: string;
  publicName: string;
  description: string;
};
type Base = {
  id: string;
  order: string;
  number: string;
  customer: string;
  created: string;
  actor: string;
  currency: string;
  gross: number;
  note: string;
};
export type Invoice = Base & {
  original: string;
  seller: string;
  buyer: string;
  tax: number;
  paid: boolean;
  lines: string;
  due: string;
};
export type ReturnCase = Base & {
  kind: string;
  items: { key: string; name: string; qty: number }[];
  stage: string;
  tracking: string;
  refund: boolean;
  history: { at: string; actor: string; stage: string; note: string }[];
};
export type Office = {
  tools?: Tools;
  faktury: Invoice[];
  zwroty: ReturnCase[];
  klienci: Profile[];
  statusy: Status[];
  assigned: Record<string, string>;
};
export type Snapshot = Office & { version: string; canManage: boolean };
export const emptyOffice = (): Office => ({
  faktury: [],
  zwroty: [],
  klienci: [],
  assigned: {},
  statusy: ["Nowe", "W realizacji", "Gotowe do wysyłki", "Wysłane"].map(
    (name, i) => ({
      id: "s" + i,
      name,
      publicName: name,
      group: "Realizacja",
      description: "",
      color: ["blue", "orange", "cyan", "green"][i],
    }),
  ),
});
export type Command =
  | ToolCommand
  | {
      action: "invoice";
      order: string;
      expectedGross: number;
      currency: string;
      seller: string;
      buyer: string;
      series: string;
      lines: string;
      tax: number;
      due: string;
    }
  | { action: "correct"; id: string; gross: number; tax: number; note: string }
  | { action: "paid"; id: string }
  | {
      action: "return";
      order: string;
      expectedGross: number;
      currency: string;
      kind: string;
      items: { key: string; qty: number }[];
      gross: number;
      note: string;
      tracking: string;
    }
  | {
      action: "progress";
      id: string;
      stage: string;
      note: string;
      refund: boolean;
      tracking: string;
    }
  | { action: "client"; profile: Profile }
  | { action: "status"; status: Status }
  | { action: "move"; id: string; direction: number }
  | { action: "delete"; id: string }
  | { action: "assign"; orders: string[]; status: string };
export const commandSections: Record<Command["action"], Section> = {
  rule: "statusy",
  template: "statusy",
  removeTool: "statusy",
  moveRule: "statusy",
  execute: "statusy",
  preferences: "statusy",
  invoice: "faktury",
  correct: "faktury",
  paid: "faktury",
  return: "zwroty",
  progress: "zwroty",
  client: "klienci",
  status: "statusy",
  assign: "statusy",
  move: "statusy",
  delete: "statusy",
};
function check(v: unknown, msg = "Nieprawidłowe dane."): asserts v {
  if (!v) throw Error(msg);
}
function field(s: string, max = 200, required = false) {
  check(
    typeof s === "string" && s.length <= max && (!required || s.trim()),
    "Uzupełnij wymagane pola i sprawdź ich długość.",
  );
  return s.trim();
}
function amount(n: number, max: number) {
  check(
    Number.isSafeInteger(n) && n >= 0 && n <= max,
    "Kwota poza dostępnym zakresem.",
  );
  return n;
}
export function refs(c: Command): string[] {
  const keys =
    c.action === "assign" || c.action === "execute"
      ? c.orders
      : c.action === "invoice" || c.action === "return"
        ? [c.order]
        : [];
  check(
    Array.isArray(keys) &&
      keys.length <= 100 &&
      keys.every((k) => typeof k === "string" && k.length < 500),
  );
  return [...new Set(keys)];
}
export function changeOffice(
  old: Office,
  c: Command,
  orders: Order[],
  actor: string,
  now = new Date().toISOString(),
  pending?: import("./slack-events.ts").SlackDispatch[],
): Office {
  const byKey = new Map(orders.map((o) => [o.key, o]));
  check(
    refs(c).every((key) => byKey.has(key)),
    "Nie znaleziono zamówienia. Odśwież dane.",
  );
  const year = new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
  }).format(new Date(now));
  function number(prefix: string, rows: Base[]) {
    const base = prefix + "/" + year + "/";
    return (
      base +
      String(rows.filter((r) => r.id.startsWith(base)).length + 1).padStart(
        5,
        "0",
      )
    );
  }
  const stamp = { created: now, actor };
  switch (c.action) {
    case "rule":
    case "template":
    case "removeTool":
    case "moveRule":
    case "execute":
    case "preferences":
      return updateTools(old, c, orders, actor, now, pending);
    case "invoice":
    case "return": {
      const o = byKey.get(c.order)!;
      check(
        /^[A-Z]{3}$/.test(o.currency) &&
          Number.isSafeInteger(o.gross) &&
          o.gross >= 0,
        "Brak poprawnej kwoty lub waluty zamówienia.",
      );
      check(
        c.expectedGross === o.gross && c.currency === o.currency,
        "Kwota zamówienia zmieniła się. Odśwież dane.",
      );
      const common = {
        ...stamp,
        order: o.key,
        number: o.number,
        customer: o.customer,
        currency: o.currency,
      };
      if (c.action === "invoice") {
        const prefix = field(c.series, 12, true).toUpperCase();
        check(
          /^[A-Z0-9_-]+$/.test(prefix) && prefix !== "KOR",
          "Nieprawidłowa seria faktur.",
        );
        check(
          !old.faktury.some((r) => r.order === o.key),
          "To zamówienie ma już fakturę.",
        );
        check(
          !c.due ||
            (/^\d{4}-\d{2}-\d{2}$/.test(c.due) &&
              new Date(c.due).toISOString().slice(0, 10) === c.due),
          "Sprawdź termin.",
        );
        const doc: Invoice = {
          ...common,
          id: number(prefix, old.faktury),
          seller: field(c.seller, 600, true),
          buyer: field(c.buyer, 600, true),
          gross: o.gross,
          tax: amount(c.tax, o.gross),
          lines: field(c.lines, 20000, true),
          due: field(c.due, 10),
          original: "",
          note: "",
          paid: false,
        };
        return { ...old, faktury: [doc, ...old.faktury] };
      }
      check(
        ["Zwrot", "Reklamacja", "Wymiana"].includes(c.kind) &&
          Array.isArray(c.items) &&
          c.items.length > 0 &&
          c.items.length <= 500,
        "Wybierz pozycje zgłoszenia.",
      );
      const prior = old.zwroty.filter(
        (r) => r.order === o.key && r.stage !== "Odrzucony",
      );
      const seen = new Set<string>();
      const items = c.items.map((i) => {
        const l = o.items.find((l) => l.key === i.key);
        const used = prior
          .flatMap((r) => r.items)
          .filter((x) => x.key === i.key)
          .reduce((a, b) => a + b.qty, 0);
        check(
          l &&
            !seen.has(i.key) &&
            Number.isSafeInteger(i.qty) &&
            i.qty > 0 &&
            i.qty <= l.qty - used,
          "Podana ilość przekracza dostępne sztuki.",
        );
        seen.add(i.key);
        return { key: l.key, name: l.name, qty: i.qty };
      });
      const note = field(c.note, 1000, true);
      const entry: ReturnCase = {
        ...common,
        id: number("RMA", old.zwroty),
        kind: c.kind,
        items,
        stage: stages[0],
        note,
        tracking: field(c.tracking),
        gross: amount(
          c.gross,
          o.gross - prior.reduce((s, r) => s + r.gross, 0),
        ),
        refund: false,
        history: [{ at: now, actor, stage: stages[0], note }],
      };
      return { ...old, zwroty: [entry, ...old.zwroty] };
    }
    case "progress": {
      const r = old.zwroty.find((r) => r.id === c.id);
      check(
        r &&
          stages.includes(c.stage) &&
          !["Odrzucony", "Zamknięty"].includes(r.stage),
        "Zgłoszenie jest zamknięte.",
      );
      check(
        typeof c.refund === "boolean" &&
          (!r.refund || c.refund) &&
          (!c.refund ||
            (["Zaakceptowany", "Zamknięty"].includes(c.stage) && r.gross > 0)),
        "Rozliczenie wymaga akceptacji i dodatniej kwoty.",
      );
      const next = {
        ...r,
        stage: c.stage,
        tracking: field(c.tracking),
        refund: c.refund,
        history: [
          ...r.history,
          { at: now, actor, stage: c.stage, note: field(c.note, 1000) },
        ],
      };
      return { ...old, zwroty: old.zwroty.map((x) => (x === r ? next : x)) };
    }
    case "paid":
    case "correct": {
      const r = old.faktury.find((x) => x.id === c.id);
      check(r && !r.original, "Nie znaleziono faktury źródłowej.");
      if (c.action === "paid")
        return {
          ...old,
          faktury: old.faktury.map((x) =>
            x === r ? { ...x, paid: !r.paid } : x,
          ),
        };
      const prior = old.faktury.filter((x) => x.original === r.id);
      const gross = r.gross + prior.reduce((a, x) => a + x.gross, 0),
        tax = r.tax + prior.reduce((a, x) => a + x.tax, 0);
      check(
        amount(c.gross, gross) > 0 &&
          amount(c.tax, Math.min(tax, c.gross)) >= 0 &&
          gross - c.gross >= tax - c.tax,
        "Sprawdź kwotę korekty i VAT.",
      );
      const doc = {
        ...r,
        ...stamp,
        id: number("KOR", old.faktury),
        original: r.id,
        note: field(c.note, 1000, true),
        gross: -c.gross,
        tax: -c.tax,
        paid: false,
        due: "",
      };
      return { ...old, faktury: [doc, ...old.faktury] };
    }
    case "client": {
      const p = c.profile;
      const email = field(p.email, 254).toLowerCase();
      check(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Sprawdź adres e-mail.",
      );
      check(!p.id || old.klienci.some((x) => x.id === p.id));
      check(
        !email || !old.klienci.some((x) => x.id !== p.id && x.email === email),
        "Taki e-mail jest już w kartotece.",
      );
      const profile = {
        id: p.id || crypto.randomUUID(),
        name: field(p.name, 200, true),
        email,
        phone: field(p.phone, 40),
        taxId: field(p.taxId, 40),
        address: field(p.address, 500),
        group: field(p.group, 80),
        note: field(p.note, 1000),
        archived: p.archived === true,
      };
      return {
        ...old,
        klienci: [profile, ...old.klienci.filter((x) => x.id !== p.id)],
      };
    }
    case "status": {
      const s = c.status,
        name = field(s.name, 30, true);
      check(
        colors.includes(s.color) &&
          (!s.id || old.statusy.some((x) => x.id === s.id)),
      );
      check(
        !old.statusy.some(
          (x) => x.id !== s.id && x.name.toLowerCase() === name.toLowerCase(),
        ),
        "Nazwa statusu już istnieje.",
      );
      const status = {
        id: s.id || crypto.randomUUID(),
        name,
        group: field(s.group, 80),
        color: s.color,
        publicName: field(s.publicName, 80),
        description: field(s.description, 500),
      };
      return {
        ...old,
        statusy: s.id
          ? old.statusy.map((x) => (x.id === s.id ? status : x))
          : [...old.statusy, status],
      };
    }
    case "move":
    case "delete": {
      const list = [...old.statusy],
        i = list.findIndex((s) => s.id === c.id);
      check(i >= 0);
      if (c.action === "delete") {
        check(
          !usesStatus(old.tools, c.id),
          "Status jest używany w ustawieniach lub automatyzacji.",
        );
        check(
          !Object.values(old.assigned).includes(c.id),
          "Najpierw zmień status przypisanych zamówień.",
        );
        list.splice(i, 1);
      } else {
        const j = i + c.direction;
        check(Math.abs(c.direction) === 1 && list[j]);
        [list[i], list[j]] = [list[j], list[i]];
      }
      return { ...old, statusy: list };
    }
    case "assign": {
      check(
        c.orders.length > 0 &&
          (c.status === "" || old.statusy.some((s) => s.id === c.status)),
        "Wybierz zamówienia i status.",
      );
      const assigned = { ...old.assigned };
      for (const key of c.orders) {
        if (c.status) assigned[key] = c.status;
        else delete assigned[key];
      }
      return applyRules(
        { ...old, assigned },
        refs(c)
          .filter((k) => (old.assigned[k] || "") !== c.status)
          .map((k) => byKey.get(k)!),
        "status",
        actor,
        now,
        "",
        pending,
      );
    }
    default:
      throw Error("Nieznana operacja.");
  }
}
