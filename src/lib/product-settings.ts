import {
  evaluate,
  parseRules,
  ruleIssue,
  type Rule,
  type Run,
} from "./product-automations.ts";

export const kinds = {
  catalog: ["Katalogi", "katalog"],
  warehouse: ["Magazyny", "magazyn"],
  price: ["Grupy cenowe", "grupę cenową"],
  field: ["Pola dodatkowe", "pole dodatkowe"],
  tag: ["Tagi", "tag"],
} as const;
export type Kind = keyof typeof kinds;
export const formats = {
  text: "Tekst",
  long: "Długi tekst",
  number: "Liczba",
  date: "Data",
  choice: "Lista wyboru",
};
export type Entry = {
  id: string;
  kind: Kind;
  name: string;
  archived?: boolean;
  links?: string[];
  currency?: string;
  threshold?: number;
  address?: string;
  format?: keyof typeof formats;
  options?: string[];
  required?: boolean;
};
export type Settings = { defaultId: string; entries: Entry[]; rules?: Rule[] };
export type Values = {
  runs?: Run[];
  catalog: string;
  tags: string[];
  fields: Record<string, string | number>;
  locations: Record<string, string>;
};
export type Snapshot = {
  settings: Settings;
  version: string;
  canManage: boolean;
  values?: Values;
  itemVersion?: string;
};
export const initialSettings: Settings = {
  defaultId: "catalog-main",
  entries: [
    { id: "catalog-main", kind: "catalog", name: "Katalog główny" },
    {
      id: "warehouse-main",
      kind: "warehouse",
      name: "Magazyn główny",
      threshold: 0,
    },
    {
      id: "price-main",
      kind: "price",
      name: "Cena podstawowa",
      currency: "PLN",
    },
  ],
};
export function linked(catalog: Entry, entry: Entry) {
  return (
    entry.kind !== "catalog" &&
    !entry.archived &&
    (!catalog.links || catalog.links.includes(entry.id))
  );
}
function check(
  test: unknown,
  message = "Nieprawidłowe dane ustawień.",
): asserts test {
  if (!test) throw new Error(message);
}
function label(value: unknown, max = 80): string {
  check(
    typeof value === "string" && value.trim() && value.length <= max,
    "Uzupełnij nazwę lub skróć wpis.",
  );
  return value.trim();
}
function ids(input: unknown): string[] {
  check(
    Array.isArray(input) &&
      input.every((id) => typeof id === "string") &&
      new Set(input).size === input.length,
  );
  return input;
}
export function parseSettings(next: Settings, current: Settings): Settings {
  check(
    Array.isArray(next?.entries) && next.entries.length <= 500,
    "Katalog może zawierać do 500 ustawień.",
  );
  const names = new Set<string>();
  const entries = next.entries.map((row) => {
    check(
      row &&
        typeof row.id === "string" &&
        /^[a-z][a-z0-9-]{1,63}$/.test(row.id) &&
        !Object.hasOwn(Object.prototype, row.id) &&
        typeof row.kind === "string" &&
        Object.hasOwn(kinds, row.kind),
    );
    const previous = current.entries.find((e) => e.id === row.id);
    check(!previous || previous.kind === row.kind);
    const e: Entry = {
      id: row.id,
      kind: row.kind,
      name: label(row.name),
      archived: row.archived === true,
    };
    const key = e.kind + ":" + e.name.toLocaleLowerCase("pl");
    check(
      !names.has(key),
      "Ta nazwa jest już używana. Sprawdź również archiwum.",
    );
    names.add(key);
    if (e.kind === "catalog" && row.links != null) e.links = ids(row.links);
    if (e.kind === "warehouse") {
      check(
        Number.isSafeInteger(row.threshold) && row.threshold! >= 0,
        "Podaj nieujemny próg stanu.",
      );
      e.threshold = row.threshold;
      if (row.address) e.address = label(row.address, 200);
    }
    if (e.kind === "price") {
      check(
        typeof row.currency === "string" &&
          /^[A-Z]{3}$/.test(row.currency) &&
          (!previous || previous.currency === row.currency),
      );
      e.currency = row.currency;
    }
    if (e.kind === "field") {
      check(
        typeof row.format === "string" &&
          Object.hasOwn(formats, row.format) &&
          (!previous || previous.format === row.format),
      );
      e.format = row.format;
      e.required = !!row.required;
      if (e.format === "choice") {
        check(
          Array.isArray(row.options) &&
            row.options.length > 0 &&
            row.options.length <= 100,
          "Dodaj od 1 do 100 wartości.",
        );
        e.options = ids(row.options.map((x) => label(x)));
      }
    }
    return e;
  });
  const all = new Map(entries.map((e) => [e.id, e]));
  check(
    entries.length === all.size && current.entries.every((e) => all.has(e.id)),
  );
  for (const entry of entries)
    check(
      !entry.links ||
        entry.links.every(
          (id) => all.has(id) && all.get(id)?.kind !== "catalog",
        ),
    );
  const catalog = all.get(next.defaultId);
  check(
    catalog?.kind === "catalog" && !catalog.archived,
    "Wybierz aktywny katalog domyślny.",
  );
  const settings: Settings = { defaultId: next.defaultId, entries };
  if (current.rules)
    settings.rules = current.rules.map((rule) =>
      rule.enabled && ruleIssue(rule, settings)
        ? { ...rule, enabled: false }
        : rule,
    );
  return settings;
}
export function parseValues(
  input: Values,
  settings: Settings,
  previous?: Values,
): Values {
  const catalog = settings.entries.find(
    (e) => e.kind === "catalog" && !e.archived && e.id === input?.catalog,
  );
  check(catalog, "Wybierz aktywny katalog.");
  const available = settings.entries.filter((e) => linked(catalog, e));
  const tags = ids(input.tags);
  check(
    tags.every((id) => available.some((e) => e.kind === "tag" && e.id === id)),
  );
  const fields = { ...previous?.fields },
    locations = { ...previous?.locations };
  for (const e of available) {
    if (e.kind === "tag") continue;
    const value = input.fields?.[e.id];
    if (e.kind === "warehouse") {
      const location = input.locations?.[e.id];
      if (location) locations[e.id] = label(location, 80);
      else delete locations[e.id];
    }
    if (
      value == null ||
      value === "" ||
      (typeof value === "string" && !value.trim())
    ) {
      check(!e.required, "Uzupełnij pole „" + e.name + "”.");
      delete fields[e.id];
      continue;
    }
    const error = "Sprawdź wartość pola „" + e.name + "”.";
    if (e.kind === "warehouse")
      check(Number.isSafeInteger(value) && Number(value) >= 0, error);
    else if (e.kind === "price")
      check(
        typeof value === "number" &&
          value >= 0 &&
          Number.isSafeInteger(Math.round(value * 100)) &&
          Number(value.toFixed(2)) === value,
        error,
      );
    else if (e.format === "number") check(Number.isFinite(value), error);
    else {
      check(
        typeof value === "string" &&
          value.length <= (e.format === "long" ? 4000 : 255),
        error,
      );
      if (e.format === "date")
        check(
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
            Number.isFinite(Date.parse(value)) &&
            new Date(value).toISOString().slice(0, 10) === value,
          error,
        );
      if (e.format === "choice") check(e.options?.includes(value), error);
    }
    fields[e.id] = value;
  }
  return {
    catalog: catalog.id,
    tags: [
      ...tags,
      ...(previous?.tags || []).filter(
        (id) => !available.some((e) => e.id === id),
      ),
    ],
    fields,
    locations,
  };
}

export function simulate(
  settings: Settings,
  input: Values,
  previous?: Values,
  manual?: string,
  pending?: import('./slack-events.ts').SlackDispatch[],
) {
  const submitted = parseValues(input, settings, previous);
  const { next, names } = evaluate(settings, submitted, previous, manual, pending);
  const visible = new Set(
    settings.entries
      .filter(
        (e) =>
          e.kind === "tag" &&
          linked(
            settings.entries.find((c) => c.id === next.catalog)!,
            e,
          ),
      )
      .map((e) => e.id),
  );
  const values = parseValues(
    { ...next, tags: next.tags.filter((tag) => visible.has(tag)) },
    settings,
    previous,
  );
  return { submitted, values, names };
}

export function updateSnapshot(
  snapshot: Snapshot,
  input: Snapshot & { rules?: Rule[]; manual?: string },
  product: boolean,
  pending?: import('./slack-events.ts').SlackDispatch[],
) {
  check(snapshot.canManage, "Brak uprawnień do zapisu.");
  check(
    snapshot.version === input.version &&
      (!product || snapshot.itemVersion === input.itemVersion),
    "Dane zmieniły się w innej karcie. Odśwież widok przed zapisem.",
  );
  if (product) {
    check(input.values);
    const { values, names } = simulate(
      snapshot.settings,
      input.values,
      snapshot.values,
      input.manual,
      pending,
    );
    const runs = snapshot.values?.runs || [];
    if (names.length || runs.length)
      values.runs = names.length
        ? [{ at: new Date().toISOString(), names }, ...runs].slice(0, 10)
        : runs;
    return {
      ...snapshot,
      values,
    };
  }
  return {
    ...snapshot,
    settings:
      input.rules !== undefined
        ? {
            ...snapshot.settings,
            rules: parseRules(input.rules, snapshot.settings),
          }
        : parseSettings(input.settings, snapshot.settings),
  };
}
