var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/lib/template-price.ts
function productTemplatePrice(product) {
  for (const candidate of [product.price, product.sale_price, product.regular_price]) {
    const value = typeof candidate === "number" ? candidate : typeof candidate === "string" && candidate.trim() ? Number(candidate.replace(/[\s\u00a0]/g, "").replace(",", ".")) : NaN;
    if (Number.isFinite(value) && value > 0) return String(value);
  }
  return "";
}
function formatTemplatePrice(value) {
  const amount2 = productTemplatePrice({ price: value });
  return amount2 ? new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN", useGrouping: false }).format(Number(amount2)) : "";
}
var init_template_price = __esm({
  "src/lib/template-price.ts"() {
    "use strict";
  }
});

// src/lib/local-ai.ts
function isLocalAIEnvironment() {
  return import.meta.env.DEV && typeof location !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}
var init_local_ai = __esm({
  "src/lib/local-ai.ts"() {
    "use strict";
  }
});

// src/lib/slack-events.ts
function parseSlackChannel(value) {
  if (value === void 0) return;
  if (!value || typeof value.team !== "string" || !/^T[A-Z0-9]{2,30}$/.test(value.team) || typeof value.id !== "string" || !/^[CG][A-Z0-9]{2,30}$/.test(value.id) || typeof value.name !== "string" || !/^[^\s<>#]{1,100}$/u.test(value.name))
    throw Error("Wybierz prawid\u0142owy kana\u0142 Slack.");
  return { team: value.team, id: value.id, name: value.name };
}
var init_slack_events = __esm({
  "src/lib/slack-events.ts"() {
    "use strict";
  }
});

// src/lib/order-tools.ts
function matchesRule(r, o, status) {
  const contains = (s, q) => s.toLowerCase().includes(q.toLowerCase());
  return (!r.provider || r.provider === o.provider) && (!r.status || r.status === status) && (!r.paid || o.paid) && (!r.min || o.currency === r.currency && o.gross >= r.min) && (!r.product || o.items.some((i) => contains(i.name + " " + i.sku, r.product))) && contains(o.shipping, r.shipping);
}
function ensure(ok, msg = "Sprawd\u017A dane formularza.") {
  if (!ok) throw Error(msg);
}
function text(s, max = 100, required = false) {
  ensure(typeof s === "string" && s.length <= max && (!required || s.trim()));
  return s.trim();
}
function usesStatus(t, id) {
  return t?.prefs.defaultStatus === id || t?.rules.some((r) => r.status === id || r.target === id);
}
function applyRules(old, orders, event, actor, now, manualId = "", pending) {
  const t = old.tools ?? defaultTools();
  if (event === "created" && !t.prefs.defaultStatus && !t.rules.some((r) => r.enabled && r.event === "created"))
    return old;
  const assigned = { ...old.assigned }, tags = { ...t.tags }, seen = { ...t.seen }, runs = [...t.runs];
  let changed = false;
  for (const o of orders) {
    const key3 = o.key;
    if (event === "created") {
      if (seen[key3] || assigned[key3] || !Number.isFinite(Date.parse(o.created)))
        continue;
      const eligible = (since) => !!since && Date.parse(o.created) >= Date.parse(since);
      if (!eligible(t.prefs.since) && !t.rules.some(
        (r) => r.enabled && r.event === "created" && eligible(r.since)
      ))
        continue;
      seen[key3] = true;
      changed = true;
      if (t.prefs.defaultStatus && eligible(t.prefs.since))
        assigned[key3] = t.prefs.defaultStatus;
    }
    const status = assigned[key3] || "";
    for (const r of t.rules) {
      if (!r.enabled || (manualId ? r.id !== manualId : r.event !== event) || !matchesRule(r, o, status))
        continue;
      if (event === "created" && (!r.since || Date.parse(o.created) < Date.parse(r.since)))
        continue;
      const actions = [];
      if (r.target) {
        assigned[key3] = r.target;
        actions.push(old.statusy.find((s) => s.id === r.target).name);
      }
      if (r.tag) {
        tags[key3] = [.../* @__PURE__ */ new Set([...tags[key3] ?? [], r.tag])];
        actions.push("#" + r.tag);
      }
      if (r.slack) {
        actions.push("Slack #" + r.slack.name);
        pending?.push({ channel: r.slack, rule: r.name, subject: "Zam\xF3wienie " + o.number });
      }
      runs.unshift({
        id: crypto.randomUUID(),
        date: now,
        order: o.number,
        actor,
        rule: r.name,
        action: actions.join(" \xB7 ")
      });
      changed = true;
      if (r.stop) break;
    }
  }
  return changed ? {
    ...old,
    assigned,
    tools: { ...t, tags, seen, runs: runs.slice(0, 200) }
  } : old;
}
function updateTools(old, c, orders, actor, now, pending) {
  const t = old.tools ?? defaultTools();
  const valid = (id) => id === "" || old.statusy.some((s) => s.id === id);
  const next = { ...t };
  switch (c.action) {
    case "preferences": {
      const p = c.prefs;
      ensure(
        [25, 50, 100].includes(p.pageSize) && typeof p.scanner === "boolean" && valid(p.defaultStatus) && [";", ",", "	"].includes(p.separator)
      );
      next.prefs = {
        pageSize: p.pageSize,
        scanner: p.scanner,
        defaultStatus: p.defaultStatus,
        separator: p.separator,
        company: text(p.company, 300),
        footer: text(p.footer, 500),
        since: p.defaultStatus === t.prefs.defaultStatus ? t.prefs.since : p.defaultStatus ? now : void 0
      };
      break;
    }
    case "rule": {
      const r = c.rule;
      const prev = t.rules.find((x) => x.id === r.id);
      ensure(
        (r.id === "" || prev) && typeof r.event === "string" && Object.hasOwn(events, r.event) && valid(r.status) && valid(r.target) && ["", "woocommerce", "prestashop", "allegro"].includes(r.provider)
      );
      ensure(
        typeof r.enabled === "boolean" && typeof r.paid === "boolean" && typeof r.stop === "boolean" && Number.isSafeInteger(r.min) && r.min >= 0 && typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency)
      );
      const tag = text(r.tag, 40);
      const slack = parseSlackChannel(r.slack);
      ensure(r.target || tag || slack, "Wybierz status, tag lub kana\u0142 Slack.");
      const rule = {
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
        ...slack ? { slack } : {},
        target: r.target,
        stop: r.stop,
        since: prev?.enabled && prev.event === r.event ? prev.since : now
      };
      next.rules = prev ? t.rules.map((x) => x === prev ? rule : x) : [...t.rules, rule];
      ensure(next.rules.length <= 100, "Limit 100 regu\u0142.");
      break;
    }
    case "template": {
      const p = c.template, prev = t.templates.find((x) => x.id === p.id);
      ensure(
        (p.id === "" || prev) && ["csv", "print"].includes(p.format) && ["rows", "cards", "products"].includes(p.layout)
      );
      ensure(
        Array.isArray(p.columns) && p.columns.length && p.columns.every(
          (k) => typeof k === "string" && Object.hasOwn(fields, k)
        ) && new Set(p.columns).size === p.columns.length,
        "Wybierz kolumny."
      );
      const template = {
        id: prev?.id ?? crypto.randomUUID(),
        name: text(p.name, 80, true),
        format: p.format,
        layout: p.format === "csv" && p.layout === "cards" ? "rows" : p.layout,
        columns: p.layout === "products" ? ["products", "quantity"] : p.columns,
        footer: text(p.footer, 500)
      };
      next.templates = prev ? t.templates.map((x) => x === prev ? template : x) : [...t.templates, template];
      ensure(next.templates.length <= 100, "Limit 100 szablon\xF3w.");
      break;
    }
    case "moveRule": {
      const rows = [...t.rules], i = rows.findIndex((x) => x.id === c.id), j = i + c.direction;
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
        "Wybierz aktywn\u0105 regu\u0142\u0119 i zam\xF3wienia."
      );
      const selected = orders.filter((o) => c.orders.includes(o.key));
      ensure(
        selected.every((o) => matchesRule(r, o, old.assigned[o.key] || "")),
        "Warunki si\u0119 zmieni\u0142y. Od\u015Bwie\u017C podgl\u0105d."
      );
      return applyRules(old, selected, "manual", actor, now, c.id, pending);
    }
    default:
      throw Error("Nieznana operacja.");
  }
  return { ...old, tools: next };
}
var events, fields, defaultTools;
var init_order_tools = __esm({
  "src/lib/order-tools.ts"() {
    "use strict";
    init_slack_events();
    events = {
      created: "Nowe zam\xF3wienie",
      status: "Zmiana statusu SellNexo",
      manual: "Uruchomienie r\u0119czne"
    };
    fields = {
      number: "Numer",
      date: "Data",
      customer: "Klient",
      email: "E-mail",
      phone: "Telefon",
      address: "Adres",
      delivery: "Adres dostawy",
      channel: "Kana\u0142",
      shipping: "Wysy\u0142ka",
      payment: "P\u0142atno\u015B\u0107",
      status: "Status SellNexo",
      products: "Produkty",
      quantity: "Sztuki",
      gross: "Brutto",
      currency: "Waluta",
      tags: "Tagi"
    };
    defaultTools = () => ({
      prefs: {
        pageSize: 50,
        scanner: false,
        defaultStatus: "",
        company: "",
        footer: "",
        separator: ";"
      },
      tags: {},
      seen: {},
      runs: [],
      rules: [],
      templates: [
        {
          id: "card",
          name: "Karta zam\xF3wienia",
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
            "currency"
          ],
          footer: ""
        },
        {
          id: "shipping",
          name: "Lista wysy\u0142kowa",
          format: "print",
          layout: "rows",
          columns: ["number", "customer", "delivery", "phone", "shipping"],
          footer: ""
        },
        {
          id: "pick",
          name: "Lista kompletacyjna",
          format: "print",
          layout: "products",
          columns: ["products", "quantity"],
          footer: ""
        },
        {
          id: "sales",
          name: "Raport sprzeda\u017Cy",
          format: "csv",
          layout: "rows",
          columns: [
            "number",
            "date",
            "channel",
            "customer",
            "products",
            "gross",
            "currency"
          ],
          footer: ""
        },
        {
          id: "emails",
          name: "Adresy e-mail kupuj\u0105cych",
          format: "csv",
          layout: "rows",
          columns: ["number", "email"],
          footer: ""
        }
      ]
    });
  }
});

// src/lib/order-office.ts
var order_office_exports = {};
__export(order_office_exports, {
  changeOffice: () => changeOffice,
  colors: () => colors,
  commandSections: () => commandSections,
  emptyOffice: () => emptyOffice,
  normalize: () => normalize,
  refs: () => refs,
  sections: () => sections,
  stages: () => stages
});
function normalize(o, provider, store, channel = "") {
  const b = o.billing ?? {};
  const ship = o.shipping ?? {};
  const cents = (x) => x == null || String(x).trim() === "" ? null : Math.round(Number(x) * 100);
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
      ship.country
    ].filter(Boolean).join(" "),
    shipping: String(o.shipping_method || ""),
    payment: String(o.payment_method || ""),
    paid: !!o.date_paid || o.is_paid === true,
    customer: b.company || [b.first_name, b.last_name].filter(Boolean).join(" ") || o.email || "\u2014",
    address: [b.address_1, b.address_2, b.postcode, b.city, b.country].filter(Boolean).join(" "),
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
      sku: String(l.sku || "")
    }))
  };
}
function check(v, msg = "Nieprawid\u0142owe dane.") {
  if (!v) throw Error(msg);
}
function field(s, max = 200, required = false) {
  check(
    typeof s === "string" && s.length <= max && (!required || s.trim()),
    "Uzupe\u0142nij wymagane pola i sprawd\u017A ich d\u0142ugo\u015B\u0107."
  );
  return s.trim();
}
function amount(n, max) {
  check(
    Number.isSafeInteger(n) && n >= 0 && n <= max,
    "Kwota poza dost\u0119pnym zakresem."
  );
  return n;
}
function refs(c) {
  const keys = c.action === "assign" || c.action === "execute" ? c.orders : c.action === "invoice" || c.action === "return" ? [c.order] : [];
  check(
    Array.isArray(keys) && keys.length <= 100 && keys.every((k) => typeof k === "string" && k.length < 500)
  );
  return [...new Set(keys)];
}
function changeOffice(old, c, orders, actor, now = (/* @__PURE__ */ new Date()).toISOString(), pending) {
  const byKey = new Map(orders.map((o) => [o.key, o]));
  check(
    refs(c).every((key3) => byKey.has(key3)),
    "Nie znaleziono zam\xF3wienia. Od\u015Bwie\u017C dane."
  );
  const year = new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    year: "numeric"
  }).format(new Date(now));
  function number(prefix, rows) {
    const base = prefix + "/" + year + "/";
    return base + String(rows.filter((r) => r.id.startsWith(base)).length + 1).padStart(
      5,
      "0"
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
      const o = byKey.get(c.order);
      check(
        /^[A-Z]{3}$/.test(o.currency) && Number.isSafeInteger(o.gross) && o.gross >= 0,
        "Brak poprawnej kwoty lub waluty zam\xF3wienia."
      );
      check(
        c.expectedGross === o.gross && c.currency === o.currency,
        "Kwota zam\xF3wienia zmieni\u0142a si\u0119. Od\u015Bwie\u017C dane."
      );
      const common = {
        ...stamp,
        order: o.key,
        number: o.number,
        customer: o.customer,
        currency: o.currency
      };
      if (c.action === "invoice") {
        const prefix = field(c.series, 12, true).toUpperCase();
        check(
          /^[A-Z0-9_-]+$/.test(prefix) && prefix !== "KOR",
          "Nieprawid\u0142owa seria faktur."
        );
        check(
          !old.faktury.some((r) => r.order === o.key),
          "To zam\xF3wienie ma ju\u017C faktur\u0119."
        );
        check(
          !c.due || /^\d{4}-\d{2}-\d{2}$/.test(c.due) && new Date(c.due).toISOString().slice(0, 10) === c.due,
          "Sprawd\u017A termin."
        );
        const doc = {
          ...common,
          id: number(prefix, old.faktury),
          seller: field(c.seller, 600, true),
          buyer: field(c.buyer, 600, true),
          gross: o.gross,
          tax: amount(c.tax, o.gross),
          lines: field(c.lines, 2e4, true),
          due: field(c.due, 10),
          original: "",
          note: "",
          paid: false
        };
        return { ...old, faktury: [doc, ...old.faktury] };
      }
      check(
        ["Zwrot", "Reklamacja", "Wymiana"].includes(c.kind) && Array.isArray(c.items) && c.items.length > 0 && c.items.length <= 500,
        "Wybierz pozycje zg\u0142oszenia."
      );
      const prior = old.zwroty.filter(
        (r) => r.order === o.key && r.stage !== "Odrzucony"
      );
      const seen = /* @__PURE__ */ new Set();
      const items = c.items.map((i) => {
        const l = o.items.find((l2) => l2.key === i.key);
        const used = prior.flatMap((r) => r.items).filter((x) => x.key === i.key).reduce((a, b) => a + b.qty, 0);
        check(
          l && !seen.has(i.key) && Number.isSafeInteger(i.qty) && i.qty > 0 && i.qty <= l.qty - used,
          "Podana ilo\u015B\u0107 przekracza dost\u0119pne sztuki."
        );
        seen.add(i.key);
        return { key: l.key, name: l.name, qty: i.qty };
      });
      const note = field(c.note, 1e3, true);
      const entry = {
        ...common,
        id: number("RMA", old.zwroty),
        kind: c.kind,
        items,
        stage: stages[0],
        note,
        tracking: field(c.tracking),
        gross: amount(
          c.gross,
          o.gross - prior.reduce((s, r) => s + r.gross, 0)
        ),
        refund: false,
        history: [{ at: now, actor, stage: stages[0], note }]
      };
      return { ...old, zwroty: [entry, ...old.zwroty] };
    }
    case "progress": {
      const r = old.zwroty.find((r2) => r2.id === c.id);
      check(
        r && stages.includes(c.stage) && !["Odrzucony", "Zamkni\u0119ty"].includes(r.stage),
        "Zg\u0142oszenie jest zamkni\u0119te."
      );
      check(
        typeof c.refund === "boolean" && (!r.refund || c.refund) && (!c.refund || ["Zaakceptowany", "Zamkni\u0119ty"].includes(c.stage) && r.gross > 0),
        "Rozliczenie wymaga akceptacji i dodatniej kwoty."
      );
      const next = {
        ...r,
        stage: c.stage,
        tracking: field(c.tracking),
        refund: c.refund,
        history: [
          ...r.history,
          { at: now, actor, stage: c.stage, note: field(c.note, 1e3) }
        ]
      };
      return { ...old, zwroty: old.zwroty.map((x) => x === r ? next : x) };
    }
    case "paid":
    case "correct": {
      const r = old.faktury.find((x) => x.id === c.id);
      check(r && !r.original, "Nie znaleziono faktury \u017Ar\xF3d\u0142owej.");
      if (c.action === "paid")
        return {
          ...old,
          faktury: old.faktury.map(
            (x) => x === r ? { ...x, paid: !r.paid } : x
          )
        };
      const prior = old.faktury.filter((x) => x.original === r.id);
      const gross = r.gross + prior.reduce((a, x) => a + x.gross, 0), tax = r.tax + prior.reduce((a, x) => a + x.tax, 0);
      check(
        amount(c.gross, gross) > 0 && amount(c.tax, Math.min(tax, c.gross)) >= 0 && gross - c.gross >= tax - c.tax,
        "Sprawd\u017A kwot\u0119 korekty i VAT."
      );
      const doc = {
        ...r,
        ...stamp,
        id: number("KOR", old.faktury),
        original: r.id,
        note: field(c.note, 1e3, true),
        gross: -c.gross,
        tax: -c.tax,
        paid: false,
        due: ""
      };
      return { ...old, faktury: [doc, ...old.faktury] };
    }
    case "client": {
      const p = c.profile;
      const email = field(p.email, 254).toLowerCase();
      check(
        !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        "Sprawd\u017A adres e-mail."
      );
      check(!p.id || old.klienci.some((x) => x.id === p.id));
      check(
        !email || !old.klienci.some((x) => x.id !== p.id && x.email === email),
        "Taki e-mail jest ju\u017C w kartotece."
      );
      const profile = {
        id: p.id || crypto.randomUUID(),
        name: field(p.name, 200, true),
        email,
        phone: field(p.phone, 40),
        taxId: field(p.taxId, 40),
        address: field(p.address, 500),
        group: field(p.group, 80),
        note: field(p.note, 1e3),
        archived: p.archived === true
      };
      return {
        ...old,
        klienci: [profile, ...old.klienci.filter((x) => x.id !== p.id)]
      };
    }
    case "status": {
      const s = c.status, name = field(s.name, 30, true);
      check(
        colors.includes(s.color) && (!s.id || old.statusy.some((x) => x.id === s.id))
      );
      check(
        !old.statusy.some(
          (x) => x.id !== s.id && x.name.toLowerCase() === name.toLowerCase()
        ),
        "Nazwa statusu ju\u017C istnieje."
      );
      const status = {
        id: s.id || crypto.randomUUID(),
        name,
        group: field(s.group, 80),
        color: s.color,
        publicName: field(s.publicName, 80),
        description: field(s.description, 500)
      };
      return {
        ...old,
        statusy: s.id ? old.statusy.map((x) => x.id === s.id ? status : x) : [...old.statusy, status]
      };
    }
    case "move":
    case "delete": {
      const list = [...old.statusy], i = list.findIndex((s) => s.id === c.id);
      check(i >= 0);
      if (c.action === "delete") {
        check(
          !usesStatus(old.tools, c.id),
          "Status jest u\u017Cywany w ustawieniach lub automatyzacji."
        );
        check(
          !Object.values(old.assigned).includes(c.id),
          "Najpierw zmie\u0144 status przypisanych zam\xF3wie\u0144."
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
        c.orders.length > 0 && (c.status === "" || old.statusy.some((s) => s.id === c.status)),
        "Wybierz zam\xF3wienia i status."
      );
      const assigned = { ...old.assigned };
      for (const key3 of c.orders) {
        if (c.status) assigned[key3] = c.status;
        else delete assigned[key3];
      }
      return applyRules(
        { ...old, assigned },
        refs(c).filter((k) => (old.assigned[k] || "") !== c.status).map((k) => byKey.get(k)),
        "status",
        actor,
        now,
        "",
        pending
      );
    }
    default:
      throw Error("Nieznana operacja.");
  }
}
var sections, colors, stages, emptyOffice, commandSections;
var init_order_office = __esm({
  "src/lib/order-office.ts"() {
    "use strict";
    init_order_tools();
    sections = {
      faktury: "Faktury",
      zwroty: "Zwroty",
      klienci: "Klienci",
      statusy: "Statusy zam\xF3wie\u0144"
    };
    colors = [
      "blue",
      "cyan",
      "green",
      "gold",
      "orange",
      "red",
      "purple",
      "magenta",
      "default"
    ];
    stages = [
      "Zg\u0142oszony",
      "Odebrany",
      "Zaakceptowany",
      "Odrzucony",
      "Zamkni\u0119ty"
    ];
    emptyOffice = () => ({
      faktury: [],
      zwroty: [],
      klienci: [],
      assigned: {},
      statusy: ["Nowe", "W realizacji", "Gotowe do wysy\u0142ki", "Wys\u0142ane"].map(
        (name, i) => ({
          id: "s" + i,
          name,
          publicName: name,
          group: "Realizacja",
          description: "",
          color: ["blue", "orange", "cyan", "green"][i]
        })
      )
    });
    commandSections = {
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
      delete: "statusy"
    };
  }
});

// src/lib/product-automations.ts
function choices(entry, action) {
  if (entry.kind === "tag") return action ? ["tag", "untag"] : ["has", "lacks"];
  if (action) {
    if (entry.kind === "warehouse") return ["locate"];
    if (entry.kind === "price") return ["set", "multiply", "add", "subtract"];
    return entry.required ? ["set"] : ["set", "clear"];
  }
  const ops = ["eq", "neq"];
  if (entry.kind !== "field" || entry.format === "number" || entry.format === "date")
    ops.push("lt", "lte", "gt", "gte");
  else if (entry.format !== "choice") ops.push("contains");
  return [...ops, "empty", "present"];
}
function targets(settings, catalogId) {
  const catalog = settings.entries.find(
    (e) => e.id === catalogId && e.kind === "catalog" && !e.archived
  );
  return catalog ? settings.entries.filter(
    (e) => e.kind !== "catalog" && !e.archived && (!catalog.links || catalog.links.includes(e.id))
  ) : [];
}
function ruleIssue(rule, settings) {
  const entries = targets(settings, rule.catalog);
  if (!entries.length)
    return "Wybierz aktywny katalog z dost\u0119pnymi ustawieniami.";
  if (rule.event === "stock" && !entries.some((e) => e.kind === "warehouse") || rule.event === "price" && !entries.some((e) => e.kind === "price") || rule.event === "tags" && !entries.some((e) => e.kind === "tag"))
    return "Wybrane zdarzenie nie jest dost\u0119pne w tym katalogu.";
  for (const [steps, action] of [
    [rule.conditions, false],
    [rule.actions, true]
  ]) {
    for (const step of steps) {
      const entry = entries.find((e) => e.id === step.target);
      if (!entry || !choices(entry, action).includes(step.op))
        return "Sprawd\u017A pola i operacje. Jedna z pozycji jest niedost\u0119pna.";
      if (arithmetic(step.op) && !entries.some(
        (e) => e.id === step.source && e.kind === "price" && e.currency === entry.currency
      ))
        return "Wybierz cen\u0119 \u017Ar\xF3d\u0142ow\u0105 w tej samej walucie.";
      if (!needsValue(step.op)) continue;
      const v = step.value;
      const error = "Sprawd\u017A warto\u015B\u0107 dla \u201E" + entry.name + "\u201D.";
      if (step.op === "locate") {
        if (typeof v !== "string" || !v.trim() || v.length > 80) return error;
      } else if (entry.kind !== "field" || entry.format === "number") {
        if (typeof v !== "number" || !Number.isFinite(v) || entry.kind !== "field" && v < 0 || entry.kind === "warehouse" && !Number.isSafeInteger(v) || entry.kind === "price" && (Number(v.toFixed(step.op === "multiply" ? 6 : 2)) !== v || !Number.isSafeInteger(
          Math.round(v * (step.op === "multiply" ? 1e6 : 100))
        )))
          return error;
      } else if (typeof v !== "string" || !v.trim() || v.length > 255 || entry.format === "choice" && !entry.options?.includes(v) || entry.format === "date" && (!/^\d{4}-\d\d-\d\d$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v))
        return error;
    }
  }
  return "";
}
function parseRules(rules, settings) {
  if (!Array.isArray(rules) || rules.length > 100)
    throw Error("Mo\u017Cesz zapisa\u0107 maksymalnie 100 regu\u0142.");
  const ids2 = /* @__PURE__ */ new Set();
  const names = /* @__PURE__ */ new Set();
  return rules.map((r) => {
    if (!r || typeof r.id !== "string" || !/^[a-z0-9-]{1,64}$/.test(r.id) || ids2.has(r.id) || typeof r.name !== "string" || !r.name.trim() || r.name.length > 100 || typeof r.group !== "string" || r.group.length > 60 || typeof r.catalog !== "string" || typeof r.event !== "string" || !Object.hasOwn(events2, r.event) || typeof r.enabled !== "boolean" || typeof r.stop !== "boolean" || !Array.isArray(r.conditions) || !Array.isArray(r.actions) || !r.actions.length && !r.slack || r.actions.length > 10 || r.conditions.length > 10)
      throw Error("Sprawd\u017A nazw\u0119, zdarzenie i dzia\u0142ania regu\u0142y.");
    const name = r.name.trim().toLocaleLowerCase("pl");
    if (names.has(name)) throw Error("Regu\u0142a o tej nazwie ju\u017C istnieje.");
    ids2.add(r.id);
    names.add(name);
    const clean = (s) => {
      if (!s || typeof s.target !== "string" || typeof s.op !== "string" || !Object.hasOwn(operations, s.op) || s.value != null && !["number", "string"].includes(typeof s.value) || s.source != null && typeof s.source !== "string")
        throw Error("Nieprawid\u0142owy warunek lub dzia\u0142anie.");
      return {
        target: s.target,
        op: s.op,
        ...needsValue(s.op) ? { value: s.value } : {},
        ...arithmetic(s.op) ? { source: s.source } : {}
      };
    };
    const slack = parseSlackChannel(r.slack);
    const rule = {
      ...slack ? { slack } : {},
      id: r.id,
      name: r.name.trim(),
      group: r.group.trim(),
      enabled: r.enabled,
      catalog: r.catalog,
      event: r.event,
      stop: r.stop,
      conditions: r.conditions.map(clean),
      actions: r.actions.map(clean)
    };
    const issue = ruleIssue(rule, settings);
    if (issue && rule.enabled) throw Error(issue);
    return rule;
  });
}
function matches(step, values) {
  const a = values.fields[step.target], b = step.value;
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
      return present && String(a).toLocaleLowerCase("pl").includes(String(b).toLocaleLowerCase("pl"));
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
function evaluate(settings, submitted, previous, manual, pending) {
  const next = structuredClone(submitted);
  const entries = targets(settings, next.catalog);
  const rules = (settings.rules || []).filter(
    (rule) => rule.enabled && rule.catalog === next.catalog && !ruleIssue(rule, settings)
  );
  if (manual && !rules.some((r) => r.id === manual && r.event === "manual"))
    throw Error("Wybrana akcja r\u0119czna jest niedost\u0119pna.");
  const changed = (kind) => entries.some(
    (e) => e.kind === kind && submitted.fields[e.id] !== previous?.fields[e.id]
  );
  const names = [];
  for (const r of rules) {
    const trigger = r.event === "save" || r.event === "first" && !previous || r.event === "manual" && r.id === manual || r.event === "stock" && changed("warehouse") || r.event === "price" && changed("price") || r.event === "tags" && entries.some(
      (e) => e.kind === "tag" && submitted.tags.includes(e.id) !== !!previous?.tags.includes(e.id)
    );
    if (!trigger || !r.conditions.every((c) => matches(c, next))) continue;
    for (const { op, target, value, source } of r.actions) {
      if (op === "tag") {
        if (!next.tags.includes(target)) next.tags.push(target);
      } else if (op === "untag")
        next.tags = next.tags.filter((t) => t !== target);
      else if (op === "locate") next.locations[target] = String(value).trim();
      else if (op === "set") next.fields[target] = value;
      else if (op === "clear") delete next.fields[target];
      else if (arithmetic(op)) {
        const base = next.fields[source];
        if (typeof base !== "number")
          throw Error("Regu\u0142a \u201E" + r.name + "\u201D wymaga ceny \u017Ar\xF3d\u0142owej.");
        const cents = Math.round(base * 100);
        const amount2 = Math.round(
          Number(value) * (op === "multiply" ? 1e6 : 100)
        );
        const price = op === "multiply" ? Number((BigInt(cents) * BigInt(amount2) + 500000n) / 1000000n) : op === "add" ? cents + amount2 : cents - amount2;
        if (price < 0 || !Number.isSafeInteger(price))
          throw Error("Regu\u0142a \u201E" + r.name + "\u201D wylicza nieprawid\u0142ow\u0105 cen\u0119.");
        next.fields[target] = price / 100;
      }
    }
    if (r.slack) pending?.push({ channel: r.slack, rule: r.name, subject: "Produkt" });
    names.push(r.name);
    if (r.stop) break;
  }
  return { next, names };
}
var events2, operations, needsValue, arithmetic;
var init_product_automations = __esm({
  "src/lib/product-automations.ts"() {
    "use strict";
    init_slack_events();
    events2 = {
      first: "Pierwszy zapis danych katalogowych",
      save: "Ka\u017Cdy zapis danych katalogowych",
      stock: "Zmiana stanu magazynowego",
      price: "Zmiana ceny",
      tags: "Zmiana tag\xF3w",
      manual: "Uruchomienie r\u0119czne"
    };
    operations = {
      eq: "R\xF3wna si\u0119",
      neq: "Nie r\xF3wna si\u0119",
      lt: "Mniej ni\u017C",
      lte: "Nie wi\u0119cej ni\u017C",
      gt: "Wi\u0119cej ni\u017C",
      gte: "Co najmniej",
      contains: "Zawiera",
      empty: "Brak warto\u015Bci",
      present: "Ma warto\u015B\u0107",
      has: "Ma tag",
      lacks: "Nie ma tagu",
      set: "Ustaw warto\u015B\u0107",
      add: "Dodaj kwot\u0119",
      subtract: "Odejmij kwot\u0119",
      multiply: "Pomn\xF3\u017C cen\u0119",
      tag: "Dodaj tag",
      untag: "Usu\u0144 tag",
      locate: "Ustaw lokalizacj\u0119",
      clear: "Wyczy\u015B\u0107 pole"
    };
    needsValue = (op) => !["empty", "present", "has", "lacks", "tag", "untag", "clear"].includes(op);
    arithmetic = (op) => ["multiply", "add", "subtract"].includes(op);
  }
});

// src/lib/product-settings.ts
var product_settings_exports = {};
__export(product_settings_exports, {
  formats: () => formats,
  initialSettings: () => initialSettings,
  kinds: () => kinds,
  linked: () => linked,
  parseSettings: () => parseSettings,
  parseValues: () => parseValues,
  simulate: () => simulate,
  updateSnapshot: () => updateSnapshot
});
function linked(catalog, entry) {
  return entry.kind !== "catalog" && !entry.archived && (!catalog.links || catalog.links.includes(entry.id));
}
function check2(test, message2 = "Nieprawid\u0142owe dane ustawie\u0144.") {
  if (!test) throw new Error(message2);
}
function label(value, max = 80) {
  check2(
    typeof value === "string" && value.trim() && value.length <= max,
    "Uzupe\u0142nij nazw\u0119 lub skr\xF3\u0107 wpis."
  );
  return value.trim();
}
function ids(input2) {
  check2(
    Array.isArray(input2) && input2.every((id) => typeof id === "string") && new Set(input2).size === input2.length
  );
  return input2;
}
function parseSettings(next, current) {
  check2(
    Array.isArray(next?.entries) && next.entries.length <= 500,
    "Katalog mo\u017Ce zawiera\u0107 do 500 ustawie\u0144."
  );
  const names = /* @__PURE__ */ new Set();
  const entries = next.entries.map((row) => {
    check2(
      row && typeof row.id === "string" && /^[a-z][a-z0-9-]{1,63}$/.test(row.id) && !Object.hasOwn(Object.prototype, row.id) && typeof row.kind === "string" && Object.hasOwn(kinds, row.kind)
    );
    const previous = current.entries.find((e2) => e2.id === row.id);
    check2(!previous || previous.kind === row.kind);
    const e = {
      id: row.id,
      kind: row.kind,
      name: label(row.name),
      archived: row.archived === true
    };
    const key3 = e.kind + ":" + e.name.toLocaleLowerCase("pl");
    check2(
      !names.has(key3),
      "Ta nazwa jest ju\u017C u\u017Cywana. Sprawd\u017A r\xF3wnie\u017C archiwum."
    );
    names.add(key3);
    if (e.kind === "catalog" && row.links != null) e.links = ids(row.links);
    if (e.kind === "warehouse") {
      check2(
        Number.isSafeInteger(row.threshold) && row.threshold >= 0,
        "Podaj nieujemny pr\xF3g stanu."
      );
      e.threshold = row.threshold;
      if (row.address) e.address = label(row.address, 200);
    }
    if (e.kind === "price") {
      check2(
        typeof row.currency === "string" && /^[A-Z]{3}$/.test(row.currency) && (!previous || previous.currency === row.currency)
      );
      e.currency = row.currency;
    }
    if (e.kind === "field") {
      check2(
        typeof row.format === "string" && Object.hasOwn(formats, row.format) && (!previous || previous.format === row.format)
      );
      e.format = row.format;
      e.required = !!row.required;
      if (e.format === "choice") {
        check2(
          Array.isArray(row.options) && row.options.length > 0 && row.options.length <= 100,
          "Dodaj od 1 do 100 warto\u015Bci."
        );
        e.options = ids(row.options.map((x) => label(x)));
      }
    }
    return e;
  });
  const all = new Map(entries.map((e) => [e.id, e]));
  check2(
    entries.length === all.size && current.entries.every((e) => all.has(e.id))
  );
  for (const entry of entries)
    check2(
      !entry.links || entry.links.every(
        (id) => all.has(id) && all.get(id)?.kind !== "catalog"
      )
    );
  const catalog = all.get(next.defaultId);
  check2(
    catalog?.kind === "catalog" && !catalog.archived,
    "Wybierz aktywny katalog domy\u015Blny."
  );
  const settings = { defaultId: next.defaultId, entries };
  if (current.rules)
    settings.rules = current.rules.map(
      (rule) => rule.enabled && ruleIssue(rule, settings) ? { ...rule, enabled: false } : rule
    );
  return settings;
}
function parseValues(input2, settings, previous) {
  const catalog = settings.entries.find(
    (e) => e.kind === "catalog" && !e.archived && e.id === input2?.catalog
  );
  check2(catalog, "Wybierz aktywny katalog.");
  const available = settings.entries.filter((e) => linked(catalog, e));
  const tags = ids(input2.tags);
  check2(
    tags.every((id) => available.some((e) => e.kind === "tag" && e.id === id))
  );
  const fields3 = { ...previous?.fields }, locations = { ...previous?.locations };
  for (const e of available) {
    if (e.kind === "tag") continue;
    const value = input2.fields?.[e.id];
    if (e.kind === "warehouse") {
      const location2 = input2.locations?.[e.id];
      if (location2) locations[e.id] = label(location2, 80);
      else delete locations[e.id];
    }
    if (value == null || value === "" || typeof value === "string" && !value.trim()) {
      check2(!e.required, "Uzupe\u0142nij pole \u201E" + e.name + "\u201D.");
      delete fields3[e.id];
      continue;
    }
    const error = "Sprawd\u017A warto\u015B\u0107 pola \u201E" + e.name + "\u201D.";
    if (e.kind === "warehouse")
      check2(Number.isSafeInteger(value) && Number(value) >= 0, error);
    else if (e.kind === "price")
      check2(
        typeof value === "number" && value >= 0 && Number.isSafeInteger(Math.round(value * 100)) && Number(value.toFixed(2)) === value,
        error
      );
    else if (e.format === "number") check2(Number.isFinite(value), error);
    else {
      check2(
        typeof value === "string" && value.length <= (e.format === "long" ? 4e3 : 255),
        error
      );
      if (e.format === "date")
        check2(
          /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
          error
        );
      if (e.format === "choice") check2(e.options?.includes(value), error);
    }
    fields3[e.id] = value;
  }
  return {
    catalog: catalog.id,
    tags: [
      ...tags,
      ...(previous?.tags || []).filter(
        (id) => !available.some((e) => e.id === id)
      )
    ],
    fields: fields3,
    locations
  };
}
function simulate(settings, input2, previous, manual, pending) {
  const submitted = parseValues(input2, settings, previous);
  const { next, names } = evaluate(settings, submitted, previous, manual, pending);
  const visible = new Set(
    settings.entries.filter(
      (e) => e.kind === "tag" && linked(
        settings.entries.find((c) => c.id === next.catalog),
        e
      )
    ).map((e) => e.id)
  );
  const values = parseValues(
    { ...next, tags: next.tags.filter((tag) => visible.has(tag)) },
    settings,
    previous
  );
  return { submitted, values, names };
}
function updateSnapshot(snapshot, input2, product, pending) {
  check2(snapshot.canManage, "Brak uprawnie\u0144 do zapisu.");
  check2(
    snapshot.version === input2.version && (!product || snapshot.itemVersion === input2.itemVersion),
    "Dane zmieni\u0142y si\u0119 w innej karcie. Od\u015Bwie\u017C widok przed zapisem."
  );
  if (product) {
    check2(input2.values);
    const { values, names } = simulate(
      snapshot.settings,
      input2.values,
      snapshot.values,
      input2.manual,
      pending
    );
    const runs = snapshot.values?.runs || [];
    if (names.length || runs.length)
      values.runs = names.length ? [{ at: (/* @__PURE__ */ new Date()).toISOString(), names }, ...runs].slice(0, 10) : runs;
    return {
      ...snapshot,
      values
    };
  }
  return {
    ...snapshot,
    settings: input2.rules !== void 0 ? {
      ...snapshot.settings,
      rules: parseRules(input2.rules, snapshot.settings)
    } : parseSettings(input2.settings, snapshot.settings)
  };
}
var kinds, formats, initialSettings;
var init_product_settings = __esm({
  "src/lib/product-settings.ts"() {
    "use strict";
    init_product_automations();
    kinds = {
      catalog: ["Katalogi", "katalog"],
      warehouse: ["Magazyny", "magazyn"],
      price: ["Grupy cenowe", "grup\u0119 cenow\u0105"],
      field: ["Pola dodatkowe", "pole dodatkowe"],
      tag: ["Tagi", "tag"]
    };
    formats = {
      text: "Tekst",
      long: "D\u0142ugi tekst",
      number: "Liczba",
      date: "Data",
      choice: "Lista wyboru"
    };
    initialSettings = {
      defaultId: "catalog-main",
      entries: [
        { id: "catalog-main", kind: "catalog", name: "Katalog g\u0142\xF3wny" },
        {
          id: "warehouse-main",
          kind: "warehouse",
          name: "Magazyn g\u0142\xF3wny",
          threshold: 0
        },
        {
          id: "price-main",
          kind: "price",
          name: "Cena podstawowa",
          currency: "PLN"
        }
      ]
    };
  }
});

// src/lib/warehouse.ts
var warehouse_exports = {};
__export(warehouse_exports, {
  balances: () => balances,
  day: () => day,
  emptyBook: () => emptyBook,
  incoming: () => incoming,
  planned: () => planned,
  types: () => types,
  updateBook: () => updateBook
});
function balances(book, site, until = "") {
  const rows = /* @__PURE__ */ new Map();
  for (const r of book.records) {
    if (!r.closed || r.cancelled || r.kind === "DS" || r.kind === "FF" || r.site !== site && r.target !== site || until && day(r.closed) > until)
      continue;
    const sign = r.site === site ? 1 : -1;
    for (const l of r.lines) {
      const prev = rows.get(l.id);
      rows.set(l.id, {
        id: l.id,
        name: l.name,
        sku: l.sku,
        qty: (prev?.qty ?? 0) + sign * l.delta,
        amount: (prev?.amount ?? 0) + sign * l.amount
      });
    }
  }
  return rows;
}
function str(s, max = 200) {
  if (typeof s !== "string" || s.length > max)
    throw Error("Nieprawid\u0142owa d\u0142ugo\u015B\u0107 pola.");
  return s.trim();
}
function integer(n, min = 0, max = 1e6) {
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw Error("Sprawd\u017A ilo\u015Bci i ceny pozycji.");
  return n;
}
function updateBook(book, change, sites, user, now = (/* @__PURE__ */ new Date()).toISOString()) {
  const kinds2 = Object.keys(types);
  if (change.action === "settings") {
    const prefixes = {};
    for (const k of kinds2) {
      const prefix = str(change.prefixes[k] ?? k, 12).toUpperCase();
      if (!/^[A-Z0-9_-]+$/.test(prefix) || Object.values(prefixes).includes(prefix))
        throw Error("Podaj r\xF3\u017Cne prefiksy z liter A\u2013Z, cyfr, - lub _.");
      prefixes[k] = prefix;
    }
    return { ...book, prefixes, footer: str(change.footer, 500) };
  }
  const records = [...book.records];
  function append(d, source) {
    const base = (book.prefixes[d.kind] || d.kind) + "/" + day(now).slice(0, 4) + "/";
    const seq = records.filter((r3) => r3.number.startsWith(base)).length + 1;
    const r2 = {
      ...d,
      number: base + String(seq).padStart(5, "0"),
      created: now,
      author: user,
      source
    };
    records.push(r2);
    return r2;
  }
  let r;
  if (change.action === "create") {
    const d = change.draft;
    const { kind, site } = d;
    if (!kinds2.includes(kind) || !Array.isArray(d.lines) || !d.lines.length || d.lines.length > 500)
      throw Error("Wybierz typ i od 1 do 500 pozycji.");
    const target = kind === "MM" ? str(d.target) : "";
    const allowed = (id) => sites.some((s) => s.id === id && !s.archived);
    if (!allowed(site) || kind === "MM" && (!allowed(target) || target === site))
      throw Error("Sprawd\u017A magazyny \u017Ar\xF3d\u0142owy i docelowy.");
    const partner = str(d.partner);
    if ((kind === "DS" || kind === "FF") && !partner)
      throw Error("Podaj kontrahenta.");
    const due = str(d.due);
    if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due))
      throw Error("Sprawd\u017A termin.");
    const stock2 = balances(book, site);
    const lines = d.lines.map((l) => {
      const id = str(l.id, 500), name = str(l.name, 500), sku = str(l.sku);
      if (!id || !name) throw Error("Brak produktu.");
      const qty = kind === "IN" ? stock2.get(id)?.qty ?? 0 : integer(l.qty, 1);
      const price = incoming(kind) || kind === "IN" ? integer(l.price, 0, 1e8) : 0;
      return { id, name, sku, qty, price };
    });
    if (new Set(lines.map((l) => l.id)).size !== lines.length)
      throw Error("Produkt wyst\u0119puje wi\u0119cej ni\u017C raz.");
    r = append({
      kind,
      site,
      target,
      partner,
      due,
      note: str(d.note, 500),
      extra: incoming(kind) ? integer(d.extra, 0, 1e8) : 0,
      lines
    });
    if (planned(kind)) return { ...book, records };
  } else {
    const index = records.findIndex((x) => x.number === change.number);
    const old = records[index];
    if (!old || old.closed || !["cancel", "finish"].includes(change.action))
      throw Error("Operacja niedost\u0119pna.");
    r = records[index] = { ...old, closed: now, closedBy: user };
    if (change.action === "cancel") {
      r.cancelled = true;
      return { ...book, records };
    }
    if (!sites.some((s) => s.id === r.site && !s.archived))
      throw Error("Magazyn jest nieaktywny.");
    if (!Array.isArray(change.actual) || change.actual.length !== r.lines.length)
      throw Error("Uzupe\u0142nij wszystkie ilo\u015Bci.");
    const counts = change.actual;
    r.lines = r.lines.map((l, i) => ({ ...l, actual: integer(counts[i]) }));
    if (r.kind !== "IN") {
      const lines = r.lines.filter((l) => l.actual).map((l) => ({ ...l, qty: l.actual }));
      if (!lines.length) throw Error("Podaj przyj\u0119t\u0105 lub wydan\u0105 ilo\u015B\u0107.");
      r = append(
        { ...r, kind: r.kind === "DS" ? "PZ" : "WZ", lines },
        r.number
      );
    }
  }
  const stock = balances(book, r.site);
  const total = r.lines.reduce((a, l) => a + l.qty, 0);
  let units = 0, allocated = 0;
  r.lines = r.lines.map((l) => {
    const row = stock.get(l.id);
    const before = row?.qty ?? 0;
    if (r.kind === "IN" && before !== l.qty)
      throw Error(
        "Stan zmieni\u0142 si\u0119 podczas spisu. Anuluj spis i rozpocznij nowy."
      );
    const delta = r.kind === "IN" ? l.actual - before : incoming(r.kind) ? l.qty : -l.qty;
    if (before + delta < 0)
      throw Error(
        "Za ma\u0142o sztuk w magazynie: " + l.name + " (stan " + before + ")."
      );
    units += l.qty;
    const cumulative = total ? Math.round(r.extra * units / total) : 0;
    const amount2 = incoming(r.kind) ? delta * l.price + cumulative - allocated : before ? Math.round(row.amount * delta / before) : delta * l.price;
    allocated = cumulative;
    if (!Number.isSafeInteger(amount2 + (row?.amount ?? 0)))
      throw Error("Przekroczono limit warto\u015Bci magazynu.");
    return { ...l, before, delta, amount: amount2 };
  });
  r.closed = now;
  r.closedBy = user;
  return { ...book, records };
}
var types, emptyBook, incoming, planned, day;
var init_warehouse = __esm({
  "src/lib/warehouse.ts"() {
    "use strict";
    types = {
      PZ: "Przyj\u0119cie zewn\u0119trzne",
      WZ: "Wydanie zewn\u0119trzne",
      PW: "Przyj\u0119cie wewn\u0119trzne",
      RW: "Rozch\xF3d wewn\u0119trzny",
      MM: "Przesuni\u0119cie mi\u0119dzymagazynowe",
      IN: "Inwentaryzacja",
      DS: "Dostawa",
      FF: "Dostawa do fulfillmentu"
    };
    emptyBook = () => ({
      records: [],
      prefixes: {},
      footer: ""
    });
    incoming = (k) => ["PZ", "PW", "DS"].includes(k);
    planned = (k) => ["DS", "FF", "IN"].includes(k);
    day = (date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(
      new Date(date)
    );
  }
});

// src/lib/allegro-bindings.ts
var allegro_bindings_exports = {};
__export(allegro_bindings_exports, {
  bindingKey: () => bindingKey,
  fields: () => fields2,
  listingDefaults: () => listingDefaults,
  parseRules: () => parseRules2
});
function parseRules2(input2) {
  const keys = /* @__PURE__ */ new Set();
  const invalid = () => {
    throw new Error(
      "Sprawd\u017A zakres i warto\u015Bci powi\u0105za\u0144. Ka\u017Cda pozycja mo\u017Ce wyst\u0105pi\u0107 tylko raz."
    );
  };
  function choice(value) {
    if (!value || typeof value.id !== "string" || typeof value.name !== "string" || !value.id.trim() || !value.name.trim() || value.id.length > 200 || value.name.length > 500)
      return invalid();
    return { id: value.id.trim(), name: value.name.trim() };
  }
  if (!Array.isArray(input2) || input2.length > 2e3) return invalid();
  return input2.map((row) => {
    if (!row || !["account", "category", "product"].includes(row.scope))
      return invalid();
    const account2 = row.scope === "account";
    if (!account2 && (typeof row.store !== "string" || !/^[\w-]{1,150}$/.test(row.store)))
      return invalid();
    const rule = {
      scope: row.scope,
      store: account2 ? "" : row.store,
      source: account2 ? { id: "*", name: "Ca\u0142e konto" } : choice(row.source)
    };
    for (const field2 of fields2)
      if (row[field2]) rule[field2] = choice(row[field2]);
    if (!fields2.some((field2) => rule[field2]) || rule.category && !/^\d{1,30}$/.test(rule.category.id) || rule.producer && rule.producer.name.length > 50 || [rule.shipping, rule.person, rule.producer].some(
      (value) => value && !/^[\w-]{1,100}$/.test(value.id)
    ))
      return invalid();
    const key3 = bindingKey(rule);
    if (keys.has(key3)) return invalid();
    keys.add(key3);
    return rule;
  });
}
function listingDefaults(rules, store, product) {
  const first = Array.isArray(product.categories) ? product.categories[0] : void 0;
  const category = String(
    first?.id ?? first?.slug ?? first?.name ?? first ?? ""
  ).trim();
  const matches3 = [
    rules.find(
      (r) => r.scope === "product" && r.store === store && r.source.id === String(product.id)
    ),
    rules.find(
      (r) => r.scope === "category" && r.store === store && r.source.id === category
    ),
    rules.find((r) => r.scope === "account")
  ];
  const pick = (field2) => matches3.find((r) => r?.[field2])?.[field2]?.id;
  return {
    categoryId: pick("category") || "",
    shippingRatesId: pick("shipping") || "",
    responsiblePersonId: pick("person") || "",
    responsibleProducerId: pick("producer"),
    templateId: pick("template")
  };
}
var bindingKey, fields2;
var init_allegro_bindings = __esm({
  "src/lib/allegro-bindings.ts"() {
    "use strict";
    bindingKey = (r) => JSON.stringify([r.scope, r.store, r.source.id]);
    fields2 = [
      "category",
      "shipping",
      "person",
      "producer",
      "template"
    ];
  }
});

// src/lib/product-filters.ts
var product_filters_exports = {};
__export(product_filters_exports, {
  catalogIssue: () => catalogIssue,
  filterValues: () => filterValues,
  issueLabels: () => issueLabels,
  matchesProductFilters: () => matchesProductFilters,
  productFilterValue: () => productFilterValue,
  productQuality: () => productQuality,
  rangeFilters: () => rangeFilters,
  selectFilters: () => selectFilters,
  textFilters: () => textFilters
});
function filterValues(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(filterValues);
  if (typeof value === "object") {
    const item = value;
    return [item.name ?? item.label, item.options ?? item.value].flatMap(filterValues);
  }
  return [String(value)].filter((value2) => value2.trim() !== "");
}
function productFilterValue(product, key3) {
  if (key3 === "manufacturer") {
    const direct = [product.manufacturer, product.brand, product.brands].flatMap(filterValues);
    if (direct.some((value) => value.trim())) return direct;
    return (Array.isArray(product.attributes) ? product.attributes : []).filter((attribute) => [attribute.name, attribute.slug].some((name) => /^(pa_)?(producent|marka|manufacturer|brand)$/i.test(String(name ?? "").trim()))).flatMap((attribute) => filterValues(attribute.options ?? attribute.value));
  }
  if (key3 === "ean") return product.ean ?? product.global_unique_id;
  if (key3 === "price") return product.price ?? product.regular_price;
  if (["weight", "height", "width", "length"].includes(key3)) return product[key3] ?? product.dimensions?.[key3];
  return product[key3];
}
function matchesProductFilters(product, filters) {
  if (filters.issue && !productIssues(product).includes(filters.issue)) return false;
  for (const [key3] of textFilters) {
    const search = normalized(String(filters[key3] ?? ""));
    if (!search) continue;
    const values = filterValues(productFilterValue(product, key3));
    if (selectFilters.has(key3)) {
      if (!values.some((value) => normalized(value) === search)) return false;
    } else if (!normalized(values.join(" ")).includes(search)) return false;
  }
  for (const [key3] of rangeFilters) {
    const min = filters[`${key3}_min`], max = filters[`${key3}_max`];
    if (min == null && max == null) continue;
    const raw = productFilterValue(product, key3);
    const value = Number(String(raw ?? "").trim().replace(",", "."));
    if (raw == null || String(raw).trim() === "" || !Number.isFinite(value)) return false;
    if (min != null && value < Number(min)) return false;
    if (max != null && value > Number(max)) return false;
  }
  return true;
}
function catalogIssue(search) {
  const key3 = new URLSearchParams(search).get("issue");
  return key3 && Object.hasOwn(issueLabels, key3) ? key3 : void 0;
}
function productIssues(p) {
  const issues = [];
  const invalid = (key3) => {
    const n = Number(String(productFilterValue(p, key3) ?? "").trim().replace(",", "."));
    return !Number.isFinite(n) || n <= 0;
  };
  if (!String(productFilterValue(p, "ean") ?? "").trim()) issues.push("ean");
  if (!String(p.sku ?? "").trim()) issues.push("sku");
  if (invalid("weight")) issues.push("weight");
  if (["length", "width", "height"].some(invalid)) issues.push("dimensions");
  if (invalid("price")) issues.push("price");
  if (!Array.isArray(p.images) || !p.images.some((i) => String(i?.url ?? i?.src ?? "").trim())) issues.push("image");
  if (![p.description, p.short_description].some((v) => String(v ?? "").replace(/<[^>]*>|&nbsp;|&#160;/gi, "").trim())) issues.push("description");
  return issues;
}
function productQuality(products) {
  const counts = {};
  let affected = 0;
  for (const product of products) {
    const issues = productIssues(product);
    if (issues.length) affected++;
    for (const key3 of issues) counts[key3] = (counts[key3] ?? 0) + 1;
  }
  return { total: products.length, affected, counts };
}
var textFilters, rangeFilters, selectFilters, normalized, issueLabels;
var init_product_filters = __esm({
  "src/lib/product-filters.ts"() {
    "use strict";
    textFilters = [
      ["tags", "Tagi"],
      ["attributes", "Parametry przypisane"],
      ["categories", "Kategoria"],
      ["manufacturer", "Producent"],
      ["supplier", "Dostawca"],
      ["name", "Nazwa produktu"],
      ["id", "Numer ID"],
      ["ean", "EAN"],
      ["sku", "SKU"],
      ["asin", "ASIN"],
      ["tax_rate", "VAT"],
      ["stock_location", "Lokalizacja"]
    ];
    rangeFilters = [
      ["stock_quantity", "Stan"],
      ["price", "Cena"],
      ["weight", "Waga"],
      ["height", "Wysoko\u015B\u0107"],
      ["width", "Szeroko\u015B\u0107"],
      ["length", "D\u0142ugo\u015B\u0107"]
    ];
    selectFilters = /* @__PURE__ */ new Set(["categories", "manufacturer", "supplier"]);
    normalized = (value) => value.trim().toLocaleLowerCase("pl");
    issueLabels = {
      ean: "Brak EAN",
      sku: "Brak SKU",
      weight: "Brak wagi",
      dimensions: "Niepe\u0142ne wymiary",
      price: "Brak ceny",
      image: "Brak zdj\u0119cia",
      description: "Brak opisu"
    };
  }
});

// src/lib/allegro-description.ts
var allegro_description_exports = {};
__export(allegro_description_exports, {
  combineProductDescription: () => combineProductDescription,
  normalizeAllegroDescription: () => normalizeAllegroDescription,
  normalizeAllegroText: () => normalizeAllegroText
});
function plain(value) {
  let list = false;
  const result = [];
  for (const raw of value.replace(/^\s*```[^\n]*$/gm, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      if (list) {
        result.push("</ul>");
        list = false;
      }
      continue;
    }
    const bullet = /^[-*•]\s+/.test(line);
    if (list && !bullet) {
      result.push("</ul>");
      list = false;
    }
    if (bullet && !list) {
      result.push("<ul>");
      list = true;
    }
    const heading = /^(?:#{1,6}\s+|✅)/.test(line) || line.endsWith(":");
    const text3 = escapeText(line.replace(/^#{1,6}\s+/, "").replace(/^[-*•]\s+/, ""));
    const formatted = heading ? text3.replace(/\*\*/g, "") : text3.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    result.push(bullet ? `<li>${formatted}</li>` : heading ? `<h2>${formatted}</h2>` : `<p>${formatted}</p>`);
  }
  if (list) result.push("</ul>");
  return result.join("");
}
function normalizeAllegroText(input2) {
  const source = input2.replace(/\r\n?/g, "\n").replace(/^\s*```[^\n]*$/gm, "").trim();
  const detectable = source.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
  const rejectedTable = detectable.match(/<\/?\s*table\b/i);
  if (rejectedTable) throw new Error("Opis nadal zawiera znacznik <table> (tak\u017Ce zapisany jako &lt;table&gt;). Usu\u0144 ca\u0142\u0105 tabel\u0119 z opisu produktu i od\u015Bwie\u017C produkt przed ponownym wystawieniem.");
  if (!/<\/?[a-z][^>]*>/i.test(source)) return plain(source);
  const root = { tag: "root", children: [] }, stack = [root];
  const tokens = source.split(/(<!--[\s\S]*?-->|<\/?[a-z][^>]*>)/gi);
  for (const token of tokens) {
    if (!token || token.startsWith("<!--")) continue;
    const match2 = token.match(/^<(\/)?([a-z][\w-]*)([^>]*)>$/i);
    if (!match2) {
      stack.at(-1).children.push(token);
      continue;
    }
    const tag = match2[2].toLowerCase(), closing = Boolean(match2[1]);
    if (!["h1", "h2", "h3", "h4", "p", "ul", "ol", "li", "b", "strong", "pre", "code", "br", "div", "span"].includes(tag)) throw new Error(`Usu\u0144 nieobs\u0142ugiwany znacznik <${tag}>. U\u017Cyj akapit\xF3w, nag\u0142\xF3wk\xF3w lub list.`);
    if (/\bon\w+\s*=|javascript\s*:/i.test(match2[3])) throw new Error("Opis zawiera niedozwolone atrybuty HTML.");
    if (tag === "br") {
      stack.at(-1).children.push("\n");
      continue;
    }
    if (closing) {
      if (stack.length === 1 || stack.at(-1).tag !== tag) throw new Error(`Nieprawid\u0142owe zamkni\u0119cie </${tag}>. Popraw HTML lub wklej zwyk\u0142y tekst.`);
      stack.pop();
    } else {
      const node = { tag, children: [] };
      stack.at(-1).children.push(node);
      stack.push(node);
      if (stack.length > 50) throw new Error("Opis ma zbyt wiele zagnie\u017Cd\u017Conych znacznik\xF3w.");
    }
  }
  if (stack.length !== 1) throw new Error(`Zamknij znacznik <${stack.at(-1).tag}> lub wklej zwyk\u0142y tekst.`);
  const text3 = (node) => typeof node === "string" ? node : node.children.map(text3).join("");
  const inline = (node) => {
    if (typeof node === "string") return escapeText(node);
    const content = node.children.map(inline).join("").replace(/\n+/g, " ");
    return ["b", "strong"].includes(node.tag) ? `<b>${content}</b>` : content;
  };
  const blocks = (children) => {
    let output = "", buffer = "";
    const flush = () => {
      if (buffer.trim()) output += buffer.split(/\n+/).filter((line) => line.trim()).map((line) => `<p>${line.trim()}</p>`).join("");
      buffer = "";
    };
    for (const node of children) {
      if (typeof node === "string" || ["b", "strong", "span", "code"].includes(node.tag)) {
        buffer += inline(node);
        continue;
      }
      flush();
      if (/^h[1-4]$/.test(node.tag)) output += `<${node.tag === "h1" ? "h1" : "h2"}>${escapeText(text3(node))}</${node.tag === "h1" ? "h1" : "h2"}>`;
      else if (node.tag === "pre") output += plain(text3(node));
      else if (["ul", "ol"].includes(node.tag)) {
        if (node.children.some((child) => typeof child === "string" ? child.trim() : child.tag !== "li")) throw new Error("Lista mo\u017Ce zawiera\u0107 tylko elementy <li>.");
        output += `<${node.tag}>${node.children.filter((child) => typeof child !== "string").map((child) => {
          const content = blocks(child.children);
          if (/<(?:h1|h2|ul|ol)>/.test(content)) throw new Error("Element listy mo\u017Ce zawiera\u0107 tekst, akapity i pogrubienie, bez nag\u0142\xF3wk\xF3w i zagnie\u017Cd\u017Conych list.");
          return `<li>${content}</li>`;
        }).join("")}</${node.tag}>`;
      } else if (node.tag === "li") throw new Error("Element <li> musi nale\u017Ce\u0107 do listy <ul> lub <ol>.");
      else output += blocks(node.children);
    }
    flush();
    return output;
  };
  return blocks(root.children);
}
function normalizeAllegroDescription(description) {
  if (!Array.isArray(description?.sections) || !description.sections.length || description.sections.length > 100) throw new Error("Opis musi zawiera\u0107 od 1 do 100 sekcji.");
  const result = { sections: description.sections.map((section, index) => {
    if (!Array.isArray(section?.items) || !section.items.length || section.items.length > 2) throw new Error(`Sekcja ${index + 1} musi zawiera\u0107 1\u20132 elementy.`);
    return { items: section.items.map((item) => {
      if (item?.type === "IMAGE") return { type: "IMAGE", url: item.url };
      if (item?.type !== "TEXT" || typeof item.content !== "string") throw new Error(`Nieprawid\u0142owa tre\u015B\u0107 w sekcji ${index + 1}.`);
      try {
        const content = normalizeAllegroText(item.content);
        if (!content || !content.replace(/<[^>]*>/g, "").trim()) throw new Error("Wpisz tre\u015B\u0107 opisu.");
        return { type: "TEXT", content };
      } catch (error) {
        throw new Error(`Sekcja ${index + 1}: ${error.message}`);
      }
    }) };
  }) };
  if (new TextEncoder().encode(JSON.stringify(result)).length > 4e4) throw new Error("Opis po przygotowaniu przekracza limit 40 000 bajt\xF3w. Skr\xF3\u0107 tre\u015B\u0107.");
  return result;
}
function combineProductDescription(shortDescription, description) {
  return [shortDescription, description].filter((value) => typeof value === "string" && value.trim().length > 0).join("\n");
}
var escapeText;
var init_allegro_description = __esm({
  "src/lib/allegro-description.ts"() {
    "use strict";
    escapeText = (value) => value.replace(/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
});

// src/lib/allegro-templates.ts
var allegro_templates_exports = {};
__export(allegro_templates_exports, {
  normalizeAllegroTemplate: () => normalizeAllegroTemplate,
  productCategoryIds: () => productCategoryIds,
  templateForProduct: () => templateForProduct,
  templateMatchesProduct: () => templateMatchesProduct
});
function productCategoryIds(product) {
  if (!Array.isArray(product?.categories)) return [];
  return [...new Set(product.categories.map((category) => {
    if (category && typeof category === "object") {
      const item = category;
      return text2(item.id ?? item.slug ?? item.name, 160);
    }
    return text2(category, 160);
  }).filter(Boolean))];
}
function templateMatchesProduct(template, product, storeId) {
  if (!storeId || !template.categoryAssignments?.length) return false;
  const categories = new Set(productCategoryIds(product));
  return template.categoryAssignments.some((assignment) => assignment.storeId === storeId && categories.has(assignment.categoryId));
}
function templateForProduct(templates, product, storeId) {
  const active = templates.filter((template) => template.status === "active");
  const selectedId = typeof product?.allegro_template_id === "string" ? product.allegro_template_id.trim() : "";
  if (selectedId) {
    const selected = active.find((template) => template.id === selectedId);
    if (!selected) throw new Error("Szablon wybrany w produkcie jest niedost\u0119pny lub nieaktywny. Wybierz aktywny szablon w edycji produktu.");
    return selected;
  }
  return active.find((template) => templateMatchesProduct(template, product, storeId)) || active.find((template) => template.isDefault) || active[0];
}
function normalizeAllegroTemplate(input2) {
  const value = input2;
  const id = text2(value?.id, 80);
  const name = text2(value?.name, 100);
  const category = text2(value?.category, 120);
  const categoryAssignments = Array.isArray(value?.categoryAssignments) ? value.categoryAssignments.map((entry) => {
    const assignment = entry;
    const storeId = text2(assignment.storeId, 120);
    const categoryId = text2(assignment.categoryId, 160);
    const categoryName = text2(assignment.categoryName, 200);
    if (!storeId || !categoryId || !categoryName) throw new Error("Przypisanie szablonu do kategorii jest nieprawid\u0142owe.");
    return { storeId, categoryId, categoryName, ...text2(assignment.storeName, 160) ? { storeName: text2(assignment.storeName, 160) } : {} };
  }).slice(0, 100) : [];
  const status = value?.status === "active" ? "active" : "draft";
  const isDefault = status === "active" && value?.isDefault === true;
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) throw new Error("Nieprawid\u0142owy identyfikator szablonu.");
  if (!name) throw new Error("Nazwa szablonu jest wymagana.");
  if (!Array.isArray(value?.sections) || !value.sections.length) throw new Error("Dodaj przynajmniej jedn\u0105 sekcj\u0119 szablonu.");
  if (value.sections.length > 24) throw new Error("Szablon mo\u017Ce zawiera\u0107 maksymalnie 24 sekcje.");
  const sections2 = value.sections.map((entry, index) => {
    const section = entry;
    const type = ["text", "image", "product"].includes(String(section.type)) ? section.type : "text";
    const sectionId = text2(section.id, 80) || `section-${index + 1}`;
    const imageSource = ["main", "gallery", "url", "image_1", "image_2", "image_3", "image_4", "image_5", "image_6", "image_7"].includes(String(section.imageSource)) ? section.imageSource : "main";
    const width = section.width === "half" ? "half" : "full";
    const imageUrl = text2(section.imageUrl, 2e3);
    if (type === "image" && imageSource === "url" && imageUrl) {
      let url;
      try {
        url = new URL(imageUrl);
      } catch {
        throw new Error("Adres obrazu jest nieprawid\u0142owy.");
      }
      if (url.protocol !== "https:") throw new Error("Adres obrazu musi u\u017Cywa\u0107 HTTPS.");
    }
    return {
      id: sectionId,
      type,
      width,
      heading: text2(section.heading, 160),
      content: text2(section.content, 12e3),
      imageSource,
      imageUrl,
      imageAlt: text2(section.imageAlt, 300),
      fields: Array.isArray(section.fields) ? section.fields.map(String).filter((field2) => allowedFields.has(field2)).slice(0, 5) : []
    };
  });
  return { id, name, category, categoryAssignments, isDefault, status, sections: sections2 };
}
var allowedFields, text2;
var init_allegro_templates = __esm({
  "src/lib/allegro-templates.ts"() {
    "use strict";
    allowedFields = /* @__PURE__ */ new Set(["name", "price", "sku", "manufacturer", "parameters"]);
    text2 = (value, limit) => String(value ?? "").trim().slice(0, limit);
  }
});

// src/lib/csv-products.ts
var csv_products_exports = {};
__export(csv_products_exports, {
  csvCatalogProduct: () => csvCatalogProduct,
  normalizeCSVProduct: () => normalizeCSVProduct,
  parseProductCSV: () => parseProductCSV,
  readCSVTable: () => readCSVTable,
  suggestCSVMapping: () => suggestCSVMapping
});
function normalizeCSVProduct(input2) {
  const field2 = (name2, limit) => {
    const value = input2[name2] == null ? "" : String(input2[name2]).trim();
    if (value.length > limit) throw new Error(`Pole ${name2} przekracza limit ${limit} znak\xF3w.`);
    return value;
  };
  const sku = field2("sku", 120), name = field2("name", 500), category = field2("category", 500);
  if (!sku || !name) throw new Error("SKU i nazwa s\u0105 wymagane.");
  const price = field2("regular_price", 30).replace(",", ".");
  if (price && (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > 999999999)) throw new Error("Cena musi by\u0107 nieujemn\u0105 liczb\u0105 z maksymalnie 2 miejscami po przecinku.");
  const stock = field2("stock_quantity", 20);
  if (stock && (!/^\d+$/.test(stock) || !Number.isSafeInteger(Number(stock)))) throw new Error("Stan musi by\u0107 nieujemn\u0105 liczb\u0105 ca\u0142kowit\u0105.");
  const imageSource = field2("image", 2e4);
  const imageList = Array.isArray(input2.images) ? input2.images.map((value) => String(value).trim()) : [];
  if (imageList.length > 100 || imageList.some((value) => value.length > 2048)) throw new Error("Image gallery exceeds allowed limits.");
  const images = [...new Set([...imageSource.split(/\s*,\s*(?=https?:\/\/)/i), ...imageList].map((value) => value.trim()).filter(Boolean))];
  for (const image of images) {
    let url;
    try {
      url = new URL(image);
    } catch {
      throw new Error("Image URL must be valid HTTPS.");
    }
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Images must use public HTTPS URLs.");
  }
  return { sku, name, category, regular_price: price ? Number(price).toFixed(2) : null, stock_quantity: stock ? Number(stock) : null, description: field2("description", 2e4), short_description: field2("short_description", 5e3), ean: field2("ean", 20), image: images[0] || "", images };
}
function readCSVTable(source) {
  if (source.length > 2e7) throw new Error("Plik mo\u017Ce mie\u0107 maksymalnie 20 MB.");
  const text3 = source.replace(/^\uFEFF/, "");
  let quoted = false;
  const counts = { ";": 0, ",": 0, "	": 0 };
  for (let i = 0; i < text3.length; i++) {
    const c = text3[i];
    if (c === '"') quoted = !quoted;
    if (!quoted && (c === "\r" || c === "\n")) break;
    if (!quoted && c in counts) counts[c]++;
  }
  const delimiter = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const records = [];
  let cells = [], cell = "", line = 1, start = 1, afterQuote = false;
  quoted = false;
  const flush = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim())) records.push({ row: start, cells });
    cells = [];
    cell = "";
    afterQuote = false;
    if (records.length > 5001) throw new Error("Plik mo\u017Ce zawiera\u0107 maksymalnie 5000 produkt\xF3w.");
  };
  for (let i = 0; i < text3.length; i++) {
    const c = text3[i];
    if (quoted) {
      if (c === '"') {
        if (text3[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else {
        cell += c;
        if (c === "\n") line++;
      }
      continue;
    }
    if (c === delimiter) {
      cells.push(cell);
      cell = "";
      afterQuote = false;
    } else if (c === "\r" || c === "\n") {
      flush();
      if (c === "\r" && text3[i + 1] === "\n") i++;
      line++;
      start = line;
    } else if (c === '"' && !cell && !afterQuote) quoted = true;
    else if (c === '"' || afterQuote && c.trim()) throw new Error(`Nieprawid\u0142owy cudzys\u0142\xF3w w wierszu ${line}.`);
    else if (!afterQuote) cell += c;
  }
  if (quoted) throw new Error("Niezamkni\u0119ty cudzys\u0142\xF3w w pliku CSV.");
  flush();
  const header = records.shift();
  if (!header) throw new Error("Plik jest pusty.");
  return { header: header.cells, records };
}
function suggestCSVMapping(header, format) {
  const keys = header.map(headerKey);
  const mapping = {};
  for (const [index, key3] of keys.entries()) if (aliases[key3] && mapping[aliases[key3]] === void 0) mapping[aliases[key3]] = index;
  const vendor = format === "woocommerce" ? {
    regular_price: ["cena", "cena_regularna", "regular_price"],
    stock_quantity: ["stan_magazynowy", "stock"],
    image: ["obrazki", "obrazy", "images"],
    ean: ["gtin,_upc,_ean_lub_isbn", "gtin,_upc,_ean,_or_isbn"]
  } : format === "prestashop" ? {
    sku: ["reference", "sku"],
    name: ["nazwa_pl", "name", "nazwa"],
    regular_price: ["cena_detaliczna_brutto", "price_tax_included", "price"],
    stock_quantity: ["stan_magazynowy", "quantity"],
    description: ["opis_pelny_pl", "description"],
    short_description: ["opis_krotki_pl", "description_short"],
    ean: ["ean13", "ean"],
    image: ["url_zdjecia", "image_url"]
  } : {};
  for (const [field2, candidates] of Object.entries(vendor)) {
    const index = candidates.map((key3) => keys.indexOf(key3)).find((index2) => index2 >= 0);
    if (index !== void 0) mapping[field2] = index;
  }
  return mapping;
}
function parseProductCSV(source, format = "custom", mapping) {
  const table = readCSVTable(source), header = table.header, records = table.records;
  const selected = mapping ?? suggestCSVMapping(header, format);
  const idIndex = header.map(headerKey).findIndex((key3) => (format === "prestashop" ? ["id_product"] : ["identyfikator", "id"]).includes(key3));
  if (selected.name === void 0 || selected.sku === void 0 && (format === "custom" || idIndex < 0)) throw new Error("Wybierz kolumny sku oraz nazwa (lub name).");
  const indices = Object.values(selected);
  if (indices.some((index) => !Number.isInteger(index) || index < 0 || index >= header.length) || new Set(indices).size !== indices.length) throw new Error("Ka\u017Cde pole musi wskazywa\u0107 inn\u0105, istniej\u0105c\u0105 kolumn\u0119.");
  const rows = [], errors = [], seen = /* @__PURE__ */ new Map();
  const identities = /* @__PURE__ */ new Map();
  const headerKeys = header.map(headerKey), primaryImageIndex = format === "prestashop" ? headerKeys.indexOf("zdjecie_glowne") : -1;
  for (const record of records) {
    try {
      if (record.cells.length !== header.length) throw new Error("Liczba p\xF3l nie zgadza si\u0119 z nag\u0142\xF3wkiem.");
      const input2 = {};
      for (const [field2, index] of Object.entries(selected)) input2[field2] = record.cells[index].trim();
      if (format !== "custom") {
        if (!input2.sku && idIndex >= 0 && record.cells[idIndex].trim()) input2.sku = `${format}-${record.cells[idIndex].trim()}`;
        if (input2.regular_price && /^\d+(?:[.,]\d+)?$/.test(input2.regular_price)) input2.regular_price = Number(input2.regular_price.replace(",", ".")).toFixed(2);
      }
      const product = normalizeCSVProduct(input2);
      const existing = seen.get(product.sku);
      if (existing !== void 0 && format === "prestashop") {
        const identity = idIndex >= 0 ? record.cells[idIndex].trim() : "";
        const variationIndex2 = headerKeys.findIndex((key3) => ["id_product_attribute", "variation_id", "id_combination"].includes(key3));
        const sourceKey = JSON.stringify([identity, variationIndex2 >= 0 ? record.cells[variationIndex2].trim() : ""]);
        const priorProduct = rows[existing].product;
        const comparable = ({ image, images, ...fields3 }) => JSON.stringify(fields3);
        if (!identity || identities.get(product.sku) !== sourceKey || comparable(priorProduct) !== comparable(product)) {
          throw new Error(`Konflikt SKU z wierszem ${rows[existing].row}: r\xF3\u017Cne produkty lub dane. Nie po\u0142\u0105czono rekord\xF3w.`);
        }
        const prior = rows[existing].product, merged = [.../* @__PURE__ */ new Set([...prior.images, ...product.images])];
        const primary = primaryImageIndex >= 0 && /^(1|true|yes|tak)$/i.test(record.cells[primaryImageIndex]?.trim() || "");
        prior.images = primary && product.image ? [product.image, ...merged.filter((url) => url !== product.image)] : merged;
        prior.image = prior.images[0] || "";
        continue;
      }
      if (existing !== void 0) {
        errors.push({ row: record.row, sku: product.sku, status: "skipped", message: "Duplicate SKU in file." });
        continue;
      }
      const variationIndex = headerKeys.findIndex((key3) => ["id_product_attribute", "variation_id", "id_combination"].includes(key3));
      identities.set(product.sku, JSON.stringify([idIndex >= 0 ? record.cells[idIndex].trim() : "", variationIndex >= 0 ? record.cells[variationIndex].trim() : ""]));
      seen.set(product.sku, rows.length);
      rows.push({ row: record.row, product });
    } catch (error) {
      errors.push({ row: record.row, status: "error", message: error.message });
    }
  }
  if (!rows.length && !errors.length) throw new Error("Brak produkt\xF3w pod nag\u0142\xF3wkiem.");
  return { rows, errors };
}
function safeDescription(value) {
  if (!/<[a-z][^>]*>/i.test(value)) return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return value.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "").replace(/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/gi, "&amp;").replace(/<\s*(\/?)\s*([a-z0-9]+)\b[^>]*>/gi, (_whole, close2, rawName) => {
    const name = rawName.toLowerCase();
    if (!allowedTags.has(name)) return "";
    if (name === "br") return "<br>";
    return close2 ? "</" + name + ">" : "<" + name + ">";
  });
}
function csvCatalogProduct(product, id) {
  const urls = product.images?.length ? product.images : product.image ? [product.image] : [];
  return { ...product, id, type: "simple", status: "draft", price: product.regular_price, sale_price: null, currency: "PLN", manage_stock: product.stock_quantity !== null, stock_status: product.stock_quantity === 0 ? "outofstock" : "instock", description: safeDescription(product.description), short_description: safeDescription(product.short_description), images: urls.map((url) => ({ url, alt: product.name })), categories: product.category ? [{ id: `csv-category-${id}`, name: product.category }] : [], attributes: [], parent_id: null };
}
var aliases, headerKey, allowedTags;
var init_csv_products = __esm({
  "src/lib/csv-products.ts"() {
    "use strict";
    aliases = { sku: "sku", nazwa: "name", name: "name", kategoria: "category", kategorie: "category", category: "category", categories: "category", category_name: "category", cena: "regular_price", price: "regular_price", regular_price: "regular_price", stan: "stock_quantity", stock: "stock_quantity", stock_quantity: "stock_quantity", opis: "description", description: "description", krotki_opis: "short_description", short_description: "short_description", ean: "ean", gtin: "ean", zdjecie: "image", image: "image", image_url: "image" };
    headerKey = (value) => value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/\s+/g, "_");
    allowedTags = /* @__PURE__ */ new Set(["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "div", "span", "table", "thead", "tbody", "tfoot", "tr", "th", "td"]);
  }
});

// src/lib/allegro-parameters.ts
function normalizeParameters(value) {
  if (value === void 0) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error("Nieprawid\u0142owa lista parametr\xF3w Allegro.");
  const ids2 = /* @__PURE__ */ new Set();
  return value.map((item) => {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !/^\d{1,30}$/.test(item.id) || ids2.has(item.id) || typeof item.name !== "string" || item.name.length > 200 || typeof item.product !== "boolean") throw new Error("Nieprawid\u0142owy parametr Allegro.");
    ids2.add(item.id);
    const result = { id: item.id, name: item.name, product: item.product };
    for (const key3 of ["values", "valuesIds"]) {
      if (item[key3] === void 0) continue;
      if (!Array.isArray(item[key3]) || item[key3].length > 100 || item[key3].some((v) => typeof v !== "string" || v.length > 2e3)) throw new Error(`Nieprawid\u0142owa warto\u015B\u0107 parametru ${item.name}.`);
      result[key3] = item[key3].map((v) => v.trim()).filter(Boolean);
    }
    if (item.rangeValue !== void 0) {
      if (!item.rangeValue || ["from", "to"].some((key3) => typeof item.rangeValue[key3] !== "string" || item.rangeValue[key3].length > 100)) throw new Error(`Nieprawid\u0142owy zakres parametru ${item.name}.`);
      result.rangeValue = { from: item.rangeValue.from.trim(), to: item.rangeValue.to.trim() };
    }
    return result;
  }).filter((item) => item.values?.length || item.valuesIds?.length || item.rangeValue?.from || item.rangeValue?.to);
}
var init_allegro_parameters = __esm({
  "src/lib/allegro-parameters.ts"() {
    "use strict";
  }
});

// src/lib/allegro-drafts.ts
var allegro_drafts_exports = {};
__export(allegro_drafts_exports, {
  draftIssues: () => draftIssues,
  missingParameters: () => missingParameters,
  normalizeDraft: () => normalizeDraft,
  parameterError: () => parameterError,
  parameterField: () => parameterField,
  parameterIssues: () => parameterIssues,
  parameterRequired: () => parameterRequired,
  publicationIssues: () => publicationIssues
});
function normalizeDraft(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Nieprawid\u0142owy szkic.");
  const input2 = value;
  const text3 = (key3, max) => {
    if (typeof input2[key3] !== "string" || input2[key3].length > max) throw new Error(`Nieprawid\u0142owe pole: ${key3}.`);
    return input2[key3].trim();
  };
  const productId = text3("productId", 100);
  if (!/^(?:[\w-]+|\d{1,12}:\d{1,12})$/.test(productId)) throw new Error("Nieprawid\u0142owy identyfikator produktu.");
  const price = text3("price", 30).replace(",", ".");
  if (price && (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > 999999999)) throw new Error("Cena musi by\u0107 liczb\u0105 nieujemn\u0105 z maksymalnie dwoma miejscami po przecinku.");
  const quantity = input2.quantity;
  if (quantity !== null && (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 0)) throw new Error("Ilo\u015B\u0107 musi by\u0107 liczb\u0105 ca\u0142kowit\u0105 nie mniejsz\u0105 od zera.");
  if (!Array.isArray(input2.images) || input2.images.length > 16 || input2.images.some((item) => typeof item !== "string" || item.length > 2e3 || !/^https:\/\//i.test(item))) throw new Error("Podaj maksymalnie 16 adres\xF3w zdj\u0119\u0107 HTTPS.");
  const categoryId = text3("categoryId", 30);
  if (categoryId && !/^\d+$/.test(categoryId)) throw new Error("ID kategorii powinno zawiera\u0107 tylko cyfry.");
  const parameters = normalizeParameters(input2.parameters);
  const parameterCategoryId = input2.parameterCategoryId === void 0 ? "" : text3("parameterCategoryId", 30);
  if (parameters.length && parameterCategoryId !== categoryId) throw new Error("Pobierz parametry dla aktualnej kategorii Allegro.");
  const condition = text3("condition", 30);
  const allegroProductId = input2.allegroProductId === void 0 ? "" : text3("allegroProductId", 100);
  if (allegroProductId && !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(allegroProductId)) throw new Error("Nieprawid\u0142owy identyfikator produktu Allegro.");
  if (!["", "new", "used", "refurbished"].includes(condition)) throw new Error("Nieprawid\u0142owy stan produktu.");
  const sku = input2.sku === void 0 ? "" : text3("sku", 100);
  const manufacturer = input2.manufacturer === void 0 ? "" : text3("manufacturer", 200);
  const manufacturerCode = input2.manufacturerCode === void 0 ? "" : text3("manufacturerCode", 200);
  const offerTemplate = input2.offerTemplate == null ? null : normalizeAllegroTemplate(input2.offerTemplate);
  const safetyInformation = input2.safetyInformation === void 0 ? "" : text3("safetyInformation", 5e3);
  const responsibleProducerName = input2.responsibleProducerName === void 0 ? "" : text3("responsibleProducerName", 100);
  const responsiblePersonId = input2.responsiblePersonId === void 0 ? "" : text3("responsiblePersonId", 100);
  if (responsiblePersonId && !/^[\w-]+$/.test(responsiblePersonId)) throw new Error("Nieprawid\u0142owy identyfikator osoby odpowiedzialnej.");
  if (responsibleProducerName.length > 50) throw new Error("Producent odpowiedzialny (GPSR): maksymalnie 50 znak\xF3w. Podaj nazw\u0119 danych producenta zapisan\u0105 na koncie Allegro.");
  return {
    safetyInformation,
    responsibleProducerName,
    productId,
    sku,
    manufacturer,
    manufacturerCode,
    offerTemplate,
    allegroProductId,
    parameters,
    parameterCategoryId,
    title: text3("title", 200),
    price,
    quantity,
    categoryId,
    ean: text3("ean", 50),
    description: text3("description", 5e4),
    images: input2.images,
    condition,
    ...responsiblePersonId ? { responsiblePersonId } : {},
    shippingRatesId: text3("shippingRatesId", 100),
    returnPolicyId: text3("returnPolicyId", 100),
    warrantyId: text3("warrantyId", 100),
    handlingTime: text3("handlingTime", 30)
  };
}
function draftIssues(draft) {
  const issues = [];
  if (!draft.title.trim()) issues.push("tytu\u0142");
  if (!(Number(draft.price) > 0)) issues.push("cena");
  if (!(draft.quantity !== null && draft.quantity > 0)) issues.push("ilo\u015B\u0107");
  if (!draft.categoryId) issues.push("kategoria");
  if (!draft.images.length) issues.push("zdj\u0119cia");
  if (!draft.description.trim() && !draft.offerTemplate) issues.push("opis");
  return issues;
}
function publicationIssues(draft) {
  const issues = draftIssues(draft);
  if (draft.title.trim().length < 12 || draft.title.trim().length > 75) issues.push("tytu\u0142 (12\u201375 znak\xF3w)");
  if (!draft.condition) issues.push("stan produktu");
  if (!draft.shippingRatesId) issues.push("cennik wysy\u0142ki");
  if (!draft.returnPolicyId) issues.push("warunki zwrot\xF3w");
  if (!draft.warrantyId) issues.push("warunki reklamacji");
  if (!draft.handlingTime) issues.push("czas wysy\u0142ki");
  if (!draft.responsibleProducerName?.trim()) issues.push("Producent odpowiedzialny (GPSR) - wpisz nazw\u0119 danych producenta zapisanych na koncie Allegro");
  else if (draft.responsibleProducerName.trim().length > 50) issues.push("Producent odpowiedzialny (GPSR) - maksymalnie 50 znak\xF3w");
  return issues;
}
function parameterField(d) {
  const name = d.name.trim().toLocaleLowerCase("pl");
  if (d.id === "11323") return "condition";
  if (/^(ean|gtin)\b/i.test(name)) return "ean";
  if (name === "producent") return "manufacturer";
  if (d.id === "224017" || name === "kod producenta") return "manufacturerCode";
  return "parameter-" + d.id;
}
function parameterRequired(d, draft) {
  return !!(d.required || d.requiredForProduct && !draft.allegroProductId);
}
function parameterError(draft, d) {
  const field2 = parameterField(d);
  if (field2 === "condition" || field2 === "ean" && draft.allegroProductId) return;
  const direct = field2 === "manufacturer" || field2 === "manufacturerCode" || field2 === "ean" ? draft[field2]?.trim() : void 0;
  const saved = draft.parameterCategoryId === draft.categoryId ? draft.parameters?.find((p) => p.id === d.id) : void 0;
  const required = parameterRequired(d, draft);
  const rules = d.restrictions || {};
  const ids2 = saved?.valuesIds?.filter((id) => id.trim()) || [];
  let values = direct ? [direct] : saved?.values?.map((v) => v.trim()).filter(Boolean) || [];
  if (rules.range) {
    const from = saved?.rangeValue?.from.trim(), to = saved?.rangeValue?.to.trim();
    if (!required && !from && !to) return;
    if (!from || !to) return "Podaj obie granice zakresu.";
    values = [from, to];
  } else if (d.type === "dictionary") {
    if (direct) {
      if (d.dictionary?.length && !d.options?.customValuesEnabled && !d.dictionary.some((entry) => entry.value.trim().toLocaleLowerCase("pl") === direct.toLocaleLowerCase("pl")))
        return "Wybierz warto\u015B\u0107 z listy dla tej kategorii.";
      return;
    }
    if (!ids2.length) return required || values.length ? "Wybierz warto\u015B\u0107 z listy." : void 0;
    if (!rules.multipleChoices && ids2.length > 1) return "Wybierz tylko jedn\u0105 warto\u015B\u0107.";
    if (new Set(ids2).size !== ids2.length) return "Usu\u0144 powtarzaj\u0105ce si\u0119 warto\u015Bci.";
    if (d.dictionary?.length && ids2.some((id) => !d.dictionary.some((entry) => entry.id === id)))
      return "Wybierz ponownie warto\u015B\u0107 z aktualnej listy.";
    if (d.options?.customValuesEnabled && ids2.includes(d.options.ambiguousValueId || "") && !values.length)
      return "Wpisz w\u0142asn\u0105 warto\u015B\u0107 dla wybranej opcji.";
    return;
  }
  if (!values.length) return required ? "Uzupe\u0142nij parametr." : void 0;
  if (!rules.range && rules.allowedNumberOfValues != null && values.length > rules.allowedNumberOfValues)
    return `Maksymalna liczba warto\u015Bci: ${rules.allowedNumberOfValues}.`;
  for (const value of values) {
    if (d.type === "integer" || d.type === "float") {
      if (d.type === "integer" && !/^-?\d+$/.test(value)) return "Wpisz liczb\u0119 ca\u0142kowit\u0105.";
      if (!/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) return "Wpisz prawid\u0142ow\u0105 liczb\u0119.";
      if (rules.min != null && Number(value) < rules.min) return `Minimalna warto\u015B\u0107: ${rules.min}.`;
      if (rules.max != null && Number(value) > rules.max) return `Maksymalna warto\u015B\u0107: ${rules.max}.`;
      if (rules.precision != null && (value.split(".")[1]?.length || 0) > rules.precision)
        return `Maksymalna liczba miejsc po przecinku: ${rules.precision}.`;
    } else {
      if (rules.minLength != null && value.length < rules.minLength) return `Minimalna liczba znak\xF3w: ${rules.minLength}.`;
      if (rules.maxLength != null && value.length > rules.maxLength) return `Maksymalna liczba znak\xF3w: ${rules.maxLength}.`;
    }
  }
  if (rules.range && Number(values[0]) > Number(values[1])) return "Warto\u015B\u0107 \u201EOd\u201D nie mo\u017Ce by\u0107 wi\u0119ksza ni\u017C \u201EDo\u201D.";
}
function parameterIssues(draft, definitions) {
  return definitions.flatMap((parameter) => {
    const reason = parameterError(draft, parameter);
    return reason ? [{ parameter, reason }] : [];
  });
}
function missingParameters(draft, definitions) {
  return parameterIssues(draft, definitions).map((issue) => issue.parameter);
}
var init_allegro_drafts = __esm({
  "src/lib/allegro-drafts.ts"() {
    "use strict";
    init_allegro_parameters();
    init_allegro_templates();
  }
});

// src/lib/local-preview.ts
var local_preview_exports = {};
__export(local_preview_exports, {
  previewDatabase: () => previewDatabase,
  previewRequest: () => previewRequest
});
function read() {
  const defaults = initial();
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (saved?.store?.external_id === "wp_local" && Array.isArray(saved.products)) {
      const merge = (base, current) => [...base, ...Array.isArray(current) ? current : []].reduce((map, item) => map.set(String(item.id), item), /* @__PURE__ */ new Map());
      const defaultImages = new Map(defaults.products.map((product) => [String(product.id), product.images]));
      const products = [...merge(defaults.products, saved.products).values()].map((product) => ({
        ...product,
        images: product.images?.length ? product.images : defaultImages.get(String(product.id)) || []
      }));
      return { ...defaults, ...saved, products, orders: [...merge(defaults.orders, saved.orders).values()], managedAllegroOffers: [...merge(defaults.managedAllegroOffers, saved.managedAllegroOffers).values()] };
    }
  } catch {
  }
  return defaults;
}
function save(data) {
  localStorage.setItem(key, JSON.stringify(data));
}
async function previewDatabase(path, init = {}) {
  const url = new URL(path, "https://preview.invalid/");
  const data = read();
  const method = init.method?.toUpperCase() || "GET";
  if (url.pathname !== "/stores") return blocked();
  if (method === "GET") return Response.json([{ ...data.store, provider: "woocommerce" }]);
  if (method === "PATCH" && url.searchParams.get("id") === "eq.local-store") {
    const input2 = JSON.parse(String(init.body || "{}"));
    data.store.credentials = { ...data.store.credentials, inventory_sync: input2.credentials?.inventory_sync };
    save(data);
    return Response.json([data.store]);
  }
  return blocked();
}
function localTemplateContent(template, product) {
  const images = (product.images || []).map((image) => typeof image === "string" ? image : image?.src || image?.url).filter((value) => typeof value === "string" && /^https:\/\//i.test(value));
  const values = { name: String(product.name || ""), price: formatTemplatePrice(productTemplatePrice(product)), sku: String(product.sku || ""), manufacturer: "", parameters: "" };
  const tags = { nazwa: values.name, nazwa_oferty: values.name, opis: String(product.description || ""), opis_dodatkowy_1: String(product.description_additional_1 || ""), opis_dodatkowy_2: String(product.description_additional_2 || ""), opis_dodatkowy_3: String(product.description_additional_3 || ""), opis_dodatkowy_4: String(product.description_additional_4 || ""), cena: values.price, producent: "", cechy_lista: "", ean: String(product.ean || product.global_unique_id || ""), sku: values.sku };
  tags.opis_krotki = String(product.short_description || "");
  const substitute = (value) => value.replace(/\[([a-z_0-9]+)\]/g, (_match, key3) => tags[key3] ?? _match);
  const sections2 = [];
  for (const section of template.sections || []) {
    if (section.type === "image") {
      const imageIndex = section.imageSource?.startsWith("image_") ? Number(section.imageSource.slice(6)) - 1 : 0;
      const sourceImages = section.imageSource === "url" ? [section.imageUrl] : section.imageSource === "gallery" ? images : images.slice(imageIndex, imageIndex + 1);
      for (const url of sourceImages.filter(Boolean)) sections2.push({ type: "IMAGE", url });
    } else {
      const content = section.type === "product" ? (section.fields || []).filter((field2) => values[field2]).map((field2) => `${field2}: ${values[field2]}`).join("\n") : section.content || "";
      const text3 = substitute([section.heading, content].filter(Boolean).join("\n")).split(/\n+/).map((value) => value.trim()).filter(Boolean).map((value) => `<p>${value}</p>`).join("");
      if (text3) sections2.push({ type: "TEXT", content: text3 });
    }
  }
  return { images: [.../* @__PURE__ */ new Set([...images, ...sections2.filter((item) => item.type === "IMAGE").map((item) => item.url)])], description: { sections: sections2.length ? sections2.map((item) => ({ items: [item] })) : [{ items: [{ type: "TEXT", content: "<p></p>" }] }] } };
}
async function previewRequest(input2, init = {}) {
  const url = new URL(input2, location.origin);
  if (url.origin !== location.origin) return blocked();
  if (isLocalAIEnvironment() && ["/v1/admin/ai/message-settings", "/v1/admin/ai/message-replies"].includes(url.pathname)) {
    return fetch(url.pathname.replace("/v1/admin/", "/__local/"), init);
  }
  const data = read();
  const method = init.method?.toUpperCase() || "GET";
  if (url.pathname === "/v1/admin/order-office") {
    const { changeOffice: changeOffice2, commandSections: commandSections2, sections: sections2, emptyOffice: emptyOffice2, normalize: normalize2 } = await Promise.resolve().then(() => (init_order_office(), order_office_exports));
    const state = read();
    const view = url.searchParams.get("view");
    const section = view === "labels" ? "statusy" : view;
    if (!section || !Object.hasOwn(sections2, section)) return blocked();
    const current = state.orderOffice[section] ?? { ...emptyOffice2(), version: "", canManage: true };
    if (method === "GET") return Response.json(view === "labels" ? { statusy: current.statusy, assigned: current.assigned, tags: current.tools?.tags, pageSize: current.tools?.prefs.pageSize, scanner: current.tools?.prefs.scanner } : current);
    if (method !== "POST") return blocked();
    try {
      const { command, version } = JSON.parse(String(init.body));
      if (commandSections2[command.action] !== section) return blocked();
      if (version !== current.version) return Response.json({ error: "Od\u015Bwie\u017C widok przed zapisem." }, { status: 409 });
      const orders = state.orders.map((o) => normalize2(o, "woocommerce", state.store.external_id));
      state.orderOffice[section] = { ...changeOffice2(current, command, orders, "demo"), version: crypto.randomUUID(), canManage: true };
      save(state);
      return Response.json(state.orderOffice[section]);
    } catch (e) {
      return Response.json({ error: e.message }, { status: 400 });
    }
  }
  if (url.pathname === "/v1/admin/catalog/warehouse") {
    const { initialSettings: initialSettings2 } = await Promise.resolve().then(() => (init_product_settings(), product_settings_exports));
    const { emptyBook: emptyBook2, updateBook: updateBook2 } = await Promise.resolve().then(() => (init_warehouse(), warehouse_exports));
    const state = read();
    const sites = (state.productSettings?.settings ?? initialSettings2).entries.filter((e) => e.kind === "warehouse");
    const snapshot = { book: emptyBook2(), version: "", canManage: true, sites, ...state.warehouse };
    if (method === "GET") return Response.json(snapshot);
    if (method !== "POST") return blocked();
    try {
      const input3 = JSON.parse(String(init.body));
      if (input3.version !== snapshot.version) return Response.json({ error: "Dane zmieni\u0142y si\u0119. Od\u015Bwie\u017C widok." }, { status: 409 });
      state.warehouse = { book: updateBook2(snapshot.book, input3.change, sites, "demo"), version: crypto.randomUUID() };
      save(state);
      return Response.json({ ...snapshot, ...state.warehouse });
    } catch (e) {
      return Response.json({ error: e.message }, { status: 400 });
    }
  }
  if (url.pathname === "/v1/admin/catalog/settings") {
    const { initialSettings: initialSettings2, updateSnapshot: updateSnapshot2 } = await Promise.resolve().then(() => (init_product_settings(), product_settings_exports));
    const product = url.searchParams.get("product");
    const id = JSON.stringify([url.searchParams.get("store"), product]);
    const snapshot = {
      settings: initialSettings2,
      version: "",
      canManage: true,
      ...data.productSettings,
      ...product ? { itemVersion: "", ...data.productValues?.[id] } : {}
    };
    if (method === "GET") return Response.json(snapshot);
    if (method !== "PUT") return blocked();
    try {
      const next = updateSnapshot2(snapshot, JSON.parse(String(init.body)), !!product);
      if (product) {
        next.itemVersion = crypto.randomUUID();
        data.productValues = { ...data.productValues, [id]: { itemVersion: next.itemVersion, values: next.values } };
      } else {
        next.version = crypto.randomUUID();
        data.productSettings = next;
      }
      save(data);
      return Response.json(next);
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 });
    }
  }
  if (url.pathname.startsWith("/v1/admin/allegro/")) {
    const seller = { id: "preview-seller", name: "Konto demonstracyjne" };
    const shippingRates = [{ id: "standard", name: "Dostawa standardowa" }, { id: "parcel", name: "Automaty paczkowe" }, { id: "large", name: "Przesy\u0142ki wielkogabarytowe" }];
    if (url.pathname === "/v1/admin/allegro/bindings") {
      const current = data.allegroBindings || { version: "", rules: [] };
      if (method === "PUT") {
        const { parseRules: parseRules3 } = await Promise.resolve().then(() => (init_allegro_bindings(), allegro_bindings_exports));
        const input3 = JSON.parse(String(init.body));
        if (input3.version !== current.version || input3.sellerId !== seller.id) return Response.json({ error: "Od\u015Bwie\u017C powi\u0105zania." }, { status: 409 });
        data.allegroBindings = { version: crypto.randomUUID(), rules: parseRules3(input3.rules) };
        save(data);
      }
      return Response.json({ seller, ...data.allegroBindings || current });
    }
    if (method === "GET" && url.pathname === "/v1/admin/allegro/shipping-rates") {
      const id = url.searchParams.get("id");
      const names = id === "large" ? ["Transport paletowy"] : id === "parcel" ? ["Automat paczkowy"] : ["Kurier", "Punkt odbioru"];
      return Response.json(id ? { seller, rates: names.map((name, i) => ({ name, cost: { amount: id === "large" ? "99.00" : i ? "9.99" : "14.99", currency: "PLN" }, quantity: id === "large" ? 1 : 5 })) } : { seller, items: shippingRates });
    }
    if (method === "GET" && url.pathname === "/v1/admin/allegro/responsible-producers") {
      return Response.json({ seller, items: ["Meble ogrodowe", "O\u015Bwietlenie", "Narz\u0119dzia"].map((name, i) => ({
        id: "producer-" + i,
        name,
        producerData: {
          tradeName: ["Ogr\xF3d Demo", "\u015Awiat\u0142o Demo", "Warsztat Demo"][i],
          address: { countryCode: "PL", city: ["Pozna\u0144", "Warszawa", "Krak\xF3w"][i], postalCode: ["60-001", "00-001", "30-001"][i], street: "Przyk\u0142adowa " + (i + 1) },
          contact: { email: "producent" + (i + 1) + "@example.invalid" }
        }
      })) });
    }
    if (method === "GET" && url.pathname === "/v1/admin/allegro/responsible-persons") {
      return Response.json({ seller, items: ["Dom i ogr\xF3d", "Akcesoria"].map((name, i) => ({
        id: "person-" + i,
        name,
        personalData: { name: "Dystrybutor demo " + (i + 1), address: { countryCode: "PL", city: i ? "Pozna\u0144" : "Warszawa", postalCode: i ? "60-001" : "00-001", street: "Przyk\u0142adowa 1" }, contact: { email: "gpsr" + i + "@example.invalid" } }
      })) });
    }
    if (method === "GET" && url.pathname === "/v1/admin/allegro/settings") return Response.json({ shippingRates, returnPolicies: [], impliedWarranties: [] });
  }
  if (url.pathname === "/v1/admin/ai/settings") {
    if (method === "PUT") {
      try {
        const input3 = JSON.parse(String(init.body || "{}"));
        const model = typeof input3.model === "string" ? input3.model.trim() : "";
        const prompt = typeof input3.prompt === "string" ? input3.prompt.trim() : "";
        if (!/^[a-zA-Z0-9._:-]{2,100}$/.test(model)) throw new Error("Podaj prawid\u0142ow\u0105 nazw\u0119 modelu.");
        if (!prompt || prompt.length > 2e4) throw new Error("Prompt jest wymagany i mo\u017Ce mie\u0107 maksymalnie 20000 znak\xF3w.");
        const items = input3.prompts ?? data.aiSettings.prompts;
        if (!Array.isArray(items) || items.length > 20) throw new Error("Mo\u017Cesz zapisa\u0107 maksymalnie 20 prompt\xF3w.");
        const prompts = items.map((item, index) => {
          const name = typeof item?.name === "string" ? item.name.trim() : "";
          const content = typeof item?.prompt === "string" ? item.prompt.trim() : "";
          if (!name || name.length > 100) throw new Error(`Nazwa promptu nr ${index + 1} jest wymagana i mo\u017Ce mie\u0107 maksymalnie 100 znak\xF3w.`);
          if (!content || content.length > 2e4) throw new Error(`Prompt nr ${index + 1} jest wymagany i mo\u017Ce mie\u0107 maksymalnie 20000 znak\xF3w.`);
          return { id: typeof item.id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(item.id) ? item.id : crypto.randomUUID(), name, prompt: content };
        });
        data.aiSettings = { model, prompt, prompts };
        save(data);
      } catch (error) {
        return Response.json({ error: error.message }, { status: 422 });
      }
    }
    if (method === "GET" || method === "PUT") return Response.json({ ...data.aiSettings, preview: true, serverReady: true, configured: false, keyHint: "" });
    return Response.json({ error: "Niedozwolona metoda." }, { status: 405 });
  }
  if (url.pathname === "/v1/admin/jobs" && method === "GET") return Response.json({ jobs: [] });
  if (url.pathname === "/v1/admin/ai/message-settings") {
    if (method === "GET") return Response.json({ configured: false, keyHint: "", model: "", prompt: "", history: "", fileName: "", updatedAt: null });
    if (method === "PUT") {
      const input3 = JSON.parse(String(init.body || "{}"));
      return Response.json({ configured: true, keyHint: "\u2022\u2022\u2022\u2022demo", model: String(input3.model || ""), prompt: String(input3.prompt || ""), history: String(input3.history || ""), fileName: String(input3.fileName || ""), updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
    }
  }
  if (url.pathname === "/v1/admin/activity") {
    if (method === "GET") {
      if (data.activityDemoVersion !== 1) {
        const examples = [
          ["anna@example.invalid", "Zam\xF3wienia", "Zmieniono status zam\xF3wienia", "Zam\xF3wienie TEST-101: w realizacji.", "user", "OK"],
          ["michal@example.invalid", "Wiadomo\u015Bci eBay", "Odpowiedziano kupuj\u0105cemu", "Rozmowa garden_fan_uk.", "user", "OK"],
          ["przemek@example.invalid", "Produkty", "Zaktualizowano produkt", "Zmieniono cen\u0119 i stan magazynowy.", "user", "OK"],
          ["anna@example.invalid", "Wiadomo\u015Bci Allegro", "Odpowiedziano kupuj\u0105cemu", "Rozmowa anna_kowalska.", "user", "OK"],
          ["michal@example.invalid", "Integracje", "Zako\u0144czono synchronizacj\u0119", "Zaktualizowano 12 ofert.", "sync", "OK"],
          ["przemek@example.invalid", "Import", "Nie uda\u0142o si\u0119 zaimportowa\u0107 produktu", "Brak wymaganego kodu SKU w pliku.", "error", "error"]
        ].map(([user_email, module, action, details2, type, status], index) => ({
          id: `demo-team-activity-${index}`,
          created_at: new Date(Date.now() - (index + 1) * 36e5).toISOString(),
          user_email,
          module,
          action,
          details: details2,
          type,
          status
        }));
        data.activity = [...data.activity || [], ...examples];
        data.activityDemoVersion = 1;
        save(data);
      }
      const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
      const requestedLimit = Number(url.searchParams.get("limit")) || 250;
      const limit = Math.min(250, Math.max(1, Math.floor(requestedLimit)));
      const events3 = [...data.activity || []].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map((event) => ({ user_email: "Podgl\u0105d lokalny", ...event })).slice(offset, offset + limit);
      return Response.json({ events: events3, nextOffset: events3.length === limit ? offset + events3.length : null, retentionDays: 7 });
    }
    if (method === "DELETE") {
      data.activity = [];
      data.activityDemoVersion = 1;
      save(data);
      return Response.json({ deleted: true });
    }
    return blocked();
  }
  const sourceMatch = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/source$/);
  if (method === "GET" && ["/v1/admin/catalog/products", "/v1/admin/catalog/quality"].includes(url.pathname)) {
    const { productQuality: productQuality2, matchesProductFilters: matchesProductFilters2, filterValues: filterValues2, productFilterValue: productFilterValue2 } = await Promise.resolve().then(() => (init_product_filters(), product_filters_exports));
    const ids2 = JSON.parse(url.searchParams.get("stores") || "[]");
    const all = [
      ...data.products.map((p) => ({ ...p, store_id: "wp_local" })),
      ...data.csvConnected ? data.csvProducts.map((p) => ({ ...p, store_id: "csv_local" })) : []
    ].filter((p) => ids2.includes(p.store_id));
    if (url.pathname === "/v1/admin/catalog/quality") return Response.json(productQuality2(all));
    const search = (url.searchParams.get("search") || "").trim().toLocaleLowerCase("pl");
    const status = url.searchParams.get("status"), stock = url.searchParams.get("stock");
    const filters = JSON.parse(url.searchParams.get("filters") || "{}");
    const sort = url.searchParams.get("sort") || "name", direction = url.searchParams.get("direction") === "desc" ? -1 : 1;
    const products = all.filter((p) => (!search || `${p.name} ${p.sku} ${p.id}`.toLocaleLowerCase("pl").includes(search)) && (!status || p.status === status) && matchesProductFilters2(p, filters) && (!stock || (stock === "unknown" ? p.stock_quantity == null : p.stock_quantity != null && (stock === "available" ? Number(p.stock_quantity) > 0 : Number(p.stock_quantity) <= 0)))).sort((a, b) => {
      if (["price", "stock_quantity"].includes(sort)) {
        const x = productFilterValue2(a, sort), y = productFilterValue2(b, sort);
        const missingX = x == null || x === "" || !Number.isFinite(Number(x));
        const missingY = y == null || y === "" || !Number.isFinite(Number(y));
        if (missingX || missingY) return Number(missingX) - Number(missingY);
        const delta = (Number(x) - Number(y)) * direction;
        if (delta) return delta;
      }
      return String(a.name).localeCompare(String(b.name), "pl") || String(a.id).localeCompare(String(b.id));
    });
    const offset = Number(url.searchParams.get("offset")) || 0, limit = Math.min(50, Number(url.searchParams.get("limit")) || 50);
    return Response.json({
      total: products.length,
      facets: Object.fromEntries(["categories", "manufacturer", "supplier"].map((k) => [
        k,
        [...new Set(all.flatMap((p) => filterValues2(productFilterValue2(p, k))))].sort()
      ])),
      products: products.slice(offset, offset + limit).map((p) => Object.fromEntries([
        ...["id", "name", "sku", "price", "regular_price", "stock_quantity", "status", "currency", "store_id"].map((k) => [k, p[k]]),
        ["images", p.images?.[0] ? [{ url: p.images[0].url, thumbnailUrl: catalogThumbnails.get(p.images[0].url) }] : []]
      ]))
    });
  }
  const mediaUpload = url.pathname.match(/^\/v1\/admin\/(wordpress|csv)\/stores\/([^/]+)\/products\/([^/]+)\/media$/);
  if (method === "POST" && mediaUpload) {
    const product = (mediaUpload[1] === "csv" ? data.csvProducts : data.products).find((p) => String(p.id) === decodeURIComponent(mediaUpload[3]));
    if (!product) return Response.json({ error: "Nie znaleziono produktu." }, { status: 404 });
    const file = init.body instanceof FormData ? init.body.get("file") : null;
    if (!(file instanceof File) || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      return Response.json({ error: "Wybierz JPG, PNG, WebP lub GIF do 5 MB." }, { status: 400 });
    }
    const imageUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    return Response.json({ id: crypto.randomUUID(), url: imageUrl, alt: file.name, uploaded: true }, { status: 201 });
  }
  const details = url.pathname.match(/^\/v1\/admin\/(wordpress|csv)\/stores\/([^/]+)\/products\/([^/]+)$/);
  if (method === "GET" && details) {
    const product = (details[1] === "csv" ? data.csvProducts : data.products).find((p) => String(p.id) === decodeURIComponent(details[3]));
    return product ? Response.json({ product }) : Response.json({ error: "Nie znaleziono produktu." }, { status: 404 });
  }
  if (sourceMatch && method === "GET") {
    const offer = data.managedAllegroOffers?.find((item) => item.id === sourceMatch[1]);
    const product = data.products.find((item) => String(item.id) === offer?.sourceProductId);
    if (!product) return Response.json({ error: "Brak powi\u0105zania oferty z produktem Sellnexo." }, { status: 409 });
    const { combineProductDescription: combineProductDescription2, normalizeAllegroDescription: normalizeAllegroDescription2 } = await Promise.resolve().then(() => (init_allegro_description(), allegro_description_exports));
    const { templateForProduct: templateForProduct2 } = await Promise.resolve().then(() => (init_allegro_templates(), allegro_templates_exports));
    const template = templateForProduct2(data.allegroTemplates || [], product, "local-store");
    const content = template ? localTemplateContent(template, product) : { images: (product.images || []).map((image) => typeof image === "string" ? image : image.src || image.url), description: { sections: [{ items: [{ type: "TEXT", content: combineProductDescription2(product.short_description, product.description) }] }] } };
    return Response.json({ ...content, description: normalizeAllegroDescription2(content.description), productName: product.name || "" });
  }
  const activation = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/activate$/);
  if (activation && method === "POST") {
    const offer = data.managedAllegroOffers?.find((item) => item.id === activation[1]);
    if (!offer) return Response.json({ error: "Nie znaleziono oferty demonstracyjnej." }, { status: 404 });
    if (offer.publication?.status !== "INACTIVE") return Response.json({ error: "Mo\u017Cna wystawi\u0107 tylko szkic oferty." }, { status: 409 });
    const product = data.products.find((item) => String(item.id) === offer.sourceProductId);
    if (!product) return Response.json({ error: "Brak jednoznacznego powi\u0105zania oferty z produktem Sellnexo. Nie zmieniono oferty." }, { status: 409 });
    const { combineProductDescription: combineProductDescription2, normalizeAllegroDescription: normalizeAllegroDescription2 } = await Promise.resolve().then(() => (init_allegro_description(), allegro_description_exports));
    const { templateForProduct: templateForProduct2 } = await Promise.resolve().then(() => (init_allegro_templates(), allegro_templates_exports));
    const template = templateForProduct2(data.allegroTemplates || [], product, "local-store");
    try {
      offer.description = normalizeAllegroDescription2(template ? localTemplateContent(template, product).description : { sections: [{ items: [{ type: "TEXT", content: combineProductDescription2(product.short_description, product.description) }] }] });
      if (template) offer.images = localTemplateContent(template, product).images;
    } catch (error) {
      return Response.json({ error: `Popraw opis produktu w Sellnexo przed wystawieniem: ${error.message}` }, { status: 400 });
    }
    offer.publication.status = "ACTIVE";
    save(data);
    return Response.json({ pending: false });
  }
  const relist = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/relist$/);
  if (relist && method === "POST") {
    const offer = data.managedAllegroOffers?.find((item) => item.id === relist[1]);
    if (!offer) return Response.json({ error: "Nie znaleziono oferty demonstracyjnej." }, { status: 404 });
    if (offer.publication?.status !== "ENDED") return Response.json({ error: "Mo\u017Cna wystawi\u0107 ponownie tylko zako\u0144czon\u0105 ofert\u0119." }, { status: 409 });
    offer.publication.status = "ACTIVE";
    save(data);
    return Response.json({ pending: false });
  }
  const repair = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/repair$/);
  if (repair && method === "POST") {
    const offer = data.managedAllegroOffers?.find((item) => item.id === repair[1]);
    if (!offer || offer.publication?.status !== "INACTIVE") return Response.json({ error: "Mo\u017Cna poprawia\u0107 tylko szkic oferty." }, { status: 409 });
    const input3 = JSON.parse(String(init.body || "{}"));
    if ("description" in input3 || "images" in input3) return Response.json({ error: "Nieprawid\u0142owe pola poprawy szkicu." }, { status: 400 });
    if (offer.productSet?.[0]) {
      const set = offer.productSet[0];
      set.responsibleProducer = { type: "NAME", name: input3.responsibleProducerName };
      set.safetyInformation = { type: "TEXT", description: input3.safetyInformation };
      set.product ||= {};
      if (input3.productId) set.product.id = input3.productId;
      const part = set.product.parameters?.find((item) => /producent części/i.test(item.name || ""));
      if (part) part.values = [input3.manufacturerPart];
      else (set.product.parameters ||= []).push({ id: "preview-manufacturer-part", name: "Producent cz\u0119\u015Bci", values: [input3.manufacturerPart] });
    }
    save(data);
    return Response.json({ pending: false });
  }
  if (method === "GET" && url.pathname === "/v1/admin/allegro/catalog/products") {
    const phrase = (url.searchParams.get("phrase") || "").toLocaleLowerCase("pl");
    return Response.json({ products: (data.allegroProducts || []).filter((product) => product.name.toLocaleLowerCase("pl").includes(phrase)) });
  }
  const hideEnded = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/hide-ended$/);
  if (hideEnded && method === "POST") {
    const offer = data.managedAllegroOffers?.find((item) => item.id === hideEnded[1]);
    if (offer?.publication?.status !== "ENDED") return Response.json({ error: "Mo\u017Cna usun\u0105\u0107 z listy tylko zako\u0144czon\u0105 ofert\u0119." }, { status: 409 });
    data.hiddenEndedOfferIds = [.../* @__PURE__ */ new Set([...data.hiddenEndedOfferIds || [], hideEnded[1]])];
    save(data);
    return Response.json({ pending: false });
  }
  const managed = url.pathname.match(/^\/v1\/admin\/allegro\/offers(?:\/(\d+))?$/);
  if (managed) {
    const allOffers = data.managedAllegroOffers || [];
    if (!managed[1]) {
      const offers = allOffers.filter((offer2) => offer2.publication?.status !== "ENDED" || !(data.hiddenEndedOfferIds || []).includes(String(offer2.id)));
      const phrase = (url.searchParams.get("phrase") || "").toLowerCase(), status = url.searchParams.get("status");
      const isErrored = (offer2) => Array.isArray(offer2.validation?.errors) && offer2.validation.errors.length > 0;
      const filtered = offers.filter((offer2) => (!phrase || offer2.name.toLowerCase().includes(phrase) || offer2.id === phrase) && (!status || (status === "ERROR" ? isErrored(offer2) : offer2.publication.status === status)));
      const offset = Number(url.searchParams.get("offset")) || 0;
      const requestedLimit = Number(url.searchParams.get("limit")) || 50;
      const limit = Math.min(100, Math.max(1, Math.floor(requestedLimit)));
      const visibleOffers = filtered.slice(offset, offset + limit).map((offer2) => {
        const sourceProduct = data.products.find((product) => String(product.id) === String(offer2.sourceProductId));
        const sourceImage = sourceProduct?.images?.[0];
        const imageUrl = typeof sourceImage === "string" ? sourceImage : sourceImage?.url || sourceImage?.src;
        return imageUrl && !offer2.primaryImage ? { ...offer2, primaryImage: { url: imageUrl } } : offer2;
      });
      return Response.json({ offers: visibleOffers, totalCount: filtered.length, statusCounts: { ...Object.fromEntries(["ACTIVE", "ENDED", "ACTIVATING", "INACTIVE"].map((status2) => [status2, offers.filter((offer2) => offer2.publication.status === status2).length])), ERROR: offers.filter(isErrored).length } });
    }
    const offer = allOffers.find((offer2) => offer2.id === managed[1]);
    if (!offer) return Response.json({ error: "Nie znaleziono oferty demonstracyjnej." }, { status: 404 });
    if (method === "PATCH") {
      Object.assign(offer, JSON.parse(String(init.body)));
      offer.version = String(Number(offer.version || 0) + 1);
      save(data);
      return Response.json({ pending: false });
    }
    return Response.json(offer);
  }
  const base = "/v1/admin/wordpress/stores/wp_local";
  const productLinks = "/v1/admin/wordpress/stores/wp_local/product-links";
  if (url.pathname === productLinks) {
    data.productLinks ||= [];
    if (method === "GET") return Response.json({ links: data.productLinks });
    if (method === "POST") {
      const input3 = JSON.parse(String(init.body || "{}"));
      const source = data.products.find((item) => String(item.id) === String(input3.source_product_id));
      const target = data.products.find((item) => String(item.sku || "").toLocaleLowerCase("pl") === String(input3.target_sku || "").trim().toLocaleLowerCase("pl"));
      if (!source || !target) return Response.json({ error: "Nie znaleziono produktu o podanym SKU." }, { status: 404 });
      if (source.id === target.id) return Response.json({ error: "Produkt nie mo\u017Ce zosta\u0107 powi\u0105zany sam ze sob\u0105." }, { status: 409 });
      const link = { id: `${source.id}:${target.id}`, source_product_id: String(source.id), target_product_id: String(target.id), target_sku: target.sku, provider: "wordpress", store_id: "wp_local" };
      data.productLinks = [...data.productLinks.filter((item) => item.id !== link.id), link];
      save(data);
      return Response.json({ link }, { status: 201 });
    }
    return Response.json({ error: "Niedozwolona metoda." }, { status: 405 });
  }
  if (method === "GET" && url.pathname === "/v1/admin/allegro/product-links") {
    const sku = String(url.searchParams.get("sku") || "").trim().toLocaleLowerCase("pl");
    const offers = (data.managedAllegroOffers || []).filter((item) => String(item.external?.id || item.sku || "").trim().toLocaleLowerCase("pl") === sku || String(data.products.find((product) => String(product.id) === String(item.sourceProductId))?.sku || "").trim().toLocaleLowerCase("pl") === sku).map((item) => ({ id: String(item.id), name: item.name, sku: item.external?.id || sku, status: item.publication?.status || "UNKNOWN" }));
    return Response.json({ offers, drafts: [], matched_by: "sku" });
  }
  if (method === "GET" && url.pathname === "/v1/admin/integrations/stores") return Response.json([{ ...data.store, provider: "woocommerce" }, ...data.csvConnected ? [{ id: "local-csv", external_id: "csv_local", provider: "csv", name: "Produkty bez sklepu", site_url: "" }] : []]);
  if (method === "POST" && url.pathname === "/v1/admin/csv/stores") {
    data.csvConnected = true;
    save(data);
    return Response.json({ store_id: "csv_local" });
  }
  if (method === "DELETE" && url.pathname === "/v1/admin/csv/stores/csv_local") {
    data.csvConnected = false;
    data.csvProducts = [];
    save(data);
    return Response.json({ deleted: true, store_id: "csv_local" });
  }
  if (method === "POST" && url.pathname === "/v1/admin/csv/stores/csv_local/import") {
    const { normalizeCSVProduct: normalizeCSVProduct2, csvCatalogProduct: csvCatalogProduct2 } = await Promise.resolve().then(() => (init_csv_products(), csv_products_exports));
    const input3 = JSON.parse(String(init.body || "{}"));
    data.csvProducts ||= [];
    const results = [];
    for (const row of input3.rows) {
      try {
        const product = normalizeCSVProduct2(row.product);
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(product.sku));
        const id = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
        const existing = data.csvProducts.some((item) => item.id === id);
        if (!existing) data.csvProducts.push(csvCatalogProduct2(product, id));
        results.push({ row: row.row, sku: product.sku, status: existing ? "skipped" : "imported", message: existing ? "SKU ju\u017C istnieje." : "Dodano produkt (podgl\u0105d lokalny)." });
      } catch (error) {
        results.push({ row: row.row, status: "error", message: error.message });
      }
    }
    save(data);
    return Response.json({ results });
  }
  const csvBase = "/v1/admin/csv/stores/csv_local/products";
  if (method === "GET" && url.pathname === csvBase) {
    const products = data.csvProducts || [];
    const offset = Number(url.searchParams.get("offset")) || 0;
    const limit = Number(url.searchParams.get("limit")) || 2e3;
    return Response.json({ products: products.slice(offset, offset + limit), total: products.length });
  }
  if (url.pathname.startsWith(`${csvBase}/`)) {
    const id = decodeURIComponent(url.pathname.slice(csvBase.length + 1)), product = data.csvProducts?.find((item) => item.id === id);
    if (!product) return Response.json({ error: "Nie znaleziono produktu." }, { status: 404 });
    if (method === "PATCH") {
      Object.assign(product, JSON.parse(String(init.body || "{}")));
      save(data);
      return Response.json({ product });
    }
    if (method === "DELETE") {
      data.csvProducts = data.csvProducts.filter((item) => item.id !== id);
      save(data);
      return Response.json({ deleted: true });
    }
  }
  if (method === "GET" && url.pathname === "/v1/admin/allegro/status") return Response.json({ configured: Boolean(data.allegroPublicationPreview), connected: Boolean(data.allegroPublicationPreview), account: data.allegroPublicationPreview ? { id: "preview-seller", login: "Konto demonstracyjne" } : null });
  if (method === "GET" && url.pathname === "/v1/admin/allegro/categories") {
    const phrase = (url.searchParams.get("phrase") || "").trim().toLocaleLowerCase("pl");
    const categories = [
      { id: "12345", name: "Krzes\u0142a ogrodowe", path: "Dom i ogr\xF3d \u203A Meble ogrodowe" },
      { id: "9876", name: "Lampy ogrodowe", path: "Dom i ogr\xF3d \u203A O\u015Bwietlenie" },
      { id: "999", name: "Lampy przednie", path: "Motoryzacja \u203A O\u015Bwietlenie" },
      { id: "45678", name: "Narz\u0119dzia ogrodowe", path: "Dom i ogr\xF3d \u203A Ogr\xF3d" }
    ];
    if (url.searchParams.has("parent")) {
      const parent = url.searchParams.get("parent");
      const branches = [
        { id: "10", name: "Dom i ogr\xF3d", parent: "" },
        { id: "20", name: "Motoryzacja", parent: "" },
        { id: "11", name: "Meble ogrodowe", parent: "10" },
        { id: "12", name: "O\u015Bwietlenie", parent: "10" },
        { id: "13", name: "Ogr\xF3d", parent: "10" },
        { id: "21", name: "O\u015Bwietlenie", parent: "20" }
      ];
      return Response.json({ categories: [
        ...branches.filter((b) => b.parent === parent).map((b) => ({ ...b, leaf: false })),
        ...categories.filter((_, i) => ["11", "12", "21", "13"][i] === parent).map((c) => ({ ...c, leaf: true }))
      ] });
    }
    const terms = phrase.split(/\s+/).filter((term) => term.length > 1);
    const matches3 = categories.filter((item) => /^\d+$/.test(phrase) ? item.id === phrase : terms.length > 0 && terms.every((term) => (item.name + " " + item.path).toLocaleLowerCase("pl").includes(term)));
    return Response.json({ categories: !matches3.length && url.searchParams.get("suggest") === "1" ? categories : matches3 });
  }
  const categoryParameters = url.pathname.match(/^\/v1\/admin\/allegro\/categories\/(\d+)\/parameters$/);
  if (method === "GET" && categoryParameters) {
    const error = data.allegroCategoryErrors?.[categoryParameters[1]];
    const lighting = ["9876", "999"].includes(categoryParameters[1]);
    const examples = ["12345", "9876", "999", "45678"].includes(categoryParameters[1]) ? [
      { id: "110", name: "Marka", type: "string", required: true, options: { describesProduct: true }, restrictions: { maxLength: 100 } },
      { id: "111", name: "Kolor", type: "dictionary", requiredForProduct: true, options: { describesProduct: true }, dictionary: ["Bia\u0142y", "Czarny", "Szary"].map((value, i) => ({ id: String(300 + i), value })) },
      { id: "112", name: lighting ? "Moc" : "Waga", type: "float", unit: lighting ? "W" : "kg", restrictions: { min: 0, max: 1e3, precision: 2 }, options: { describesProduct: true } },
      { id: "113", name: "Liczba sztuk w zestawie", type: "integer", restrictions: { min: 1, max: 100 } }
    ] : [];
    return error ? Response.json({ error }, { status: 502 }) : Response.json({ parameters: data.allegroCategoryParameters?.[categoryParameters[1]] || examples });
  }
  if (method === "GET" && url.pathname === "/v1/admin/allegro/catalog/products") {
    const phrase = (url.searchParams.get("phrase") || "").toLocaleLowerCase("pl");
    return Response.json({ products: (data.allegroProducts || []).filter((product) => url.searchParams.get("mode") === "GTIN" ? product.ean === phrase : product.name.toLocaleLowerCase("pl").includes(phrase)) });
  }
  if (method === "GET" && url.pathname === `${base}/products`) {
    const offset = Number(url.searchParams.get("offset") || 0), limit = Number(url.searchParams.get("limit") || 100);
    return Response.json({ products: data.products.slice(offset, offset + limit), total: data.products.length });
  }
  const csvDrafts = url.pathname.startsWith("/v1/admin/allegro/stores/csv_local/drafts");
  const draftBase = `/v1/admin/allegro/stores/${csvDrafts ? "csv_local" : "wp_local"}/drafts`;
  const draftKey = csvDrafts ? "csvAllegroDrafts" : "allegroDrafts";
  if (method === "POST" && url.pathname.startsWith(`${draftBase}/`) && url.searchParams.get("action") === "publish" && data.allegroPublicationPreview) {
    const previous = data.allegroPublicationPreview;
    if (previous.status === "ACTIVE") return Response.json({ alreadyPublished: true, remoteStatus: "ACTIVE", publication: previous });
    if (url.searchParams.get("replaceOfferId") !== previous.offerId || url.searchParams.get("confirmSellerId") !== "preview-seller") return Response.json({ replacementAvailable: true, publication: previous, previousOffer: { status: previous.status, sellerId: "preview-seller", login: "Konto demonstracyjne" } });
    data.allegroPublicationPreview = { offerId: "22222222222", status: "ACTIVE" };
    save(data);
    return Response.json({ publication: data.allegroPublicationPreview });
  }
  if (method === "GET" && url.pathname === draftBase) return Response.json({ drafts: data[draftKey] || [] });
  if (method === "DELETE" && url.pathname.startsWith(`${draftBase}/`)) {
    const id = decodeURIComponent(url.pathname.slice(draftBase.length + 1));
    data[draftKey] = (data[draftKey] || []).filter((item) => item.productId !== id);
    save(data);
    return Response.json({ deleted: true });
  }
  if (method === "PUT" && url.pathname.startsWith(`${draftBase}/`)) {
    const { normalizeDraft: normalizeDraft2 } = await Promise.resolve().then(() => (init_allegro_drafts(), allegro_drafts_exports));
    try {
      const draft = { ...normalizeDraft2(JSON.parse(String(init.body))), updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
      if (!(csvDrafts ? data.csvProducts || [] : data.products).some((product) => String(product.id) === draft.productId)) return blocked();
      data[draftKey] = [...(data[draftKey] || []).filter((item) => item.productId !== draft.productId), draft];
      save(data);
      return Response.json({ draft });
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 });
    }
  }
  const templateBase = "/v1/admin/allegro/templates";
  if (method === "GET" && url.pathname === `${templateBase}/categories`) {
    const categories = /* @__PURE__ */ new Map();
    const catalogs = [
      { storeId: data.store.id, storeName: data.store.name, products: data.products },
      ...data.csvConnected ? [{ storeId: "local-csv", storeName: "Produkty bez sklepu", products: data.csvProducts }] : []
    ];
    for (const { storeId, storeName, products } of catalogs) for (const product of products) for (const category of Array.isArray(product.categories) ? product.categories : []) {
      const categoryId = String(category?.id ?? category?.slug ?? category?.name ?? category).trim();
      const categoryName = String(category?.name ?? category?.slug ?? category?.id ?? category).trim();
      if (categoryId && categoryName) categories.set(`${storeId}:${categoryId}`, { storeId, categoryId, categoryName, storeName });
    }
    return Response.json({ categories: [...categories.values()] });
  }
  if (method === "GET" && url.pathname === templateBase) return Response.json({ templates: data.allegroTemplates || [] });
  if (method === "DELETE" && url.pathname.startsWith(`${templateBase}/`)) {
    const id = decodeURIComponent(url.pathname.slice(templateBase.length + 1));
    data.allegroTemplates = (data.allegroTemplates || []).filter((item) => item.id !== id);
    save(data);
    return Response.json({ deleted: true });
  }
  if (method === "PUT" && url.pathname.startsWith(`${templateBase}/`)) {
    const { normalizeAllegroTemplate: normalizeAllegroTemplate2 } = await Promise.resolve().then(() => (init_allegro_templates(), allegro_templates_exports));
    try {
      const now = (/* @__PURE__ */ new Date()).toISOString(), template = normalizeAllegroTemplate2(JSON.parse(String(init.body)));
      const existing = (data.allegroTemplates || []).find((item) => item.id === template.id);
      const hasOtherDefault = (data.allegroTemplates || []).some((item) => item.id !== template.id && item.status === "active" && item.isDefault === true);
      const hasOtherActive = (data.allegroTemplates || []).some((item) => item.id !== template.id && item.status === "active");
      const isDefault = template.status === "active" && (template.isDefault || !hasOtherDefault && !existing?.isDefault && !hasOtherActive);
      const saved = { ...template, isDefault, createdAt: existing?.createdAt || now, updatedAt: now };
      if (isDefault) data.allegroTemplates = (data.allegroTemplates || []).map((item) => item.id === template.id ? item : { ...item, isDefault: false });
      data.allegroTemplates = [...(data.allegroTemplates || []).filter((item) => item.id !== template.id), saved];
      save(data);
      return Response.json({ template: saved });
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 });
    }
  }
  if (method === "GET" && url.pathname === `${base}/orders`) return Response.json({ orders: data.orders, total: data.orders.length });
  const orderStatus = url.pathname.match(/^\/v1\/admin\/wordpress\/stores\/wp_local\/orders\/(\d+)\/status$/);
  if (method === "POST" && orderStatus) {
    const order = data.orders.find((order2) => order2.id === orderStatus[1]);
    if (!order) return Response.json({ error: "Nie znaleziono zam\xF3wienia testowego." }, { status: 404 });
    const { status } = JSON.parse(String(init.body || "{}"));
    if (!["pending", "on-hold", "processing", "completed", "cancelled", "refunded", "failed"].includes(status)) return Response.json({ error: "Nieprawid\u0142owy status." }, { status: 400 });
    order.status = status;
    order.modified_at = (/* @__PURE__ */ new Date()).toISOString();
    save(data);
    return Response.json({ order });
  }
  if (method === "PATCH" && url.pathname.startsWith(`${base}/products/`)) {
    const id = decodeURIComponent(url.pathname.slice(`${base}/products/`.length));
    const product = data.products.find((product2) => product2.id === id);
    if (!product) return Response.json({ error: "Nie znaleziono produktu testowego." }, { status: 404 });
    const values = JSON.parse(String(init.body || "{}"));
    for (const field2 of ["name", "sku", "regular_price", "sale_price", "price", "stock_quantity", "weight", "height", "width", "length", "status", "short_description", "description", "images", "allegro_template_id", "description_additional_1", "description_additional_2", "description_additional_3", "description_additional_4"]) {
      if (field2 in values) product[field2] = values[field2];
    }
    save(data);
    return Response.json({ product });
  }
  return blocked();
}
var key, gardenImageNames, gardenImage, catalogThumbnails, demoProducts, demoOffers, initial, blocked;
var init_local_preview = __esm({
  "src/lib/local-preview.ts"() {
    "use strict";
    init_template_price();
    init_local_ai();
    key = /^\/demo(?:\/|$)/.test(location.pathname) ? "sellnexo-public-demo-v2" : "sellio-local-preview-v2";
    gardenImageNames = ["lawn-mower", "grill", "furniture", "hammock", "planter", "hose", "gazebo", "composter"];
    gardenImage = (index) => ({ url: new URL(`/images/demo-products/${gardenImageNames[index % gardenImageNames.length]}.png`, location.origin).href });
    catalogThumbnails = new Map(gardenImageNames.map((name, index) => [gardenImage(index).url, `/images/demo-products/thumbs/${name}.webp`]));
    demoProducts = Array.from({ length: 24 }, (_, index) => {
      const number = index + 1;
      const gardenNames = ["Kosiarka akumulatorowa GardenPro 40V", "Grill gazowy stalowy PatioChef", "Zestaw mebli ogrodowych Verona", "Hamak ogrodowy z moskitiera", "Donica tarasowa z wlokna szklanego", "Waz ogrodowy FlexGarden 30 m", "Pawilon ogrodowy z moskitiera", "Kompostownik ogrodowy EcoBox"];
      const name = `${gardenNames[index % gardenNames.length]} ${number}`;
      const price = (349 + index * 217 % 7600).toFixed(2);
      return {
        id: `demo-product-${number}`,
        name,
        sku: `DEMO-${String(number).padStart(3, "0")}`,
        type: "simple",
        status: number % 5 === 0 ? "draft" : "publish",
        regular_price: price,
        sale_price: number % 4 === 0 ? (Number(price) * 0.9).toFixed(2) : null,
        price,
        currency: "PLN",
        stock_quantity: number % 7 === 0 ? 0 : 3 + number * 4 % 28,
        stock_status: number % 7 === 0 ? "outofstock" : "instock",
        manage_stock: true,
        short_description: "Przyk\u0142adowy produkt demonstracyjny Sellnexo.",
        description: "Dane produktu demonstracyjnego do podgl\u0105du panelu.",
        images: [gardenImage(index)],
        categories: [{ id: "demo-category", name: number % 2 ? "Akcesoria 4x4" : "Zawieszenie" }],
        attributes: [],
        parent_id: null,
        fixture: true
      };
    });
    demoProducts.forEach((product) => {
      product.short_description = "Przykladowy produkt ogrodowy do demonstracji panelu.";
      product.description = "Dane testowe produktu z kategorii Ogr\xF3d.";
      product.categories = [{ id: "demo-garden-category", name: "Ogr\xF3d" }];
    });
    demoOffers = demoProducts.slice(0, 16).map((product, index) => ({
      id: String(9001 + index),
      name: product.name,
      sku: product.sku,
      sourceProductId: product.id,
      version: "1",
      external: { id: `DEMO-OFFER-${9001 + index}` },
      publication: { status: index % 6 === 0 ? "INACTIVE" : index % 5 === 0 ? "ENDED" : "ACTIVE" },
      stock: { available: product.stock_quantity, sold: index * 2 },
      sellingMode: { price: { amount: product.price, currency: "PLN" } },
      validation: { errors: [] },
      productSet: [],
      fixture: true
    }));
    initial = () => ({
      orderOffice: {},
      productSettings: void 0,
      warehouse: void 0,
      productValues: {},
      aiSettings: {
        model: "gpt-5-mini",
        prompt: "Napisz opis produktu po polsku na podstawie podanych danych. Nie wymy\u015Blaj parametr\xF3w produktu.",
        prompts: []
      },
      csvConnected: false,
      csvProducts: [],
      productLinks: [],
      store: { id: "local-store", external_id: "wp_local", name: "Sklep testowy", site_url: "https://example.invalid", credentials: { backend_url: location.origin } },
      products: [{
        id: "local-product",
        name: "Zestaw mebli ogrodowych Verona",
        sku: "OGROD-DEMO-001",
        type: "simple",
        status: "draft",
        regular_price: "249.00",
        sale_price: null,
        price: "249.00",
        currency: "PLN",
        stock_quantity: 10,
        stock_status: "instock",
        manage_stock: true,
        short_description: "Przyk\u0142adowy produkt do lokalnego podgl\u0105du panelu.",
        description: "Dane testowe. Zmiany zapisuj\u0105 si\u0119 tylko w tej przegl\u0105darce i nie trafiaj\u0105 do sklepu.",
        images: [gardenImage(2)],
        categories: [{ id: "local-garden-category", name: "Ogr\xF3d" }],
        attributes: [],
        parent_id: null,
        fixture: true
      }, ...demoProducts],
      allegroDrafts: [],
      allegroPublicationPreview: null,
      csvAllegroDrafts: [],
      allegroCategoryErrors: {},
      allegroCategoryParameters: {},
      allegroProducts: [],
      allegroTemplates: [],
      allegroBindings: { version: "", rules: [] },
      activity: [],
      activityDemoVersion: 0,
      managedAllegroOffers: demoOffers,
      hiddenEndedOfferIds: [],
      orders: Array.from({ length: 14 }, (_, index) => 101 + index).map((id) => ({
        id: String(id),
        number: `TEST-${id}`,
        status: id % 6 === 0 ? "completed" : id % 5 === 0 ? "on-hold" : id % 3 === 0 ? "pending" : "processing",
        created_at: new Date(Date.now() - (id - 101) * 864e5).toISOString(),
        modified_at: new Date(Date.now() - (id - 101) * 864e5).toISOString(),
        currency: "PLN",
        total: (264 + (id - 101) * 137.5).toFixed(2),
        total_tax: "49.37",
        discount_total: "0.00",
        shipping_total: "12.20",
        payment_method: "Przelew bankowy",
        shipping_method: "Kurier",
        date_paid: null,
        email: "klient@example.invalid",
        phone: null,
        billing: { first_name: "Klient", last_name: "Testowy", address_1: "Testowa 1", city: "Warszawa", postcode: "00-001", country: "PL" },
        shipping: { first_name: "Klient", last_name: "Testowy", address_1: "Testowa 1", city: "Warszawa", postcode: "00-001", country: "PL" },
        items: [{ id: "1", name: demoProducts[(id - 101) % demoProducts.length].name, sku: demoProducts[(id - 101) % demoProducts.length].sku, quantity: 1 + (id - 101) % 3, total: "202.43", total_tax: "46.57", variation_attributes: {} }],
        fixture: true
      }))
    });
    blocked = () => Response.json({ error: key === "sellnexo-public-demo-v2" ? "To wersja demo. Po\u0142\u0105czenia ze sklepami i us\u0142ugi zewn\u0119trzne s\u0105 wy\u0142\u0105czone." : "To podgl\u0105d lokalny. Po\u0142\u0105czenia z prawdziwym sklepem s\u0105 tutaj wy\u0142\u0105czone." }, { status: 403 });
  }
});

// src/components/allegro/AllegroDirectories.tsx
import { useEffect as useEffect3, useState as useState4 } from "react";
import {
  Alert as Alert2,
  Button as Button2,
  Card as Card2,
  Drawer as Drawer2,
  Empty as Empty2,
  Input as Input2,
  Popconfirm,
  Select as Select2,
  Tag as Tag2,
  Typography as Typography3,
  message
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  PlusOutlined,
  ReloadOutlined as ReloadOutlined2,
  SearchOutlined as SearchOutlined2,
  StarFilled as StarFilled2,
  StarOutlined as StarOutlined2
} from "@ant-design/icons";

// src/components/ui/AdminAntProvider.tsx
import { useEffect, useMemo, useState } from "react";
import { ConfigProvider, theme } from "antd";
import plPLModule from "antd/locale/pl_PL";

// src/components/ui/admin-theme.ts
var adminLayoutTokens = {
  fontFamily: 'Arial, "Segoe UI", sans-serif',
  fontSize: 14,
  borderRadius: 7,
  borderRadiusSM: 7,
  borderRadiusLG: 12,
  controlHeight: 42,
  controlHeightSM: 32,
  controlHeightLG: 48
};
var fieldSurface = {
  colorBgContainer: "var(--control-background)",
  colorBgContainerDisabled: "var(--control-background-disabled)"
};
var input = {
  ...fieldSurface,
  hoverBg: fieldSurface.colorBgContainer,
  activeBg: fieldSurface.colorBgContainer,
  hoverBorderColor: "var(--accent)",
  activeBorderColor: "var(--accent)",
  activeShadow: "0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent)",
  inputFontSize: 14,
  inputFontSizeSM: 14,
  paddingInline: 12
};
var adminComponents = {
  Input: input,
  InputNumber: input,
  DatePicker: input,
  Mentions: input,
  Select: {
    ...fieldSurface,
    selectorBg: fieldSurface.colorBgContainer,
    hoverBorderColor: "var(--accent)",
    activeBorderColor: "var(--accent)",
    activeOutlineColor: "color-mix(in srgb, var(--accent) 18%, transparent)",
    optionSelectedBg: "color-mix(in srgb, var(--accent) 12%, var(--surface))",
    optionSelectedColor: "var(--text)"
  },
  TreeSelect: fieldSurface,
  Cascader: fieldSurface,
  Button: {
    fontWeight: 400,
    contentFontSize: 14,
    contentFontSizeSM: 14,
    defaultBg: "var(--surface)",
    defaultColor: "var(--text)",
    defaultBorderColor: "var(--border)",
    defaultHoverBg: "var(--list-hover)",
    defaultHoverColor: "var(--accent)",
    defaultHoverBorderColor: "var(--accent)",
    defaultActiveBg: "var(--surface)",
    defaultActiveColor: "var(--accent)",
    defaultActiveBorderColor: "var(--accent)",
    defaultShadow: "none",
    primaryShadow: "none",
    dangerShadow: "none",
    primaryColor: "#fff"
  },
  Table: {
    selectionColumnWidth: 48,
    headerBg: "var(--list-header)",
    headerColor: "var(--text)",
    borderColor: "var(--border)",
    headerSplitColor: "var(--border)",
    rowHoverBg: "var(--list-hover)",
    rowSelectedBg: "color-mix(in srgb, var(--accent) 8%, var(--surface))",
    rowSelectedHoverBg: "color-mix(in srgb, var(--accent) 12%, var(--surface))",
    cellFontSize: 14,
    cellFontSizeMD: 14,
    cellFontSizeSM: 14,
    cellPaddingInline: 16,
    cellPaddingInlineMD: 16,
    cellPaddingInlineSM: 16,
    cellPaddingBlockSM: 12,
    headerBorderRadius: 12
  },
  Modal: {
    contentBg: "var(--surface)",
    headerBg: "var(--surface)",
    footerBg: "transparent",
    titleColor: "var(--text)",
    titleFontSize: 16,
    borderRadiusLG: 12
  },
  Pagination: { itemSize: 42, itemSizeSM: 32, itemActiveBg: "color-mix(in srgb, var(--accent) 12%, var(--surface))" },
  Descriptions: { labelBg: "var(--control-background)" },
  Tag: { defaultBg: "var(--surface)", defaultColor: "var(--text)" },
  Segmented: {
    trackBg: "var(--control-background)",
    itemColor: "var(--muted)",
    itemHoverColor: "var(--text)",
    itemHoverBg: "var(--list-hover)",
    itemActiveBg: "color-mix(in srgb, var(--accent) 20%, var(--surface))",
    itemSelectedBg: "color-mix(in srgb, var(--accent) 12%, var(--surface))",
    itemSelectedColor: "var(--accent)"
  }
};

// src/components/ui/AdminAntProvider.tsx
import { jsx, jsxs } from "react/jsx-runtime";
var plPL = plPLModule.default ?? plPLModule;
function AdminAntProvider({ children }) {
  const [config, setConfig] = useState({
    // CSS variables cannot be parsed by Ant's palette generator. Apply semantic
    // colors after deriving the palette so SSR follows the theme before effects run.
    algorithm: (seed) => ({
      ...theme.defaultAlgorithm(seed),
      colorPrimary: "var(--accent)",
      colorPrimaryHover: "var(--accent)",
      colorPrimaryActive: "var(--accent)",
      colorPrimaryBg: "color-mix(in srgb, var(--accent) 12%, var(--surface))",
      colorPrimaryBorder: "var(--accent)",
      colorLink: "var(--accent)",
      colorLinkHover: "var(--accent)",
      colorLinkActive: "var(--accent)",
      ...Object.fromEntries(["Info", "Success", "Warning", "Error"].flatMap((name) => {
        const color = `var(--${name === "Error" ? "danger" : name.toLowerCase()})`;
        return [
          [`color${name}`, color],
          [`color${name}Text`, color],
          [`color${name}Bg`, `color-mix(in srgb, ${color} 12%, var(--surface))`],
          [`color${name}Border`, `color-mix(in srgb, ${color} 40%, var(--surface))`]
        ];
      }))
    }),
    token: {
      ...adminLayoutTokens,
      colorPrimary: "var(--accent)",
      colorLink: "var(--accent)",
      colorBgContainer: "var(--surface)",
      colorBgElevated: "var(--surface)",
      colorText: "var(--text)",
      colorTextHeading: "var(--text)",
      colorTextSecondary: "var(--muted)",
      colorTextTertiary: "var(--muted)",
      colorTextQuaternary: "var(--muted)",
      colorTextDescription: "var(--muted)",
      colorFill: "color-mix(in srgb, var(--text) 16%, var(--surface))",
      colorFillSecondary: "color-mix(in srgb, var(--text) 10%, var(--surface))",
      colorFillTertiary: "color-mix(in srgb, var(--text) 6%, var(--surface))",
      colorFillContent: "color-mix(in srgb, var(--text) 6%, var(--surface))",
      colorFillContentHover: "color-mix(in srgb, var(--text) 16%, var(--surface))",
      colorTextPlaceholder: "var(--muted)",
      colorTextDisabled: "var(--muted)",
      colorBorder: "var(--border)",
      colorBorderSecondary: "var(--border)",
      colorBgContainerDisabled: "var(--surface)"
    }
  });
  useEffect(() => {
    const sync = () => {
      const style = getComputedStyle(document.body);
      const value = (name) => style.getPropertyValue(name).trim();
      setConfig({
        algorithm: document.documentElement.dataset.theme === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          ...adminLayoutTokens,
          colorPrimary: value("--accent"),
          colorLink: value("--accent"),
          colorBgContainer: value("--surface"),
          colorBgElevated: value("--surface"),
          colorText: value("--text"),
          colorTextHeading: value("--text"),
          colorTextSecondary: "var(--muted)",
          colorTextTertiary: "var(--muted)",
          colorTextQuaternary: "var(--muted)",
          colorTextDescription: "var(--muted)",
          colorTextPlaceholder: value("--muted"),
          colorTextDisabled: "color-mix(in srgb, var(--muted) 70%, var(--surface))",
          colorBorder: value("--border"),
          colorBorderSecondary: value("--border"),
          colorBgContainerDisabled: value("--surface")
        }
      });
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  const tokens = useMemo(() => theme.getDesignToken(config), [config]);
  const sharedTheme = useMemo(() => ({
    ...config,
    components: { ...config.components, ...adminComponents }
  }), [config]);
  return /* @__PURE__ */ jsxs(ConfigProvider, { locale: plPL, componentSize: "middle", theme: sharedTheme, children: [
    /* @__PURE__ */ jsx("style", { dangerouslySetInnerHTML: { __html: `.admin-panel {
        --admin-ant-font-size: ${tokens.fontSize}px;
        --admin-ant-font-size-small: ${tokens.fontSize - 2}px;
        --admin-ant-line-height: ${tokens.lineHeight};
      }` } }),
    children
  ] });
}

// src/components/allegro/DirectoryTable.tsx
import { useLayoutEffect, useRef, useState as useState2 } from "react";
import { Table, Typography } from "antd";

// src/lib/auth.ts
import { createClient } from "@supabase/supabase-js";

// src/lib/loading.ts
async function withLoading(operation) {
  window.dispatchEvent(new Event("sellio:loading-start"));
  try {
    return await operation();
  } finally {
    window.dispatchEvent(new Event("sellio:loading-end"));
  }
}

// src/lib/auth.ts
var supabaseUrl = (import.meta.env.PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
var supabaseKey = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
var storageKey = "sellio-auth-session";
var client;
var refreshing;
var choosingOrganization;
function chooseOrganization(ids2) {
  return choosingOrganization ??= new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "integration-picker";
    const title = document.createElement("h2");
    title.id = "organization-picker-title";
    title.textContent = "Wybierz aktywn\u0105 firm\u0119";
    dialog.setAttribute("aria-labelledby", title.id);
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Firma");
    for (const id of ids2) select.add(new Option(id, id));
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.textContent = "Wybierz firm\u0119";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Anuluj";
    const finish = (id) => {
      if (id) sessionStorage.setItem("sellnexo-active-organization", id);
      dialog.close();
      dialog.remove();
      choosingOrganization = void 0;
      resolve(id);
    };
    confirm.onclick = () => finish(select.value);
    cancel.onclick = () => finish(null);
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish(null);
    };
    dialog.append(title, select, confirm, cancel);
    document.body.append(dialog);
    dialog.showModal();
    select.focus();
  });
}
function isDemo() {
  return typeof window !== "undefined" && /^\/demo(?:\/|$)/.test(window.location.pathname);
}
function isLocalPreview() {
  return isDemo() || import.meta.env.DEV && import.meta.env.PUBLIC_LOCAL_PREVIEW !== "false" && typeof window !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
}
function authClient() {
  if (isLocalPreview()) throw new Error("Logowanie jest wy\u0142\u0105czone w lokalnym podgl\u0105dzie.");
  if (client) return client;
  if (!supabaseUrl || !supabaseKey) throw new Error("Brakuje konfiguracji Supabase.");
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (saved?.access_token && saved?.refresh_token && !saved.expires_at) {
      saved.expires_at = 1;
      localStorage.setItem(storageKey, JSON.stringify(saved));
    }
  } catch {
    localStorage.removeItem(storageKey);
  }
  client = createClient(supabaseUrl, supabaseKey, {
    auth: { storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  return client;
}
async function accessToken() {
  const { data, error } = await authClient().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Sesja zosta\u0142a zako\u0144czona. Zaloguj si\u0119 ponownie.");
  return data.session.access_token;
}
async function renewedToken(rejectedToken) {
  const current = await accessToken();
  if (current !== rejectedToken) return current;
  if (!refreshing) {
    refreshing = (async () => {
      const { data, error } = await authClient().auth.refreshSession();
      if (error) throw error;
      if (!data.session) throw new Error("Sesja zosta\u0142a zako\u0144czona. Zaloguj si\u0119 ponownie.");
      return data.session.access_token;
    })().finally(() => {
      refreshing = void 0;
    });
  }
  return refreshing;
}
async function authenticatedFetch(url, init = {}) {
  if (init.method && !["GET", "HEAD"].includes(init.method.toUpperCase()) && !url.includes("/activity")) {
    window.dispatchEvent(new Event("catalog:invalidate"));
  }
  return withLoading(async () => {
    if (isLocalPreview()) return (await Promise.resolve().then(() => (init_local_preview(), local_preview_exports))).previewRequest(url, init);
    const target = new URL(url, location.origin);
    if (["https://allsellio.netlify.app", "https://sellnexo.pl"].includes(target.origin) && /^\/(?:v1|api)\//.test(target.pathname)) {
      url = `${location.origin}${target.pathname}${target.search}`;
    }
    const commandId = crypto.randomUUID();
    const send = (token2) => {
      const headers = new Headers(init.headers);
      if (init.method && !["GET", "HEAD"].includes(init.method.toUpperCase()) && !headers.has("Idempotency-Key")) headers.set("Idempotency-Key", commandId);
      headers.set("Authorization", `Bearer ${token2}`);
      const organization = sessionStorage.getItem("sellnexo-active-organization");
      if (organization) headers.set("X-Organization-Id", organization);
      return fetch(url, { ...init, headers });
    };
    const token = await accessToken();
    const response = await send(token);
    if (response.status === 409 || response.status === 403) {
      const data = await response.clone().json().catch(() => null);
      if (["organization_required", "organization_access_denied"].includes(data?.code) && Array.isArray(data.organizations) && data.organizations.length && data.organizations.every((id) => typeof id === "string")) {
        sessionStorage.removeItem("sellnexo-active-organization");
        if (await chooseOrganization(data.organizations)) return send(token);
      }
    }
    if (response.status !== 401) return response;
    return send(await renewedToken(token));
  }).finally(() => {
    if (init.method && !["GET", "HEAD"].includes(init.method.toUpperCase()) && !url.includes("/activity")) {
      window.dispatchEvent(new Event("catalog:invalidate"));
    }
  });
}

// src/components/allegro/DirectoryTable.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function DirectoryTable({
  columns,
  minWidth,
  ...props
}) {
  const container = useRef(null);
  const [compact, setCompact] = useState2(false);
  useLayoutEffect(() => {
    const element = container.current;
    setCompact(element.clientWidth < minWidth);
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < minWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [minWidth]);
  const [first, ...others] = columns;
  return /* @__PURE__ */ jsx2("div", { ref: container, className: "min-w-0 wrap-anywhere", children: /* @__PURE__ */ jsx2(
    Table,
    {
      ...props,
      className: "[&_.ant-table-thead_th]:text-[length:var(--list-font)]!",
      tableLayout: "fixed",
      size: compact ? "small" : props.size,
      columns: compact ? [
        {
          title: first.title,
          sorter: first.sorter,
          render: (_, row) => /* @__PURE__ */ jsxs2("div", { className: "grid min-w-0 grid-cols-1 gap-3 py-2", children: [
            first.render(void 0, row),
            others.map((column) => {
              const value = column.render(void 0, row);
              if (value === "\u2014") return null;
              return /* @__PURE__ */ jsxs2(
                "div",
                {
                  className: "flex flex-wrap items-start justify-between gap-x-4 gap-y-1",
                  children: [
                    !column.actions && /* @__PURE__ */ jsx2(Typography.Text, { type: "secondary", children: column.title }),
                    value
                  ]
                },
                column.title
              );
            })
          ] })
        }
      ] : columns
    }
  ) });
}
function TableLoading() {
  return /* @__PURE__ */ jsx2("div", { role: "status", "aria-busy": "true", "aria-label": "Wczytywanie danych Allegro", children: /* @__PURE__ */ jsxs2("div", { "aria-hidden": "true", className: "divide-y divide-border", children: [
    /* @__PURE__ */ jsx2("div", { className: "h-11 rounded-t-lg bg-border" }),
    [0, 1, 2].map((row) => /* @__PURE__ */ jsxs2(
      "div",
      {
        className: "flex items-center justify-between gap-6 px-4 py-5",
        children: [
          /* @__PURE__ */ jsx2("div", { className: "h-4 w-1/3 rounded bg-border" }),
          /* @__PURE__ */ jsx2("div", { className: "h-4 w-1/4 rounded bg-border" }),
          /* @__PURE__ */ jsx2("div", { className: "h-8 w-1/5 rounded-lg bg-border" })
        ]
      },
      row
    ))
  ] }) });
}
async function api(path, init) {
  const response = await authenticatedFetch("/v1/admin/" + path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw new Error(
      data?.error || "Nie uda\u0142o si\u0119 pobra\u0107 danych. Spr\xF3buj ponownie."
    );
  return data;
}

// src/components/allegro/AllegroCategories.tsx
import { useEffect as useEffect2, useState as useState3 } from "react";
import {
  Alert,
  Button,
  Card,
  Drawer,
  Empty,
  Input,
  Select,
  Tag,
  Typography as Typography2
} from "antd";
import {
  RightOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined
} from "@ant-design/icons";

// src/lib/allegro-favorites.ts
var key2 = () => "sellnexo.allegro.favorite-categories." + (isLocalPreview() ? "demo" : "admin");
function readFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem(key2()) || "[]");
    return Array.isArray(saved) ? saved.filter(
      (c) => /^\d{1,30}$/.test(c?.id) && typeof c.name === "string" && typeof c.path === "string"
    ) : [];
  } catch {
    return [];
  }
}
function saveFavorites(categories) {
  localStorage.setItem(key2(), JSON.stringify(categories));
}

// src/components/allegro/AllegroCategories.tsx
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
var types2 = {
  dictionary: "Lista warto\u015Bci",
  string: "Tekst",
  float: "Liczba dziesi\u0119tna",
  integer: "Liczba ca\u0142kowita",
  boolean: "Tak / nie"
};
var match = (value, term) => value.toLocaleLowerCase("pl").includes(term.trim().toLocaleLowerCase("pl"));
function constraints(p) {
  const limits = p.restrictions;
  return [
    types2[p.type] || p.type,
    p.unit,
    limits?.multipleChoices && "Wielokrotny wyb\xF3r",
    limits?.range && "Zakres",
    limits?.min != null && "Min. " + limits.min,
    limits?.max != null && "Maks. " + limits.max,
    limits?.minLength != null && "Min. znak\xF3w: " + limits.minLength,
    limits?.maxLength != null && "Maks. znak\xF3w: " + limits.maxLength,
    limits?.precision != null && "Miejsca dziesi\u0119tne: " + limits.precision,
    limits?.allowedNumberOfValues != null && "Liczba warto\u015Bci: " + limits.allowedNumberOfValues
  ].filter(Boolean).join(" \xB7 ");
}
function Parameters({
  category,
  close: close2,
  demo
}) {
  const [params, setParams] = useState3();
  const [search, setSearch] = useState3("");
  const [filter, setFilter] = useState3("all");
  const [error, setError] = useState3("");
  const [retry, setRetry] = useState3(0);
  useEffect2(() => {
    let active = true;
    setError("");
    api("allegro/categories/" + category.id + "/parameters").then((data) => {
      if (!Array.isArray(data.parameters))
        throw Error("Nie uda\u0142o si\u0119 odczyta\u0107 parametr\xF3w.");
      if (active) setParams(data.parameters);
    }).catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [category.id, retry]);
  const filtered = params?.filter(
    (p) => match(p.name + " " + p.id, search) && (filter === "all" || (filter === "required" ? p.required || p.requiredForProduct : !p.required && !p.requiredForProduct))
  );
  return /* @__PURE__ */ jsx3(
    Drawer,
    {
      open: true,
      width: 850,
      title: "Parametry \xB7 " + category.name,
      onClose: close2,
      children: /* @__PURE__ */ jsxs3("div", { className: "grid grid-cols-1 gap-5", children: [
        /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [
          /* @__PURE__ */ jsxs3(Typography2.Text, { type: "secondary", children: [
            [category.path, category.name].filter(Boolean).join(" \u203A "),
            " \xB7 #",
            category.id
          ] }),
          /* @__PURE__ */ jsx3(
            Button,
            {
              type: "primary",
              href: (demo ? "/demo" : "/admin") + "/allegro/powiazania?categoryId=" + category.id,
              children: "Przypisz kategori\u0119"
            }
          )
        ] }),
        /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap gap-3", children: [
          /* @__PURE__ */ jsx3(
            Input,
            {
              "aria-label": "Szukaj parametru",
              className: "min-w-0 flex-1 basis-52",
              prefix: /* @__PURE__ */ jsx3(SearchOutlined, {}),
              allowClear: true,
              placeholder: "Nazwa lub ID parametru",
              value: search,
              onChange: (e) => setSearch(e.target.value)
            }
          ),
          /* @__PURE__ */ jsx3(
            Select,
            {
              className: "min-w-44",
              "aria-label": "Wymagalno\u015B\u0107",
              value: filter,
              onChange: setFilter,
              options: [
                { value: "all", label: "Wszystkie parametry" },
                { value: "required", label: "Wymagane" },
                { value: "optional", label: "Opcjonalne" }
              ]
            }
          )
        ] }),
        error ? /* @__PURE__ */ jsx3(
          Alert,
          {
            type: "error",
            message: error,
            action: /* @__PURE__ */ jsx3(Button, { onClick: () => setRetry((x) => x + 1), children: "Pon\xF3w" })
          }
        ) : !filtered ? /* @__PURE__ */ jsx3(TableLoading, {}) : /* @__PURE__ */ jsx3(
          DirectoryTable,
          {
            minWidth: 610,
            rowKey: "id",
            dataSource: filtered,
            pagination: {
              pageSize: 10,
              hideOnSinglePage: true,
              showSizeChanger: false
            },
            locale: {
              emptyText: search || filter !== "all" ? "Brak pasuj\u0105cych parametr\xF3w" : "Brak parametr\xF3w w tej kategorii"
            },
            columns: [
              {
                title: "Parametr",
                width: 180,
                render: (_, p) => /* @__PURE__ */ jsxs3("div", { className: "grid gap-1", children: [
                  /* @__PURE__ */ jsx3(Typography2.Text, { strong: true, children: p.name }),
                  /* @__PURE__ */ jsx3(Typography2.Text, { type: "secondary", copyable: true, children: p.id })
                ] })
              },
              {
                title: "Wymagania",
                width: 182,
                render: (_, p) => /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap gap-1", children: [
                  p.required && /* @__PURE__ */ jsx3(Tag, { color: "orange", children: "Oferta" }),
                  p.requiredForProduct && /* @__PURE__ */ jsx3(Tag, { color: "blue", children: "Produkt" }),
                  !p.required && !p.requiredForProduct && /* @__PURE__ */ jsx3(Tag, { children: "Opcjonalny" })
                ] })
              },
              {
                title: "Format i warto\u015Bci",
                render: (_, p) => /* @__PURE__ */ jsxs3("div", { className: "grid min-w-0 gap-2", children: [
                  /* @__PURE__ */ jsx3("span", { children: constraints(p) }),
                  !!p.dictionary?.length && /* @__PURE__ */ jsx3(
                    Select,
                    {
                      showSearch: true,
                      optionFilterProp: "label",
                      "aria-label": "Warto\u015Bci: " + p.name,
                      className: "w-full",
                      placeholder: "Poka\u017C warto\u015Bci (" + p.dictionary.length + ")",
                      allowClear: true,
                      options: p.dictionary.map((v) => ({
                        label: v.value + " \xB7 " + v.id,
                        value: v.id
                      }))
                    }
                  )
                ] })
              }
            ]
          }
        )
      ] })
    }
  );
}
function Categories({ demo }) {
  const [path, setPath] = useState3([]);
  const [query, setQuery] = useState3("");
  const [onlySaved, setOnlySaved] = useState3(false);
  const [favorites, setFavorites] = useState3([]);
  const [rows, setRows] = useState3();
  const [selected, setSelected] = useState3();
  const [error, setError] = useState3("");
  const [refresh, setRefresh] = useState3(0);
  const [storageError, setStorageError] = useState3(false);
  const search = query.trim();
  useEffect2(() => setFavorites(readFavorites()), []);
  useEffect2(() => {
    let active = true;
    setError("");
    if (onlySaved) return;
    setRows(void 0);
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams(
            search ? { phrase: search } : { parent: path.at(-1)?.id || "" }
          );
          const data = await api("allegro/categories?" + params);
          if (!Array.isArray(data.categories))
            throw Error("Nie uda\u0142o si\u0119 odczyta\u0107 kategorii.");
          if (active)
            setRows(
              data.categories.map((row) => ({
                ...row,
                path: row.path || (search ? "" : path.map((c) => c.name).join(" \u203A "))
              }))
            );
        } catch (e) {
          if (active) setError(e.message);
        }
      },
      search ? 300 : 0
    );
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [search, path, refresh, onlySaved]);
  function navigate(next) {
    setQuery("");
    setOnlySaved(false);
    setPath(next);
  }
  function toggle(row, saved) {
    const next = saved ? favorites.filter((c) => c.id !== row.id) : [...favorites, row];
    try {
      saveFavorites(next);
      setFavorites(next);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  const visible = onlySaved ? favorites.filter((c) => match([c.path, c.name, c.id].join(" "), search)) : rows;
  return /* @__PURE__ */ jsxs3(
    Card,
    {
      className: "w-full min-w-0",
      classNames: { body: "min-w-0 max-sm:p-4!" },
      children: [
        /* @__PURE__ */ jsxs3("div", { className: "grid grid-cols-1 gap-4 sm:gap-6", children: [
          /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [
            /* @__PURE__ */ jsx3("span", { className: "text-base font-semibold", children: "Kategorie i parametry" }),
            /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap gap-2", children: [
              /* @__PURE__ */ jsx3(
                Button,
                {
                  icon: /* @__PURE__ */ jsx3(ReloadOutlined, {}),
                  onClick: () => {
                    setFavorites(readFavorites());
                    setRefresh((n) => n + 1);
                  },
                  children: "Od\u015Bwie\u017C"
                }
              ),
              /* @__PURE__ */ jsxs3(
                Button,
                {
                  type: onlySaved ? "primary" : "default",
                  "aria-pressed": onlySaved,
                  icon: /* @__PURE__ */ jsx3(StarOutlined, {}),
                  onClick: () => {
                    setOnlySaved(!onlySaved);
                    setQuery("");
                  },
                  children: [
                    "Ulubione (",
                    favorites.length,
                    ")"
                  ]
                }
              )
            ] })
          ] }),
          demo && /* @__PURE__ */ jsx3(
            Alert,
            {
              type: "info",
              showIcon: true,
              message: "Tryb demonstracyjny. Kategorie i parametry s\u0105 przyk\u0142adowe."
            }
          ),
          /* @__PURE__ */ jsx3(Typography2.Text, { type: "secondary", children: "Wybierz kategori\u0119, \u017Ceby sprawdzi\u0107 wymagane parametry i przypisa\u0107 j\u0105 do produkt\xF3w. Ulubione s\u0105 dost\u0119pne w tej przegl\u0105darce przy wystawianiu ofert." }),
          /* @__PURE__ */ jsx3(
            Input,
            {
              "aria-label": "Szukaj kategorii",
              className: "max-w-md",
              prefix: /* @__PURE__ */ jsx3(SearchOutlined, { className: "text-muted" }),
              placeholder: "Szukaj po nazwie lub ID kategorii",
              allowClear: true,
              value: query,
              onChange: (e) => setQuery(e.target.value)
            }
          ),
          /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap items-center gap-2", children: [
            /* @__PURE__ */ jsx3(Button, { type: "link", className: "px-0!", onClick: () => navigate([]), children: "Kategorie Allegro" }),
            onlySaved || search ? /* @__PURE__ */ jsxs3("span", { children: [
              "\u203A ",
              onlySaved ? "Ulubione" : "Wyniki wyszukiwania"
            ] }) : path.map((c, i) => /* @__PURE__ */ jsxs3("span", { children: [
              "\u203A",
              " ",
              /* @__PURE__ */ jsx3(
                Button,
                {
                  type: "link",
                  className: "px-0!",
                  onClick: () => navigate(path.slice(0, i + 1)),
                  children: c.name
                }
              )
            ] }, c.id))
          ] }),
          storageError && /* @__PURE__ */ jsx3(
            Alert,
            {
              type: "warning",
              message: "Przegl\u0105darka nie pozwala zapisa\u0107 ulubionych."
            }
          ),
          error ? /* @__PURE__ */ jsx3(
            Alert,
            {
              showIcon: true,
              type: "error",
              message: error,
              action: /* @__PURE__ */ jsx3(Button, { onClick: () => setRefresh((n) => n + 1), children: "Pon\xF3w" })
            }
          ) : !visible ? /* @__PURE__ */ jsx3(TableLoading, {}) : /* @__PURE__ */ jsx3(
            DirectoryTable,
            {
              minWidth: 580,
              rowKey: "id",
              dataSource: visible,
              pagination: { defaultPageSize: 15, hideOnSinglePage: true },
              locale: {
                emptyText: /* @__PURE__ */ jsx3(
                  Empty,
                  {
                    image: Empty.PRESENTED_IMAGE_SIMPLE,
                    description: onlySaved && !search ? "Oznacz kategori\u0119 gwiazdk\u0105, aby doda\u0107 j\u0105 do ulubionych." : "Nie znaleziono kategorii."
                  }
                )
              },
              columns: [
                {
                  title: "Kategoria",
                  sorter: (a, b) => a.name.localeCompare(b.name, "pl"),
                  render: (_, c) => /* @__PURE__ */ jsxs3("div", { className: "grid gap-1", children: [
                    /* @__PURE__ */ jsx3(Typography2.Text, { strong: true, children: c.name }),
                    c.path && /* @__PURE__ */ jsx3(Typography2.Text, { type: "secondary", children: c.path })
                  ] })
                },
                {
                  title: "ID kategorii",
                  width: 130,
                  render: (_, c) => /* @__PURE__ */ jsx3(Typography2.Text, { copyable: true, children: c.id })
                },
                {
                  title: "Akcje",
                  actions: true,
                  width: 240,
                  render: (_, c) => {
                    const saved = favorites.some((f) => f.id === c.id);
                    return c.leaf === false ? /* @__PURE__ */ jsx3(
                      Button,
                      {
                        icon: /* @__PURE__ */ jsx3(RightOutlined, {}),
                        onClick: () => navigate([...path, c]),
                        children: "Podkategorie"
                      }
                    ) : /* @__PURE__ */ jsxs3("div", { className: "flex flex-wrap gap-2", children: [
                      /* @__PURE__ */ jsx3(Button, { onClick: () => setSelected(c), children: "Parametry" }),
                      /* @__PURE__ */ jsx3(
                        Button,
                        {
                          "aria-label": saved ? "Usu\u0144 z ulubionych" : "Dodaj do ulubionych",
                          "aria-pressed": saved,
                          icon: saved ? /* @__PURE__ */ jsx3(StarFilled, { className: "text-warning" }) : /* @__PURE__ */ jsx3(StarOutlined, {}),
                          onClick: () => toggle(c, saved)
                        }
                      )
                    ] });
                  }
                }
              ]
            }
          )
        ] }),
        selected && /* @__PURE__ */ jsx3(
          Parameters,
          {
            demo,
            category: selected,
            close: () => setSelected(void 0)
          }
        )
      ]
    }
  );
}

// src/components/allegro/AllegroDirectories.tsx
init_allegro_bindings();
import { Fragment, jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
var labels = {
  category: "Kategoria Allegro",
  shipping: "Cennik wysy\u0142ki",
  person: "Osoba odpowiedzialna",
  producer: "Producent odpowiedzialny",
  template: "Szablon oferty"
};
var scopes = {
  account: "Ca\u0142e konto",
  category: "Kategoria",
  product: "Produkt"
};
var account = {
  scope: "account",
  source: { id: "*", name: "Ca\u0142e konto" },
  store: ""
};
var option = (item) => ({ value: item.id, label: item.name });
function matches2(row, term) {
  const query = term.trim().toLocaleLowerCase("pl");
  if (!query) return true;
  const values = "scope" in row ? [
    scopes[row.scope],
    row.store,
    row.source.name,
    row.source.id,
    ...fields2.flatMap((field2) => [row[field2]?.name, row[field2]?.id])
  ] : [
    row.name,
    row.id,
    row.personalData?.name,
    ...Object.values(row.personalData?.address ?? {}),
    ...Object.values(row.personalData?.contact ?? {})
  ];
  return values.some((value) => value?.toLocaleLowerCase("pl").includes(query));
}
function RuleEditor({
  lists,
  existing,
  initialCategory,
  rules,
  save: save2,
  close: onClosed,
  busy,
  error
}) {
  const [open, setOpen] = useState4(false);
  useEffect3(() => {
    let next = 0;
    const frame = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => setOpen(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(next);
    };
  }, []);
  const close2 = () => {
    if (!busy) setOpen(false);
  };
  const [rule, setRule] = useState4(
    existing || {
      ...account,
      category: initialCategory,
      scope: rules.some((r) => r.scope === "account") ? "product" : "account",
      store: lists.stores[0]?.external_id || ""
    }
  );
  const [sources, setSources] = useState4([]);
  const [query, setQuery] = useState4("");
  const [phrase, setPhrase] = useState4("");
  const [products, setProducts] = useState4([]);
  const [categories, setCategories] = useState4([]);
  const [problem, setProblem] = useState4("");
  const [searching, setSearching] = useState4(false);
  const store = lists.stores.find((s) => s.external_id === rule.store);
  const targets2 = existing ? [existing.source] : rule.scope === "account" ? [account.source] : sources;
  const rows = targets2.map((source) => ({
    ...rule,
    source,
    store: rule.scope === "account" ? "" : rule.store
  }));
  const duplicate = !existing && rows.some(
    (row) => rules.some((current) => bindingKey(row) === bindingKey(current))
  );
  const available = rule.scope === "category" ? lists.categories.filter((c) => c.storeId === store?.id || c.storeId === rule.store).map((c) => ({
    id: c.categoryId,
    name: c.categoryName === c.categoryId ? c.categoryName : `${c.categoryName} \xB7 ${c.categoryId}`
  })) : products;
  useEffect3(() => {
    if (existing || rule.scope !== "product" || !rule.store) return;
    let active = true;
    setProducts([]);
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          stores: JSON.stringify([rule.store]),
          search: query,
          limit: "50"
        });
        const data = await api("catalog/products?" + params);
        if (active) {
          setProducts(
            data.products.map((p) => ({
              id: String(p.id),
              name: [p.name, p.sku || p.id].join(" \xB7 ")
            }))
          );
          setProblem("");
        }
      } catch (e) {
        if (active) setProblem(e.message);
      } finally {
        if (active) setSearching(false);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [rule.store, rule.scope, query, existing]);
  useEffect3(() => {
    setCategories(
      phrase.trim() ? [] : readFavorites().map((c) => ({
        id: c.id,
        name: [c.path, c.name].filter(Boolean).join(" \u203A ")
      }))
    );
    if (phrase.trim().length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const data = await api(
          "allegro/categories?phrase=" + encodeURIComponent(phrase.trim())
        );
        if (active) {
          setCategories(
            data.categories.map((c) => ({
              id: c.id,
              name: [c.path, c.name].filter(Boolean).join(" \u203A ")
            }))
          );
          setProblem("");
        }
      } catch (e) {
        if (active) setProblem(e.message);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phrase]);
  return /* @__PURE__ */ jsx4(
    Drawer2,
    {
      open,
      forceRender: true,
      rootClassName: "am-conversations-overlay",
      motion: { motionName: "am-drawer-slide", motionAppear: true, motionEnter: true, motionLeave: true, motionDeadline: 450 },
      afterOpenChange: (visible) => {
        if (!visible) onClosed();
      },
      title: existing ? "Edytuj powi\u0105zanie" : "Dodaj powi\u0105zanie",
      onClose: close2,
      maskClosable: false,
      width: "min(650px, 100vw)",
      footer: /* @__PURE__ */ jsxs4("div", { className: "flex justify-end gap-2", children: [
        /* @__PURE__ */ jsx4(Button2, { disabled: busy, onClick: close2, children: "Anuluj" }),
        /* @__PURE__ */ jsx4(
          Button2,
          {
            type: "primary",
            loading: busy,
            disabled: duplicate || !rows.length || !fields2.some((f) => rule[f]),
            onClick: () => save2([...rules.filter((r) => !existing || bindingKey(r) !== bindingKey(existing)), ...rows]),
            children: "Zapisz powi\u0105zania"
          }
        )
      ] }),
      children: /* @__PURE__ */ jsxs4("div", { className: "grid grid-cols-1 gap-4 py-4", children: [
        existing ? /* @__PURE__ */ jsx4(Typography3.Text, { strong: true, children: existing.source.name }) : /* @__PURE__ */ jsxs4(Fragment, { children: [
          /* @__PURE__ */ jsxs4("label", { className: "grid gap-1", children: [
            "Przypisz do",
            /* @__PURE__ */ jsx4(
              Select2,
              {
                "aria-label": "Przypisz do",
                value: rule.scope,
                options: Object.entries(scopes).map(([value, label2]) => ({
                  value,
                  label: label2
                })),
                onChange: (scope) => {
                  setRule({ ...rule, scope });
                  setSources([]);
                  setQuery("");
                }
              }
            )
          ] }),
          rule.scope !== "account" && /* @__PURE__ */ jsxs4(Fragment, { children: [
            /* @__PURE__ */ jsxs4("label", { className: "grid gap-1", children: [
              "Magazyn",
              /* @__PURE__ */ jsx4(
                Select2,
                {
                  "aria-label": "Magazyn",
                  placeholder: "Wybierz magazyn",
                  value: rule.store || void 0,
                  options: lists.stores.map((s) => ({
                    value: s.external_id,
                    label: s.name
                  })),
                  onChange: (store2) => {
                    setRule({ ...rule, store: store2 });
                    setSources([]);
                    setQuery("");
                  }
                }
              )
            ] }),
            /* @__PURE__ */ jsxs4("label", { className: "grid gap-1", children: [
              rule.scope === "category" ? "Kategorie w magazynie" : "Produkty",
              /* @__PURE__ */ jsx4(
                Select2,
                {
                  "aria-label": "Pozycje w magazynie",
                  mode: "multiple",
                  showSearch: true,
                  optionFilterProp: "label",
                  disabled: !store,
                  loading: searching && rule.scope === "product",
                  filterOption: rule.scope === "category",
                  onSearch: setQuery,
                  placeholder: rule.scope === "category" ? "Wybierz kategorie" : "Szukaj po nazwie, SKU lub ID",
                  options: available.map(option),
                  labelInValue: true,
                  value: sources.map(option),
                  onChange: (values) => setSources(
                    values.map((v) => ({ id: v.value, name: v.label }))
                  )
                }
              )
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsx4(Typography3.Text, { type: "secondary", children: "Puste pola dziedzicz\u0105 ustawienia z kategorii lub konta." }),
        fields2.map((field2) => {
          const current = rule[field2];
          const choices2 = field2 === "category" ? categories : lists[field2];
          return /* @__PURE__ */ jsxs4("label", { className: "grid gap-1", children: [
            labels[field2],
            /* @__PURE__ */ jsx4(
              Select2,
              {
                "aria-label": labels[field2],
                allowClear: true,
                showSearch: true,
                optionFilterProp: "label",
                filterOption: field2 !== "category",
                onSearch: field2 === "category" ? setPhrase : void 0,
                value: current?.id,
                placeholder: field2 === "category" ? "Wpisz nazw\u0119 lub ID kategorii" : "Bez przypisania",
                options: (current && !choices2.some((item) => item.id === current.id) ? [current, ...choices2] : choices2).map(option),
                onChange: (id) => {
                  const item = choices2.find((c) => c.id === id);
                  setRule({
                    ...rule,
                    [field2]: item && { id: item.id, name: item.name }
                  });
                }
              }
            )
          ] }, field2);
        }),
        (duplicate || problem || error) && /* @__PURE__ */ jsx4(
          Alert2,
          {
            type: "warning",
            showIcon: true,
            message: duplicate ? "Dla tej pozycji istnieje ju\u017C powi\u0105zanie. Edytuj je na li\u015Bcie." : problem || error
          }
        )
      ] })
    }
  );
}
function Details({
  item,
  close: onClosed,
  seller
}) {
  const [rates, setRates] = useState4();
  const [error, setError] = useState4("");
  const person = item.personalData;
  useEffect3(() => {
    if (person) return;
    let active = true;
    api("allegro/shipping-rates?id=" + encodeURIComponent(item.id)).then((data) => {
      if (seller !== data.seller.id)
        throw new Error("Zmieniono konto. Od\u015Bwie\u017C list\u0119.");
      if (active) setRates(data.rates);
    }).catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [item.id, seller, person]);
  return /* @__PURE__ */ jsx4(Drawer2, { open: true, title: item.name, width: 580, onClose: close, children: /* @__PURE__ */ jsxs4("div", { className: "grid grid-cols-1 gap-4 wrap-anywhere", children: [
    /* @__PURE__ */ jsx4(Typography3.Text, { type: "secondary", copyable: true, children: item.id }),
    person ? /* @__PURE__ */ jsxs4(Fragment, { children: [
      /* @__PURE__ */ jsx4(Typography3.Text, { strong: true, children: person.name }),
      /* @__PURE__ */ jsxs4("div", { children: [
        person.address.street,
        /* @__PURE__ */ jsx4("br", {}),
        person.address.postalCode,
        " ",
        person.address.city,
        ",",
        " ",
        person.address.countryCode
      ] }),
      Object.values(person.contact || {}).map(
        (value) => value && /* @__PURE__ */ jsx4(Typography3.Text, { copyable: true, children: value }, value)
      )
    ] }) : error ? /* @__PURE__ */ jsx4(Alert2, { type: "error", message: error }) : /* @__PURE__ */ jsx4(
      DirectoryTable,
      {
        rowKey: "name",
        loading: !rates,
        size: "small",
        pagination: false,
        dataSource: rates,
        minWidth: 440,
        columns: [
          {
            title: "Metoda dostawy",
            render: (_, rate) => /* @__PURE__ */ jsx4(Typography3.Text, { strong: true, children: rate.name })
          },
          {
            title: "Koszt",
            render: (_, r) => r.cost ? r.cost.amount + " " + r.cost.currency : "\u2014"
          },
          { title: "Szt. w paczce", render: (_, r) => r.quantity ?? "\u2014" },
          {
            title: "Limit wagi",
            render: (_, r) => r.weight ? r.weight.value + " " + r.weight.unit : "\u2014"
          }
        ]
      }
    )
  ] }) });
}
function Directory({
  view,
  demo
}) {
  const [toast, holder] = message.useMessage();
  const [data, setData] = useState4();
  const [lists, setLists] = useState4({
    shipping: [],
    person: [],
    producer: [],
    template: [],
    categories: [],
    stores: []
  });
  const [loading, setLoading] = useState4(true);
  const [busy, setBusy] = useState4(false);
  const [error, setError] = useState4("");
  const [warning, setWarning] = useState4("");
  const [search, setSearch] = useState4("");
  const [scope, setScope] = useState4("");
  const [detail, setDetail] = useState4();
  const [editor, setEditor] = useState4();
  const [refresh, setRefresh] = useState4(0);
  const bindings = view === "bindings";
  const shipping = view === "shipping";
  const producer = view === "producer";
  const rules = data?.rules || [];
  const readonly = data?.canManage === false;
  const defaults = rules.find((r) => r.scope === "account") || account;
  const title = bindings ? "Powi\u0105zania" : shipping ? "Cenniki wysy\u0142ek" : producer ? "Producenci odpowiedzialni" : "Osoby odpowiedzialne";
  useEffect3(() => {
    let active = true;
    setLoading(true);
    setError("");
    setWarning("");
    async function load() {
      const unavailable = [];
      const optional = async (path, label2) => {
        try {
          return await api(path);
        } catch (e) {
          if (!bindings) throw e;
          unavailable.push(label2);
          return null;
        }
      };
      const [config, rates, people, producers, templates, stores, categories] = await Promise.all([
        api("allegro/bindings"),
        (shipping || bindings) && optional("allegro/shipping-rates", "cenniki"),
        (view === "person" || bindings) && optional("allegro/responsible-persons", "osoby odpowiedzialne"),
        (producer || bindings) && optional(
          "allegro/responsible-producers",
          "producenci odpowiedzialni"
        ),
        bindings && optional("allegro/templates", "szablony"),
        bindings && optional("integrations/stores", "magazyny"),
        bindings && optional("allegro/templates/categories", "kategorie magazynowe")
      ]);
      if (!active) return;
      if ([rates, people, producers].some(
        (d) => d && d.seller.id !== config.seller.id
      ))
        throw new Error("Zmieniono konto. Ponownie pobierz dane.");
      setLists({
        shipping: rates?.items || [],
        person: people?.items || [],
        producer: (producers?.items || []).map(
          ({
            id,
            name,
            producerData
          }) => ({
            id,
            name,
            personalData: {
              name: producerData.tradeName,
              address: producerData.address,
              contact: producerData.contact
            }
          })
        ),
        template: templates?.templates?.filter((t) => t.status === "active") || [],
        stores: (stores || []).filter(
          (s) => ["woocommerce", "prestashop", "csv", "subiekt"].includes(s.provider)
        ),
        categories: categories?.categories || []
      });
      setData(config);
      if (bindings && config.canManage !== false) {
        const url = new URL(location.href);
        const id = url.searchParams.get("categoryId");
        if (id && /^\d{1,30}$/.test(id)) {
          const result = await optional(
            "allegro/categories?phrase=" + id,
            "wybrana kategoria"
          );
          if (!active) return;
          const category = result?.categories.find((c) => c.id === id);
          if (category) {
            setEditor({
              initialCategory: {
                id,
                name: [category.path, category.name].filter(Boolean).join(" \u203A ")
              }
            });
            url.searchParams.delete("categoryId");
            history.replaceState(history.state, "", url);
          } else if (result)
            setWarning("Nie znaleziono wybranej kategorii Allegro.");
        }
      }
      if (unavailable.length)
        setWarning(
          "Nie uda\u0142o si\u0119 pobra\u0107 cz\u0119\u015Bci danych: " + unavailable.join(", ") + "."
        );
    }
    load().catch((e) => {
      if (active) {
        setData(void 0);
        setError(e.message);
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [refresh, view]);
  const locked = loading || busy || readonly;
  async function save2(next) {
    if (!data || locked) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("allegro/bindings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerId: data.seller.id,
          version: data.version,
          rules: next
        })
      });
      setData(result);
      setEditor(void 0);
      toast.success("Zapisano powi\u0105zania.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function toggle(item) {
    if (bindings) return;
    const updated = {
      ...defaults,
      [view]: defaults[view]?.id === item.id ? void 0 : { id: item.id, name: item.name }
    };
    const next = rules.filter((r) => r.scope !== "account");
    if (fields2.some((f) => updated[f])) next.unshift(updated);
    void save2(next);
  }
  const header = /* @__PURE__ */ jsxs4("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [
    /* @__PURE__ */ jsxs4("div", { className: "flex flex-wrap items-center gap-2", children: [
      /* @__PURE__ */ jsx4("span", { className: "text-base font-semibold", children: title }),
      (demo || data) && /* @__PURE__ */ jsx4(Tag2, { className: "max-w-full truncate", children: data?.seller.name ?? "Konto demonstracyjne" })
    ] }),
    /* @__PURE__ */ jsxs4("div", { className: "grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap", children: [
      /* @__PURE__ */ jsx4(
        Button2,
        {
          icon: /* @__PURE__ */ jsx4(ReloadOutlined2, {}),
          onClick: () => setRefresh((x) => x + 1),
          loading: loading && !!data,
          disabled: busy || loading,
          children: bindings ? "Od\u015Bwie\u017C" : shipping ? "Od\u015Bwie\u017C cenniki" : producer ? "Od\u015Bwie\u017C producent\xF3w" : "Od\u015Bwie\u017C osoby"
        }
      ),
      bindings ? /* @__PURE__ */ jsx4(
        Button2,
        {
          type: "primary",
          icon: /* @__PURE__ */ jsx4(PlusOutlined, {}),
          disabled: !data || locked,
          onClick: () => setEditor({}),
          children: "Dodaj powi\u0105zanie"
        }
      ) : /* @__PURE__ */ jsx4(
        Button2,
        {
          type: "primary",
          icon: /* @__PURE__ */ jsx4(ExportOutlined, {}),
          disabled: demo || !data || readonly,
          target: "_blank",
          rel: "noopener noreferrer",
          href: demo || !data || readonly ? void 0 : "https://salescenter.allegro.com/" + (shipping ? "delivery-settings/shipping-rates/new" : producer ? "responsible-producers" : "responsible-persons"),
          children: shipping ? "Nowy cennik w Allegro" : "Zarz\u0105dzaj w Allegro"
        }
      )
    ] })
  ] });
  const empty = /* @__PURE__ */ jsx4(
    Empty2,
    {
      image: Empty2.PRESENTED_IMAGE_SIMPLE,
      description: search || scope ? "Brak pasuj\u0105cych wynik\xF3w" : bindings ? "Dodaj pierwsze powi\u0105zanie, aby uzupe\u0142nia\u0107 nowe szkice." : "Brak danych. Dodaj je w Allegro i od\u015Bwie\u017C list\u0119."
    }
  );
  const pagination = {
    defaultPageSize: 10,
    hideOnSinglePage: true,
    showSizeChanger: true
  };
  return /* @__PURE__ */ jsxs4(
    Card2,
    {
      className: "min-w-0 w-full max-w-full",
      classNames: { body: "min-w-0 max-sm:p-4!" },
      children: [
        holder,
        /* @__PURE__ */ jsxs4("div", { className: "grid min-w-0 grid-cols-1 gap-4 sm:gap-6", children: [
          header,
          demo && /* @__PURE__ */ jsx4(
            Alert2,
            {
              showIcon: true,
              type: "info",
              message: "Tryb demonstracyjny. Zmiany zapisuj\u0105 si\u0119 tylko w tej przegl\u0105darce."
            }
          ),
          readonly && /* @__PURE__ */ jsx4(
            Alert2,
            {
              showIcon: true,
              type: "info",
              message: "Masz dost\u0119p do podgl\u0105du. Powi\u0105zania mo\u017Ce zmienia\u0107 administrator lub w\u0142a\u015Bciciel firmy."
            }
          ),
          data && !bindings && defaults[view] && !lists[view].some((item) => item.id === defaults[view]?.id) && /* @__PURE__ */ jsx4(
            Alert2,
            {
              type: "warning",
              showIcon: true,
              message: "Domy\u015Blna pozycja nie jest ju\u017C dost\u0119pna w Allegro. Wybierz inn\u0105 lub usu\u0144 przypisanie w Powi\u0105zaniach."
            }
          ),
          error && !editor && /* @__PURE__ */ jsx4(
            Alert2,
            {
              showIcon: true,
              type: "error",
              message: error,
              action: !data && /* @__PURE__ */ jsx4(Button2, { href: demo ? "/demo/integracje" : "/admin/integracje", children: "Integracje" })
            }
          ),
          warning && /* @__PURE__ */ jsx4(Alert2, { showIcon: true, type: "warning", message: warning }),
          (data || loading) && /* @__PURE__ */ jsxs4(Fragment, { children: [
            /* @__PURE__ */ jsx4(Typography3.Text, { type: "secondary", children: bindings ? "Nowy szkic najpierw korzysta z ustawie\u0144 produktu, potem z jego pierwszej kategorii i na ko\u0144cu z ustawie\u0144 konta. Zapisane szkice i aktywne oferty pozostaj\u0105 bez zmian." : shipping ? "Wybierz domy\u015Blny cennik dla nowych ofert. Dla kategorii i produkt\xF3w mo\u017Cesz ustawi\u0107 osobne cenniki w Powi\u0105zaniach." : producer ? "Wybierz domy\u015Blnego producenta dla nowych ofert. Dla wybranych produkt\xF3w i kategorii mo\u017Cesz przypisa\u0107 innego producenta w Powi\u0105zaniach." : "Wybierz domy\u015Bln\u0105 osob\u0119 odpowiedzialn\u0105 dla nowych ofert. Mo\u017Cesz j\u0105 zmieni\u0107 w Powi\u0105zaniach lub bezpo\u015Brednio w szkicu." }),
            /* @__PURE__ */ jsxs4("div", { className: "flex flex-wrap items-center gap-3", children: [
              /* @__PURE__ */ jsx4(
                Input2,
                {
                  className: "max-w-md",
                  prefix: /* @__PURE__ */ jsx4(SearchOutlined2, { className: "text-muted" }),
                  allowClear: true,
                  "aria-label": "Szukaj",
                  placeholder: bindings ? "Szukaj produktu, kategorii lub ustawienia" : shipping ? "Szukaj cennika" : "Szukaj po nazwie, adresie lub e-mailu",
                  value: search,
                  onChange: (e) => setSearch(e.target.value)
                }
              ),
              bindings ? /* @__PURE__ */ jsx4(
                Select2,
                {
                  className: "w-full sm:w-48",
                  "aria-label": "Zakres",
                  value: scope,
                  onChange: setScope,
                  options: [
                    { value: "", label: "Wszystkie zakresy" },
                    ...Object.entries(scopes).map(([value, label2]) => ({
                      value,
                      label: label2
                    }))
                  ]
                }
              ) : /* @__PURE__ */ jsx4(
                Button2,
                {
                  type: "link",
                  href: (demo ? "/demo" : "/admin") + "/allegro/powiazania",
                  children: "Przejd\u017A do powi\u0105za\u0144 \u2192"
                }
              )
            ] }),
            !data ? /* @__PURE__ */ jsx4(TableLoading, {}) : bindings ? /* @__PURE__ */ jsx4(
              DirectoryTable,
              {
                rowKey: bindingKey,
                pagination,
                locale: { emptyText: empty },
                minWidth: 1040,
                dataSource: rules.filter(
                  (r) => (!scope || r.scope === scope) && matches2(r, search)
                ),
                columns: [
                  {
                    title: "Zakres",
                    render: (_, r) => /* @__PURE__ */ jsxs4("div", { className: "grid gap-1", children: [
                      /* @__PURE__ */ jsx4(Typography3.Text, { strong: true, children: r.source.name }),
                      r.store && /* @__PURE__ */ jsxs4(Typography3.Text, { type: "secondary", children: [
                        scopes[r.scope],
                        " \xB7",
                        " ",
                        lists.stores.find((s) => s.external_id === r.store)?.name || r.store
                      ] })
                    ] })
                  },
                  ...fields2.map((field2) => ({
                    title: labels[field2],
                    width: {
                      category: "14.5%",
                      shipping: "13.5%",
                      person: "18%",
                      producer: "20.5%",
                      template: "13%"
                    }[field2],
                    render: (_, r) => {
                      const saved = r[field2];
                      if (!saved) return "\u2014";
                      if (field2 === "category") return saved.name;
                      const current = lists[field2].find(
                        (item) => item.id === saved.id
                      );
                      return current?.name || /* @__PURE__ */ jsxs4("div", { children: [
                        saved.name,
                        /* @__PURE__ */ jsx4("br", {}),
                        /* @__PURE__ */ jsx4(Tag2, { color: "warning", children: warning ? "Niezweryfikowane" : "Niedost\u0119pne" })
                      ] });
                    }
                  })),
                  {
                    title: "Akcje",
                    actions: true,
                    width: 122,
                    render: (_, r) => /* @__PURE__ */ jsxs4("div", { className: "flex gap-1", children: [
                      /* @__PURE__ */ jsx4(
                        Button2,
                        {
                          icon: /* @__PURE__ */ jsx4(EditOutlined, {}),
                          title: "Edytuj",
                          "aria-label": "Edytuj powi\u0105zanie",
                          disabled: locked,
                          onClick: () => setEditor({ row: r })
                        }
                      ),
                      /* @__PURE__ */ jsx4(
                        Popconfirm,
                        {
                          title: "Usun\u0105\u0107 powi\u0105zanie?",
                          okText: "Usu\u0144",
                          cancelText: "Anuluj",
                          onConfirm: () => save2(rules.filter((row) => row !== r)),
                          children: /* @__PURE__ */ jsx4(
                            Button2,
                            {
                              danger: true,
                              disabled: locked,
                              title: "Usu\u0144",
                              "aria-label": "Usu\u0144 powi\u0105zanie",
                              icon: /* @__PURE__ */ jsx4(DeleteOutlined, {})
                            }
                          )
                        }
                      )
                    ] })
                  }
                ]
              }
            ) : /* @__PURE__ */ jsx4(
              DirectoryTable,
              {
                rowKey: "id",
                minWidth: shipping ? 680 : 870,
                pagination,
                locale: { emptyText: empty },
                dataSource: lists[view].filter((item) => matches2(item, search)),
                columns: [
                  {
                    title: "Nazwa",
                    sorter: (a, b) => a.name.localeCompare(b.name, "pl"),
                    render: (_, item) => /* @__PURE__ */ jsxs4("div", { className: "flex flex-wrap gap-2", children: [
                      /* @__PURE__ */ jsx4(Typography3.Text, { strong: true, children: item.name }),
                      defaults[view]?.id === item.id && /* @__PURE__ */ jsx4(Tag2, { color: "success", children: shipping || producer ? "Domy\u015Blny" : "Domy\u015Blna" })
                    ] })
                  },
                  ...shipping ? [] : [
                    {
                      title: producer ? "Dane producenta" : "Dane osoby lub firmy",
                      render: (_, row) => /* @__PURE__ */ jsxs4("div", { children: [
                        row.personalData?.name,
                        /* @__PURE__ */ jsx4("br", {}),
                        /* @__PURE__ */ jsx4(Typography3.Text, { type: "secondary", children: row.personalData?.contact?.email || row.personalData?.contact?.phoneNumber })
                      ] })
                    }
                  ],
                  {
                    title: "Powi\u0105zania",
                    width: 125,
                    render: (_, item) => rules.filter((r) => r[view]?.id === item.id).length
                  },
                  {
                    title: "Akcje",
                    actions: true,
                    width: 350,
                    render: (_, item) => /* @__PURE__ */ jsxs4("div", { className: "flex w-full flex-wrap gap-2 max-sm:flex-col", children: [
                      /* @__PURE__ */ jsx4(Button2, { onClick: () => setDetail(item), children: "Szczeg\xF3\u0142y" }),
                      /* @__PURE__ */ jsx4(
                        Button2,
                        {
                          disabled: locked,
                          onClick: () => toggle(item),
                          icon: defaults[view]?.id === item.id ? /* @__PURE__ */ jsx4(StarFilled2, { className: "text-warning" }) : /* @__PURE__ */ jsx4(StarOutlined2, {}),
                          children: defaults[view]?.id === item.id ? "Cofnij wyb\xF3r" : shipping || producer ? "Ustaw jako domy\u015Blny" : "Ustaw jako domy\u015Bln\u0105"
                        }
                      )
                    ] })
                  }
                ]
              }
            )
          ] })
        ] }),
        editor && /* @__PURE__ */ jsx4(
          RuleEditor,
          {
            existing: editor.row,
            initialCategory: editor.initialCategory,
            rules,
            save: save2,
            lists,
            busy,
            error,
            close: () => {
              if (!busy) setEditor(void 0);
            }
          }
        ),
        detail && data && /* @__PURE__ */ jsx4(
          Details,
          {
            item: detail,
            seller: data.seller.id,
            close: () => setDetail(void 0)
          }
        )
      ]
    }
  );
}
function AllegroDirectories(props) {
  return /* @__PURE__ */ jsx4(AdminAntProvider, { children: props.view === "categories" ? /* @__PURE__ */ jsx4(Categories, { demo: props.demo }) : /* @__PURE__ */ jsx4(Directory, { view: props.view, demo: props.demo }) });
}
export {
  AllegroDirectories as default
};
