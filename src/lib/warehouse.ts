import type { Entry } from "./product-settings.ts";

export const types = {
  PZ: "Przyjęcie zewnętrzne",
  WZ: "Wydanie zewnętrzne",
  PW: "Przyjęcie wewnętrzne",
  RW: "Rozchód wewnętrzny",
  MM: "Przesunięcie międzymagazynowe",
  IN: "Inwentaryzacja",
  DS: "Dostawa",
  FF: "Dostawa do fulfillmentu",
};
export type Kind = keyof typeof types;
export type Product = { id: string; name: string; sku: string };
export type Line = Product & {
  qty: number;
  price: number;
  before?: number;
  actual?: number;
  delta?: number;
  amount?: number;
};
export type Draft = {
  kind: Kind;
  site: string;
  target: string;
  partner: string;
  due: string;
  note: string;
  extra: number;
  lines: Line[];
};
export type RecordEntry = Draft & {
  number: string;
  created: string;
  author: string;
  closed?: string;
  closedBy?: string;
  cancelled?: boolean;
  source?: string;
};
export type Book = {
  records: RecordEntry[];
  prefixes: Partial<Record<Kind, string>>;
  footer: string;
};
export type Change =
  | { action: "create"; draft: Draft }
  | { action: "finish" | "cancel"; number: string; actual?: number[] }
  | { action: "settings"; prefixes: Book["prefixes"]; footer: string };
export type Snapshot = {
  book: Book;
  sites: Entry[];
  version: string;
  canManage: boolean;
};
export const emptyBook = (): Book => ({
  records: [],
  prefixes: {},
  footer: "",
});
export const incoming = (k: Kind) => ["PZ", "PW", "DS"].includes(k);
export const planned = (k: Kind) => ["DS", "FF", "IN"].includes(k);
export const day = (date: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(
    new Date(date),
  );
export type Balance = Product & { qty: number; amount: number };
export function balances(book: Book, site: string, until = "") {
  const rows = new Map<string, Balance>();
  for (const r of book.records) {
    if (
      !r.closed ||
      r.cancelled ||
      r.kind === "DS" ||
      r.kind === "FF" ||
      (r.site !== site && r.target !== site) ||
      (until && day(r.closed) > until)
    )
      continue;
    const sign = r.site === site ? 1 : -1;
    for (const l of r.lines) {
      const prev = rows.get(l.id);
      rows.set(l.id, {
        id: l.id,
        name: l.name,
        sku: l.sku,
        qty: (prev?.qty ?? 0) + sign * l.delta!,
        amount: (prev?.amount ?? 0) + sign * l.amount!,
      });
    }
  }
  return rows;
}
function str(s: string, max = 200) {
  if (typeof s !== "string" || s.length > max)
    throw Error("Nieprawidłowa długość pola.");
  return s.trim();
}
function integer(n: number, min = 0, max = 1000000) {
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw Error("Sprawdź ilości i ceny pozycji.");
  return n;
}
export function updateBook(
  book: Book,
  change: Change,
  sites: Entry[],
  user: string,
  now = new Date().toISOString(),
): Book {
  const kinds = Object.keys(types) as Kind[];
  if (change.action === "settings") {
    const prefixes: Book["prefixes"] = {};
    for (const k of kinds) {
      const prefix = str(change.prefixes[k] ?? k, 12).toUpperCase();
      if (
        !/^[A-Z0-9_-]+$/.test(prefix) ||
        Object.values(prefixes).includes(prefix)
      )
        throw Error("Podaj różne prefiksy z liter A–Z, cyfr, - lub _.");
      prefixes[k] = prefix;
    }
    return { ...book, prefixes, footer: str(change.footer, 500) };
  }
  const records = [...book.records];
  function append(d: Draft, source?: string) {
    const base =
      (book.prefixes[d.kind] || d.kind) + "/" + day(now).slice(0, 4) + "/";
    const seq = records.filter((r) => r.number.startsWith(base)).length + 1;
    const r: RecordEntry = {
      ...d,
      number: base + String(seq).padStart(5, "0"),
      created: now,
      author: user,
      source,
    };
    records.push(r);
    return r;
  }
  let r: RecordEntry;
  if (change.action === "create") {
    const d = change.draft;
    const { kind, site } = d;
    if (
      !kinds.includes(kind) ||
      !Array.isArray(d.lines) ||
      !d.lines.length ||
      d.lines.length > 500
    )
      throw Error("Wybierz typ i od 1 do 500 pozycji.");
    const target = kind === "MM" ? str(d.target) : "";
    const allowed = (id: string) =>
      sites.some((s) => s.id === id && !s.archived);
    if (
      !allowed(site) ||
      (kind === "MM" && (!allowed(target) || target === site))
    )
      throw Error("Sprawdź magazyny źródłowy i docelowy.");
    const partner = str(d.partner);
    if ((kind === "DS" || kind === "FF") && !partner)
      throw Error("Podaj kontrahenta.");
    const due = str(d.due);
    if (
      due &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(due) ||
        !Number.isFinite(Date.parse(due)) ||
        new Date(due).toISOString().slice(0, 10) !== due)
    )
      throw Error("Sprawdź termin.");
    const stock = balances(book, site);
    const lines = d.lines.map((l) => {
      const id = str(l.id, 500),
        name = str(l.name, 500),
        sku = str(l.sku);
      if (!id || !name) throw Error("Brak produktu.");
      const qty = kind === "IN" ? (stock.get(id)?.qty ?? 0) : integer(l.qty, 1);
      const price =
        incoming(kind) || kind === "IN" ? integer(l.price, 0, 100000000) : 0;
      return { id, name, sku, qty, price };
    });
    if (new Set(lines.map((l) => l.id)).size !== lines.length)
      throw Error("Produkt występuje więcej niż raz.");
    r = append({
      kind,
      site,
      target,
      partner,
      due,
      note: str(d.note, 500),
      extra: incoming(kind) ? integer(d.extra, 0, 100000000) : 0,
      lines,
    });
    if (planned(kind)) return { ...book, records };
  } else {
    const index = records.findIndex((x) => x.number === change.number);
    const old = records[index];
    if (!old || old.closed || !["cancel", "finish"].includes(change.action))
      throw Error("Operacja niedostępna.");
    r = records[index] = { ...old, closed: now, closedBy: user };
    if (change.action === "cancel") {
      r.cancelled = true;
      return { ...book, records };
    }
    if (!sites.some((s) => s.id === r.site && !s.archived))
      throw Error("Magazyn jest nieaktywny.");
    if (
      !Array.isArray(change.actual) ||
      change.actual.length !== r.lines.length
    )
      throw Error("Uzupełnij wszystkie ilości.");
    const counts = change.actual;
    r.lines = r.lines.map((l, i) => ({ ...l, actual: integer(counts[i]) }));
    if (r.kind !== "IN") {
      const lines = r.lines
        .filter((l) => l.actual)
        .map((l) => ({ ...l, qty: l.actual! }));
      if (!lines.length) throw Error("Podaj przyjętą lub wydaną ilość.");
      r = append(
        { ...r, kind: r.kind === "DS" ? "PZ" : "WZ", lines },
        r.number,
      );
    }
  }
  const stock = balances(book, r.site);
  const total = r.lines.reduce((a, l) => a + l.qty, 0);
  let units = 0,
    allocated = 0;
  r.lines = r.lines.map((l) => {
    const row = stock.get(l.id);
    const before = row?.qty ?? 0;
    if (r.kind === "IN" && before !== l.qty)
      throw Error(
        "Stan zmienił się podczas spisu. Anuluj spis i rozpocznij nowy.",
      );
    const delta =
      r.kind === "IN" ? l.actual! - before : incoming(r.kind) ? l.qty : -l.qty;
    if (before + delta < 0)
      throw Error(
        "Za mało sztuk w magazynie: " + l.name + " (stan " + before + ").",
      );
    units += l.qty;
    const cumulative = total ? Math.round((r.extra * units) / total) : 0;
    const amount = incoming(r.kind)
      ? delta * l.price + cumulative - allocated
      : before
        ? Math.round((row!.amount * delta) / before)
        : delta * l.price;
    allocated = cumulative;
    if (!Number.isSafeInteger(amount + (row?.amount ?? 0)))
      throw Error("Przekroczono limit wartości magazynu.");
    return { ...l, before, delta, amount };
  });
  r.closed = now;
  r.closedBy = user;
  return { ...book, records };
}
