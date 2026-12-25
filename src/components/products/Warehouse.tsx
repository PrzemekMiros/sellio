import { useEffect, useState } from "react";
import dayjs from "dayjs";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Statistic,
  Table,
  Tabs,
  Tag,
} from "antd";
import {
  DownloadOutlined,
  PlusOutlined,
  PrinterOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import { authenticatedFetch } from "../../lib/auth";
import {
  balances,
  emptyBook,
  day,
  types,
  type Change,
  type Kind,
  type RecordEntry,
  type Snapshot,
  type Balance,
  type Line,
} from "../../lib/warehouse";
import WarehouseEditor from "./WarehouseEditor";

const money = (n: number) =>
  (n / 100).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
const kinds = Object.keys(types) as Kind[];
const documents = kinds.filter((k) => !["DS", "FF", "IN"].includes(k));
const tabs = [
  ["stock", "Stany i wartość"],
  ["DS", "Dostawy"],
  ["docs", "Dokumenty magazynowe"],
  ["IN", "Inwentaryzacje"],
  ["FF", "Dostawy do fulfillmentu"],
  ["all", "Rejestr"],
  ["settings", "Numeracja i wydruki"],
].map(([key, label]) => ({ key, label }));
const status = (r: RecordEntry) =>
  r.cancelled ? "Anulowano" : r.closed ? "Zakończono" : "W toku";
function csv(rows: (string | number)[][]) {
  const value = (x: string | number) =>
    '"' +
    (typeof x === "string" && /^\s*[=+@-]/.test(x) ? "'" : "") +
    String(x).replaceAll('"', '""') +
    '"';
  const url = URL.createObjectURL(
    new Blob(
      ["\ufeff" + rows.map((row) => row.map(value).join(";")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "magazyn.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function printRecord(r: RecordEntry, site: string, footer: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  const d = w.document;
  d.title = r.number;
  function add(tag: string, text: string) {
    const el = d.createElement(tag);
    el.textContent = text;
    d.body.append(el);
  }
  add("h2", types[r.kind] + " " + r.number);
  add(
    "p",
    [site, day(r.created), status(r), r.partner, r.due, r.source]
      .filter(Boolean)
      .join(" · "),
  );
  const table = d.createElement("table");
  d.body.append(table);
  for (const cells of [
    ["Produkt", "SKU", "Plan / stan", "Faktycznie", "Zmiana", "Wartość"],
    ...r.lines.map((l) => [
      l.name,
      l.sku,
      l.qty,
      l.actual ?? "",
      l.delta ?? "",
      money(l.amount ?? l.qty * l.price),
    ]),
  ]) {
    const tr = table.insertRow();
    for (const cell of cells) tr.insertCell().textContent = String(cell);
  }
  add("p", r.note);
  add("p", footer);
  w.print();
}
function Panel({ demo }: { demo: boolean }) {
  const [state, set] = useState<Snapshot>();
  const [site, select] = useState("");
  const [tab, go] = useState("stock");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [query, search] = useState("");
  const [until, date] = useState("");
  const [from, start] = useState("");
  const [filter, filterBy] = useState<string>();
  const [kind, create] = useState<Kind>();
  const [current, view] = useState<RecordEntry>();
  const [actual, count] = useState<(number | null)[]>([]);
  const [doc, choose] = useState<Kind>("PZ");
  const [prefs, configure] = useState<
    Pick<Snapshot["book"], "prefixes" | "footer">
  >({ prefixes: {}, footer: "" });
  const [notice, notify] = useState("");
  function close() {
    create(undefined);
    view(undefined);
    fail("");
  }
  async function request(change?: Change) {
    wait(true);
    fail("");
    notify("");
    try {
      const res = await authenticatedFetch(
        "/v1/admin/catalog/warehouse",
        change
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ version: state?.version, change }),
            }
          : {},
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Błąd odczytu magazynu.");
      const next: Snapshot = data;
      set(next);
      select((prev) =>
        next.sites.some((s) => s.id === prev)
          ? prev
          : (next.sites.find((s) => !s.archived)?.id ?? ""),
      );
      configure({ prefixes: next.book.prefixes, footer: next.book.footer });
      if (change) {
        close();
        const added = next.book.records.slice(state!.book.records.length);
        notify(
          added.length
            ? "Zapisano " + added.map((r) => r.number).join(", ")
            : "Zapisano zmiany.",
        );
      }
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "Nie udało się potwierdzić zapisu. Odśwież widok.",
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void request();
  }, []);
  const refresh = (
    <Button
      icon={<ReloadOutlined aria-hidden />}
      disabled={!state && !error}
      loading={busy && !!state}
      onClick={() => request()}
    >
      Odśwież
    </Button>
  );
  if (!state && error)
    return <Alert type="error" message={error} action={refresh} />;
  const { sites, book, canManage } = state ?? {
    sites: [],
    book: emptyBook(),
    canManage: false,
  };
  const warehouse = sites.find((s) => s.id === site);
  const disabled = busy || !canManage || !warehouse || warehouse.archived;
  const title = (id: string) => sites.find((s) => s.id === id)?.name ?? id;
  const location = (r: RecordEntry) =>
    title(r.site) + (r.target ? " → " + title(r.target) : "");
  const matches = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const stock = tab === "stock";
  const rows = stock
    ? [...balances(book, site, until).values()].filter(
        (p) =>
          matches(p.name + " " + p.sku) &&
          (!filter ||
            (filter === "zero"
              ? p.qty === 0
              : p.qty <= (warehouse?.threshold ?? 0))),
      )
    : [];
  const records = book.records
    .filter(
      (r) =>
        (r.site === site || r.target === site) &&
        (tab === "all" ||
          (tab === "docs" ? documents.includes(r.kind) : r.kind === tab)) &&
        (!filter || status(r) === filter) &&
        (!from || day(r.created) >= from) &&
        (!until || day(r.created) <= until) &&
        matches(
          [
            r.number,
            r.partner,
            r.note,
            r.source,
            ...r.lines.flatMap((l) => [l.name, l.sku]),
          ].join(" "),
        ),
    )
    .reverse();
  const total = rows.reduce((s, p) => s + p.qty, 0);
  const value = rows.reduce((s, p) => s + p.amount, 0);
  const newKind = tab === "docs" ? doc : tab === "stock" ? "PW" : (tab as Kind);
  const open = (r: RecordEntry) => {
    view(r);
    count(r.lines.map((l) => (r.kind === "IN" ? null : l.qty)));
  };
  const exportRows = () =>
    csv(
      stock
        ? [
            ["Magazyn", "Produkt", "SKU", "Sztuki", "Wartość PLN"],
            ...rows.map((p) => [
              title(site),
              p.name,
              p.sku,
              p.qty,
              (p.amount / 100).toFixed(2),
            ]),
          ]
        : [
            [
              "Numer",
              "Magazyn",
              "Data",
              "Status",
              "Kontrahent",
              "Produkt",
              "SKU",
              "Plan / stan",
              "Faktycznie",
              "Zmiana",
              "Wartość PLN",
            ],
            ...records.flatMap((r) =>
              r.lines.map((l) => [
                r.number,
                location(r),
                day(r.created),
                status(r),
                r.partner,
                l.name,
                l.sku,
                l.qty,
                l.actual ?? "",
                l.delta ?? "",
                ((l.amount ?? l.qty * l.price) / 100).toFixed(2),
              ]),
            ),
          ],
    );
  const pending = current && !current.closed && canManage;
  return (
    <div
      data-warehouse
      aria-busy={!state || busy}
      className="flex w-full min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select
          aria-label="Magazyn"
          placeholder="Magazyn"
          disabled={!state}
          className="w-full sm:w-64"
          value={site || undefined}
          onChange={select}
          options={sites.map((s) => ({
            value: s.id,
            label: s.name + (s.archived ? " (archiwalny)" : ""),
          }))}
        />
        <div className="flex flex-wrap gap-2">
          {refresh}
          {tab !== "settings" && (
            <Button
              icon={<DownloadOutlined aria-hidden />}
              disabled={stock ? !rows.length : !records.length}
              onClick={exportRows}
            >
              Eksport CSV
            </Button>
          )}
        </div>
      </div>
      <div className="text-sm opacity-75">
        {demo ? "Demo · Dane w tej przeglądarce. " : ""}Stany wewnętrzne
        SellNexo. Dokumenty nie zmieniają stanów w sklepach ani nie wysyłają
        zleceń do operatorów.{" "}
        {state && !canManage && "Masz dostęp tylko do odczytu."}
      </div>
      {notice && (
        <Alert
          showIcon
          type="success"
          message={notice}
          closable
          onClose={() => notify("")}
        />
      )}
      {error && !kind && !current && <Alert type="error" message={error} />}
      <Card className="min-w-0" size="small">
        <Tabs
          activeKey={tab}
          items={
            state
              ? tabs
              : tabs.map((item) => ({
                  ...item,
                  disabled: item.key !== "stock",
                }))
          }
          onChange={(key) => {
            go(key);
            filterBy(undefined);
            search("");
            date("");
            start("");
            notify("");
          }}
        />
        {tab === "settings" ? (
          <div className="flex max-w-3xl flex-col gap-4">
            <strong>Serie numeracji</strong>
            <span>
              Prefiks / rok / kolejny numer. Zmiany dotyczą nowych dokumentów.
            </span>
            <div className="grid gap-3 sm:grid-cols-2">
              {kinds.map((k) => (
                <label key={k}>
                  {types[k]}
                  <Input
                    disabled={!canManage}
                    maxLength={12}
                    value={prefs.prefixes[k] ?? k}
                    onChange={(e) =>
                      configure({
                        ...prefs,
                        prefixes: { ...prefs.prefixes, [k]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <label>
              Stopka wydruków
              <Input.TextArea
                disabled={!canManage}
                maxLength={500}
                value={prefs.footer}
                onChange={(e) =>
                  configure({ ...prefs, footer: e.target.value })
                }
              />
            </label>
            <Button
              className="self-start"
              type="primary"
              loading={busy}
              disabled={!canManage}
              onClick={() => request({ action: "settings", ...prefs })}
            >
              Zapisz ustawienia
            </Button>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="w-full sm:!w-64"
                prefix={<SearchOutlined />}
                allowClear
                placeholder={
                  stock ? "Produkt lub SKU" : "Numer, produkt, kontrahent"
                }
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <Select
                className="w-full sm:w-44"
                aria-label="Filtr stanu"
                allowClear
                placeholder={stock ? "Wszystkie stany" : "Wszystkie statusy"}
                value={filter}
                onChange={filterBy}
                options={
                  stock
                    ? [
                        { value: "low", label: "Do progu minimum" },
                        { value: "zero", label: "Brak zapasu" },
                      ]
                    : ["W toku", "Zakończono", "Anulowano"].map((value) => ({
                        value,
                        label: value,
                      }))
                }
              />
              {!stock && (
                <DatePicker
                  aria-label="Data od"
                  placeholder="Data od"
                  format="DD.MM.YYYY"
                  value={from ? dayjs(from) : null}
                  disabledDate={(d) =>
                    !!until && d.isAfter(dayjs(until), "day")
                  }
                  onChange={(d) => start(d?.format("YYYY-MM-DD") ?? "")}
                />
              )}
              <DatePicker
                aria-label={stock ? "Stan na dzień" : "Data do"}
                placeholder={stock ? "Stan na dzień" : "Data do"}
                format="DD.MM.YYYY"
                value={until ? dayjs(until) : null}
                disabledDate={(d) => !!from && d.isBefore(dayjs(from), "day")}
                onChange={(d) => date(d?.format("YYYY-MM-DD") ?? "")}
              />
              {tab !== "all" && (
                <div className="ml-auto flex max-w-full flex-wrap gap-2">
                  {tab === "docs" && (
                    <Select
                      aria-label="Rodzaj dokumentu"
                      className="w-full sm:w-64"
                      value={doc}
                      onChange={choose}
                      options={documents.map((k) => ({
                        value: k,
                        label: k + " · " + types[k],
                      }))}
                    />
                  )}
                  <Button
                    type="primary"
                    icon={<PlusOutlined aria-hidden />}
                    disabled={disabled}
                    onClick={() => {
                      fail("");
                      create(newKind);
                    }}
                  >
                    {stock
                      ? "Przyjmij towar"
                      : tab === "docs"
                        ? "Dodaj dokument"
                        : tab === "IN"
                          ? "Nowa inwentaryzacja"
                          : "Nowa dostawa"}
                  </Button>
                </div>
              )}
            </div>
            {stock ? (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ["Produkty", rows.length],
                    ["Sztuki", total],
                    ["Wartość zapasu", money(value)],
                  ].map(([label, n]) => (
                    <Card size="small" key={label}>
                      <Statistic title={label} value={state ? n : "—"} />
                    </Card>
                  ))}
                </div>
                <Table<Balance>
                  rowKey="id"
                  scroll={{ x: 680 }}
                  dataSource={rows}
                  locale={{
                    emptyText: !state
                      ? "Wczytywanie stanów magazynowych…"
                      : book.records.length
                        ? "Brak pasujących pozycji"
                        : "Przyjmij pierwszy towar, aby ustalić stan początkowy.",
                  }}
                  columns={[
                    { title: "Produkt", dataIndex: "name" },
                    { title: "SKU", dataIndex: "sku" },
                    {
                      title: "Stan",
                      align: "right",
                      sorter: (a, b) => a.qty - b.qty,
                      render: (_, p) => (
                        <Tag
                          color={
                            p.qty <= (warehouse?.threshold ?? 0)
                              ? "orange"
                              : "green"
                          }
                        >
                          {p.qty} szt.
                        </Tag>
                      ),
                    },
                    {
                      title: "Śr. cena zakupu",
                      align: "right",
                      render: (_, p) => (p.qty ? money(p.amount / p.qty) : "—"),
                    },
                    {
                      title: "Wartość",
                      align: "right",
                      sorter: (a, b) => a.amount - b.amount,
                      render: (_, p) => money(p.amount),
                    },
                  ]}
                />
              </>
            ) : (
              <Table<RecordEntry>
                rowKey="number"
                scroll={{ x: 880 }}
                dataSource={records}
                locale={{ emptyText: "Brak dokumentów" }}
                columns={[
                  {
                    title: "Numer",
                    render: (_, r) => (
                      <Button type="link" onClick={() => open(r)}>
                        {r.number}
                      </Button>
                    ),
                  },
                  { title: "Data", render: (_, r) => day(r.created) },
                  { title: "Kontrahent", render: (_, r) => r.partner || "—" },
                  { title: "Termin", render: (_, r) => r.due || "—" },
                  { title: "Pozycje", render: (_, r) => r.lines.length },
                  {
                    title: "Status",
                    render: (_, r) => (
                      <Tag
                        color={
                          r.cancelled ? "default" : r.closed ? "green" : "blue"
                        }
                      >
                        {status(r)}
                      </Tag>
                    ),
                  },
                  {
                    title: "Akcje",
                    render: (_, r) => (
                      <Button onClick={() => open(r)}>
                        {r.closed || !canManage
                          ? "Szczegóły"
                          : r.kind === "IN"
                            ? "Przelicz"
                            : r.kind === "DS"
                              ? "Przyjmij"
                              : "Wydaj"}
                      </Button>
                    ),
                  },
                ]}
              />
            )}
          </div>
        )}
      </Card>
      {kind && state && (
        <WarehouseEditor
          kind={kind}
          site={site}
          state={state}
          close={() => !busy && close()}
          error={error}
          busy={busy}
          submit={(draft) => request({ action: "create", draft })}
        />
      )}
      {current && (
        <Modal
          open
          width={840}
          title={types[current.kind] + " · " + current.number}
          onCancel={() => !busy && close()}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                icon={<PrinterOutlined aria-hidden />}
                onClick={() =>
                  printRecord(current, location(current), book.footer)
                }
              >
                Drukuj
              </Button>
              {pending && (
                <>
                  <Popconfirm
                    title="Anulować dokument?"
                    onConfirm={() =>
                      request({ action: "cancel", number: current.number })
                    }
                  >
                    <Button disabled={busy} danger>
                      Anuluj dokument
                    </Button>
                  </Popconfirm>
                  <Button
                    type="primary"
                    loading={busy}
                    disabled={actual.includes(null)}
                    onClick={() =>
                      request({
                        action: "finish",
                        number: current.number,
                        actual: actual as number[],
                      })
                    }
                  >
                    {current.kind === "IN"
                      ? "Zatwierdź spis"
                      : current.kind === "DS"
                        ? "Przyjmij i wystaw PZ"
                        : "Wydaj i wystaw WZ"}
                  </Button>
                </>
              )}
            </div>
          }
        >
          <div className="flex flex-col gap-3 py-3">
            <div>
              {[
                location(current),
                status(current),
                current.partner,
                current.due,
                current.source,
                current.note,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <Table<Line>
              rowKey="id"
              size="small"
              pagination={false}
              scroll={{ x: 580, y: 340 }}
              dataSource={current.lines}
              columns={[
                { title: "Produkt", render: (_, l) => l.name + " · " + l.sku },
                {
                  title: current.kind === "IN" ? "Stan" : "Ilość",
                  dataIndex: "qty",
                },
                {
                  title: "Faktycznie",
                  render: (_, l, i) =>
                    pending ? (
                      <InputNumber
                        aria-label="Faktycznie"
                        min={0}
                        precision={0}
                        value={actual[i]}
                        onChange={(n) =>
                          count(actual.map((v, j) => (j === i ? n : v)))
                        }
                      />
                    ) : (
                      (l.actual ?? "—")
                    ),
                },
                {
                  title: "Różnica",
                  render: (_, l, i) => {
                    const n = pending ? actual[i] : l.actual;
                    return n == null ? "—" : n - l.qty;
                  },
                },
                {
                  title: "Wartość",
                  render: (_, l) => money(l.amount ?? l.qty * l.price),
                },
              ]}
            />
            {!!current.extra && (
              <span>Koszty dodatkowe: {money(current.extra)}</span>
            )}
            {error && <Alert type="error" message={error} />}
          </div>
        </Modal>
      )}
    </div>
  );
}
export default function Warehouse(props: { demo: boolean }) {
  return (
    <AdminAntProvider>
      <Panel {...props} />
    </AdminAntProvider>
  );
}
