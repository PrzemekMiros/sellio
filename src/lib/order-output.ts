import type { Order, Office } from "./order-office.ts";
import {
  fields,
  type Template,
  type Tools,
  type Field,
} from "./order-tools.ts";

export function report(
  template: Template,
  orders: Order[],
  office: Office,
  tools: Tools,
) {
  const header = template.columns.map((c) => fields[c]);
  const names = new Map(office.statusy.map((s) => [s.id, s.name]));
  if (template.layout === "products") {
    const totals = new Map<string, { name: string; qty: number }>();
    for (const o of orders)
      for (const item of o.items) {
        const key = JSON.stringify([item.sku, item.name]);
        const row = totals.get(key) ?? {
          name: [item.sku, item.name].filter(Boolean).join(" · "),
          qty: 0,
        };
        row.qty += item.qty;
        totals.set(key, row);
      }
    return {
      header: [fields.products, fields.quantity],
      rows: [...totals.values()].map((r) => [r.name, String(r.qty)]),
    };
  }
  const rows = orders.map((o) => {
    const values: Record<Field, string> = {
      number: o.number,
      date: o.date,
      customer: o.customer,
      email: o.email,
      phone: o.phone,
      address: o.address,
      delivery: o.delivery || o.address,
      channel: o.channel,
      shipping: o.shipping,
      payment: o.payment,
      status: names.get(office.assigned[o.key]) || "",
      products: o.items
        .map((i) => i.qty + " × " + [i.sku, i.name].filter(Boolean).join(" · "))
        .join("\n"),
      quantity: String(o.items.reduce((s, i) => s + i.qty, 0)),
      gross: o.gross < 0 ? "" : (o.gross / 100).toFixed(2),
      currency: o.currency,
      tags: (tools.tags[o.key] ?? []).join(", "),
    };
    return template.columns.map((k) => values[k]);
  });
  return { header, rows };
}
export function csv(rows: string[][], separator: string) {
  const cell = (s: string) =>
    '"' +
    (/^[\s\u0000-\u001f]*[=+@-]/.test(s) ? "'" : "") +
    s.replaceAll('"', '""') +
    '"';
  return (
    "\ufeff" + rows.map((row) => row.map(cell).join(separator)).join("\r\n")
  );
}
export function generate(
  t: Template,
  tools: Tools,
  result: ReturnType<typeof report>,
) {
  const { header, rows } = result;
  if (t.format === "csv") {
    const a = document.createElement("a");
    a.download = t.name.replace(/[^\p{L}\d_-]+/gu, "-") + ".csv";
    const url = URL.createObjectURL(
      new Blob([csv([header, ...rows], tools.prefs.separator)], {
        type: "text/csv;charset=utf-8",
      }),
    );
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  const w = window.open("", "_blank");
  if (!w) return false;
  w.opener = null;
  const doc = w.document;
  doc.title = t.name;
  function line(tag: string, value: string) {
    const el = doc.createElement(tag);
    el.textContent = value;
    doc.body.append(el);
  }
  if (tools.prefs.company) line("p", tools.prefs.company);
  line("h2", t.name);
  if (t.layout === "cards") {
    for (const row of rows) {
      const dl = doc.createElement("dl");
      for (const [i, title] of header.entries()) {
        const dt = doc.createElement("dt");
        dt.textContent = title;
        dl.append(dt);
        for (const value of row[i].split("\n")) {
          const dd = doc.createElement("dd");
          dd.textContent = value;
          dl.append(dd);
        }
      }
      doc.body.append(dl, doc.createElement("hr"));
    }
  } else {
    const table = doc.createElement("table");
    const tr = table.createTHead().insertRow();
    for (const h of header) {
      const th = doc.createElement("th");
      th.textContent = h;
      tr.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      for (const value of row) {
        const cell = tr.insertCell();
        for (const s of value.split("\n")) {
          cell.append(doc.createTextNode(s), doc.createElement("br"));
        }
      }
    }
    doc.body.append(table);
  }
  line("p", t.footer || tools.prefs.footer);
  w.print();
  return true;
}
