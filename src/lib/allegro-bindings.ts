export type Choice = { id: string; name: string };
export type Binding = {
  scope: "account" | "category" | "product";
  store: string;
  source: Choice;
  category?: Choice;
  shipping?: Choice;
  person?: Choice;
  producer?: Choice;
  template?: Choice;
};
export type BindingSet = {
  seller: Choice;
  version: string;
  rules: Binding[];
  canManage?: boolean;
};
export const bindingKey = (r: Binding) =>
  JSON.stringify([r.scope, r.store, r.source.id]);
export const fields = [
  "category",
  "shipping",
  "person",
  "producer",
  "template",
] as const;

export function parseRules(input: unknown): Binding[] {
  const keys = new Set<string>();
  const invalid = () => {
    throw new Error(
      "Sprawdź zakres i wartości powiązań. Każda pozycja może wystąpić tylko raz.",
    );
  };
  function choice(value: any): Choice {
    if (
      !value ||
      typeof value.id !== "string" ||
      typeof value.name !== "string" ||
      !value.id.trim() ||
      !value.name.trim() ||
      value.id.length > 200 ||
      value.name.length > 500
    )
      return invalid();
    return { id: value.id.trim(), name: value.name.trim() };
  }
  if (!Array.isArray(input) || input.length > 2000) return invalid();
  return input.map((row) => {
    if (!row || !["account", "category", "product"].includes(row.scope))
      return invalid();
    const account = row.scope === "account";
    if (
      !account &&
      (typeof row.store !== "string" || !/^[\w-]{1,150}$/.test(row.store))
    )
      return invalid();
    const rule: Binding = {
      scope: row.scope,
      store: account ? "" : row.store,
      source: account ? { id: "*", name: "Całe konto" } : choice(row.source),
    };
    for (const field of fields)
      if (row[field]) rule[field] = choice(row[field]);
    if (
      !fields.some((field) => rule[field]) ||
      (rule.category && !/^\d{1,30}$/.test(rule.category.id)) ||
      (rule.producer && rule.producer.name.length > 50) ||
      [rule.shipping, rule.person, rule.producer].some(
        (value) => value && !/^[\w-]{1,100}$/.test(value.id),
      )
    )
      return invalid();
    const key = bindingKey(rule);
    if (keys.has(key)) return invalid();
    keys.add(key);
    return rule;
  });
}

// Inherit each field separately, from the most specific match.
export function listingDefaults(
  rules: Binding[],
  store: string,
  product: Record<string, unknown>,
) {
  const first = Array.isArray(product.categories)
    ? product.categories[0]
    : undefined;
  const category = String(
    first?.id ?? first?.slug ?? first?.name ?? first ?? "",
  ).trim();
  const matches = [
    rules.find(
      (r) =>
        r.scope === "product" &&
        r.store === store &&
        r.source.id === String(product.id),
    ),
    rules.find(
      (r) =>
        r.scope === "category" && r.store === store && r.source.id === category,
    ),
    rules.find((r) => r.scope === "account"),
  ];
  const pick = (field: (typeof fields)[number]) =>
    matches.find((r) => r?.[field])?.[field]?.id;
  return {
    categoryId: pick("category") || "",
    shippingRatesId: pick("shipping") || "",
    responsiblePersonId: pick("person") || "",
    responsibleProducerId: pick("producer"),
    templateId: pick("template"),
  };
}
