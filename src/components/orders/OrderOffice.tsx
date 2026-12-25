import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Flex,
  Input,
  Popconfirm,
  Select,
  Table,
  Tag,
  theme,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  DownloadOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import { authenticatedFetch } from "../../lib/auth";
import { loadAnalytics } from "../../lib/analytics";
import {
  emptyOffice,
  normalize,
  stages,
  type Snapshot,
  type Invoice,
  type ReturnCase,
  type Status,
  type Order,
  type Command,
  type Section,
  type SourceOrder,
} from "../../lib/order-office";
import OfficeDialogs, {
  OrderLink,
  currency,
  day,
  type Client,
  type Dialog,
} from "./OfficeDialogs";

const actions = {
  faktury: "Nowa faktura",
  zwroty: "Nowe zgłoszenie",
  klienci: "Nowy klient",
  statusy: "Nowy status",
};
const descriptions = {
  faktury: "Dokumenty wewnętrzne i korekty. Bez wysyłki do KSeF i księgowości.",
  zwroty:
    "Zwroty, reklamacje i wymiany. Rozliczenia rejestrujesz po wykonaniu przelewu poza panelem.",
  klienci:
    "Historia zamówień według adresu e-mail. Edycja kartoteki nie zmienia danych źródłowych.",
  statusy:
    "Etapy wewnętrzne SellNexo. Przypisanie nie zmienia statusu w sklepie ani na marketplace.",
};
const initial: Snapshot = {
  ...emptyOffice(),
  statusy: [],
  canManage: false,
  version: "",
};
type Props = { section: Section; base: string; demo: boolean };
function contacts(profiles: Snapshot["klienci"], orders: Order[]) {
  const map = new Map<string, Client>();
  for (const p of profiles) {
    const key = p.email || p.id;
    map.set(key, { ...p, key, orders: [] });
  }
  for (const o of orders) {
    const key = o.email || o.key;
    const c: Client = map.get(key) ?? {
      id: "",
      key,
      name: o.customer,
      email: o.email,
      phone: o.phone,
      address: o.address,
      taxId: o.taxId,
      group: "",
      note: "",
      archived: false,
      orders: [],
    };
    c.orders.push(o);
    map.set(key, c);
  }
  return [...map.values()];
}
function download(section: Section, rows: string[][]) {
  const cells = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (/^\s*[=+@-]/.test(v) ? "'" : "") +
            String(v).replaceAll('"', '""') +
            '"',
        )
        .join(";"),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff", cells], { type: "text/csv;charset=utf-8" }),
  );
  a.download = section + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Office({ section, base, demo }: Props) {
  const { token } = theme.useToken();
  const [data, setData] = useState(initial);
  const [orders, setOrders] = useState<Order[]>([]);
  const [dialog, setDialog] = useState<Dialog>();
  const [closing, setClosing] = useState(false);
  function open(next?: Dialog) {
    setClosing(false);
    setDialog(next);
  }
  const [error, fail] = useState("");
  const [warning, warn] = useState("");
  const [busy, wait] = useState(true);
  const [ready, setReady] = useState(false);
  const [notice, notify] = useState("");
  const [query, search] = useState("");
  const [filter, choose] = useState<string>();
  const endpoint = "/v1/admin/order-office?view=" + section;
  async function request(command?: Command) {
    const res = await authenticatedFetch(
      endpoint,
      command
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ command, version: data.version }),
          }
        : {},
    );
    const payload = await res.json();
    if (!res.ok || !payload?.statusy)
      throw Error(payload.error || "Nie udało się odczytać danych.");
    return payload as Snapshot;
  }
  async function refresh() {
    wait(true);
    fail("");
    notify("");
    try {
      const [snapshot, sources] = await Promise.all([
        request(),
        loadAnalytics<SourceOrder>().catch(() => ({
          entries: [],
          warnings: ["Nie udało się pobrać zamówień."],
        })),
      ]);
      const loaded = sources.entries
        .map((e) => normalize(e.order, e.provider, e.storeId, e.channel))
        .sort((a, b) => b.date.localeCompare(a.date));
      setOrders(loaded);
      setData(snapshot);
      if (/^#[a-f0-9-]{36}$/.test(location.hash)) {
        const key = "order-action:" + location.hash.slice(1);
        const raw = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search,
        );
        if (raw && snapshot.canManage) {
          const selection = new Set<string>(JSON.parse(raw));
          const issued = new Set(snapshot.faktury.map((r) => r.order));
          const list = loaded.filter(
            (o) => selection.has(o.key) && !issued.has(o.key),
          );
          if (!list.length)
            sources.warnings.push("Brak dostępnych zamówień w zaznaczeniu.");
          else if (section === "statusy")
            open({ kind: "assign", ids: list.map((o) => o.key) });
          else if (section === "faktury")
            open({ kind: "invoice", queue: list });
        }
      }
      warn(sources.warnings.join(" "));
      setReady(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  function close() {
    setClosing(true);
  }
  function afterClose() {
    open(undefined);
    setClosing(false);
    fail("");
  }
  async function save(command: Command) {
    if (busy || !data.canManage) return;
    wait(true);
    fail("");
    notify("");
    try {
      const next = await request(command);
      setData(next);
      if (
        command.action === "invoice" &&
        dialog?.kind === "invoice" &&
        dialog.queue &&
        dialog.queue.length > 1
      ) {
        open({ kind: "invoice", queue: dialog.queue.slice(1) });
      } else close();
      notify("Zapisano zmiany.");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const can = data.canManage && !busy;
  const clients = useMemo(
    () => (section === "klienci" ? contacts(data.klienci, orders) : []),
    [data.klienci, orders, section],
  );
  const byKey = useMemo(() => new Map(orders.map((o) => [o.key, o])), [orders]);
  const matches = (...parts: string[]) =>
    parts.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const invoices = data.faktury.filter(
    (r) =>
      (!filter ||
        filter ===
          (r.original ? "Korekty" : r.paid ? "Opłacone" : "Nieopłacone")) &&
      matches(r.id, r.number, r.buyer, r.original, r.seller),
  );
  const returns = data.zwroty.filter(
    (r) =>
      (!filter || filter === r.stage) &&
      matches(
        r.id,
        r.number,
        r.customer,
        r.note,
        r.tracking,
        ...r.items.map((i) => i.name),
      ),
  );
  const customers = clients.filter(
    (r) =>
      (!filter || filter === (r.archived ? "Archiwalni" : "Aktywni")) &&
      matches(r.name, r.email, r.phone, r.taxId, r.group, r.note),
  );
  const assignments = useMemo(() => {
    const map = new Map<string, Order[]>();
    for (const o of orders) {
      const id = data.assigned[o.key];
      if (id) {
        const list = map.get(id) ?? [];
        list.push(o);
        map.set(id, list);
      }
    }
    return map;
  }, [orders, data.assigned]);
  const statuses = data.statusy.filter(
    (r) =>
      (!filter || r.group === filter) &&
      matches(r.name, r.publicName, r.group, r.description),
  );
  const options = {
    faktury: ["Opłacone", "Nieopłacone", "Korekty"],
    zwroty: stages,
    klienci: ["Aktywni", "Archiwalni"],
    statusy: [...new Set(data.statusy.map((s) => s.group).filter(Boolean))],
  }[section];
  const count = {
    faktury: invoices.length,
    zwroty: returns.length,
    klienci: customers.length,
    statusy: statuses.length,
  }[section];
  function exportRows() {
    switch (section) {
      case "faktury":
        return download(section, [
          [
            "Dokument",
            "Zamówienie",
            "Nabywca",
            "Data",
            "Brutto",
            "VAT",
            "Waluta",
            "Płatność",
          ],
          ...invoices.map((r) => [
            r.id,
            r.number,
            r.buyer,
            day(r.created),
            (r.gross / 100).toFixed(2),
            (r.tax / 100).toFixed(2),
            r.currency,
            r.original ? "Korekta" : r.paid ? "Opłacona" : "Nieopłacona",
          ]),
        ]);
      case "zwroty":
        return download(section, [
          [
            "Numer",
            "Zamówienie",
            "Klient",
            "Status",
            "Powód",
            "Produkty",
            "Kwota",
            "Rozliczono",
          ],
          ...returns.map((r) => [
            r.id,
            r.number,
            r.customer,
            r.stage,
            r.note,
            r.items.map((i) => i.qty + " × " + i.name).join(", "),
            currency(r.gross, r.currency),
            r.refund ? "Tak" : "Nie",
          ]),
        ]);
      case "klienci":
        return download(section, [
          ["Klient", "E-mail", "Telefon", "NIP", "Grupa", "Zamówienia"],
          ...customers.map((c) => [
            c.name,
            c.email,
            c.phone,
            c.taxId,
            c.group,
            String(c.orders.length),
          ]),
        ]);
      case "statusy":
        return download(section, [
          ["Nazwa", "Grupa", "Nazwa dla klienta", "Opis"],
          ...statuses.map((s) => [
            s.name,
            s.group,
            s.publicName,
            s.description,
          ]),
        ]);
    }
  }
  const table = {
    tableLayout: "fixed" as const,
    size: "small" as const,
    scroll: { x: section === "zwroty" ? 1140 : 1060 },
    pagination: { pageSize: 15, showSizeChanger: false },
    locale: {
      emptyText: busy
        ? "Wczytywanie danych…"
        : error
          ? "Nie udało się pobrać danych."
          : query || filter
            ? "Brak wyników dla tych filtrów."
            : "Brak wpisów.",
    },
  };
  const link = (r: Invoice | ReturnCase) => {
    const o = byKey.get(r.order);
    return o ? <OrderLink order={o} base={base} /> : r.number;
  };
  const add = () => {
    switch (section) {
      case "faktury":
        return open({ kind: "invoice" });
      case "zwroty":
        return open({ kind: "return" });
      case "klienci":
        return open({ kind: "client" });
      case "statusy":
        return open({ kind: "status" });
    }
  };
  return (
    <Flex
      vertical
      gap={token.margin}
      data-order-office={section}
      aria-busy={busy}
      className="w-full min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-[var(--muted)]">
          {demo ? "Demo · " : ""}
          {descriptions[section]}
        </span>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<ReloadOutlined aria-hidden />}
            loading={busy && ready}
            disabled={busy}
            onClick={() => refresh()}
          >
            Odśwież
          </Button>
          <Button
            icon={<DownloadOutlined aria-hidden />}
            disabled={!count || busy}
            onClick={exportRows}
          >
            Eksport CSV
          </Button>
          {section === "statusy" && (
            <Button
              disabled={!can || !orders.length}
              onClick={() => open({ kind: "assign" })}
            >
              Przypisz do zamówień
            </Button>
          )}
          <Button
            type="primary"
            icon={<PlusOutlined aria-hidden />}
            disabled={!can}
            onClick={add}
          >
            {actions[section]}
          </Button>
        </div>
      </div>
      {error && !dialog && <Alert showIcon type="error" message={error} />}
      {warning && <Alert showIcon type="warning" message={warning} />}
      {ready && !data.canManage && (
        <Alert type="info" message="Masz dostęp tylko do odczytu." />
      )}
      {notice && (
        <Alert
          showIcon
          type="success"
          closable
          onClose={() => notify("")}
          message={notice}
        />
      )}
      <Card size="small" className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input
            className="!w-full sm:!w-80"
            prefix={<SearchOutlined />}
            allowClear
            aria-label="Szukaj"
            placeholder={
              {
                faktury: "Numer, zamówienie lub nabywca",
                zwroty: "Zamówienie, klient lub produkt",
                klienci: "Nazwa, e-mail, telefon lub NIP",
                statusy: "Szukaj statusu lub grupy",
              }[section]
            }
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Select
            className="w-full sm:w-52"
            allowClear
            aria-label="Filtr"
            placeholder={
              section === "statusy" ? "Wszystkie grupy" : "Wszystkie statusy"
            }
            options={options.map((value) => ({ value, label: value }))}
            value={filter}
            onChange={choose}
          />
          <span className="ml-auto min-w-28 text-right text-sm text-[var(--muted)]">
            Wyniki · {ready ? count : "—"}
          </span>
        </div>
        {section === "faktury" && (
          <Table<Invoice>
            {...table}
            rowKey="id"
            dataSource={invoices}
            columns={[
              {
                title: "Dokument",
                width: 184,
                render: (_, r) => (
                  <>
                    <Button
                      type="link"
                      className="max-w-full [&>span]:truncate"
                      title={r.id}
                      onClick={() => open({ kind: "document", doc: r })}
                    >
                      {r.id}
                    </Button>
                    {r.original && <div>do {r.original}</div>}
                  </>
                ),
              },
              { title: "Zamówienie", render: (_, r) => link(r) },
              { title: "Nabywca", render: (_, r) => r.buyer.split("\n")[0] },
              {
                title: "Data",
                render: (_, r) => day(r.created),
                sorter: (a, b) => a.created.localeCompare(b.created),
              },
              {
                title: "Brutto",
                align: "right",
                render: (_, r) => currency(r.gross, r.currency),
              },
              {
                title: "Płatność",
                render: (_, r) =>
                  r.original ? (
                    <Tag>Korekta</Tag>
                  ) : (
                    <Tag color={r.paid ? "green" : "orange"}>
                      {r.paid ? "Opłacona" : "Nieopłacona"}
                    </Tag>
                  ),
              },
              {
                title: "Akcje",
                width: 175,
                render: (_, r) =>
                  !r.original && (
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="small"
                        disabled={!can}
                        onClick={() => save({ action: "paid", id: r.id })}
                      >
                        {r.paid ? "Cofnij płatność" : "Oznacz opłaconą"}
                      </Button>
                      <Button
                        size="small"
                        disabled={!can}
                        onClick={() => open({ kind: "correct", doc: r })}
                      >
                        Korekta
                      </Button>
                    </div>
                  ),
              },
            ]}
          />
        )}
        {section === "zwroty" && (
          <Table<ReturnCase>
            {...table}
            rowKey="id"
            dataSource={returns}
            columns={[
              {
                title: "Zgłoszenie",
                width: 184,
                render: (_, r) => (
                  <Button
                    type="link"
                    onClick={() => open({ kind: "case", entry: r })}
                  >
                    {r.id}
                  </Button>
                ),
              },
              { title: "Typ", dataIndex: "kind" },
              { title: "Zamówienie", render: (_, r) => link(r) },
              { title: "Klient", dataIndex: "customer" },
              { title: "Data", render: (_, r) => day(r.created) },
              {
                title: "Sztuki",
                render: (_, r) => r.items.reduce((a, l) => a + l.qty, 0),
              },
              {
                title: "Kwota",
                render: (_, r) => currency(r.gross, r.currency),
              },
              {
                title: "Status",
                render: (_, r) => (
                  <>
                    <Tag
                      color={
                        ["blue", "gold", "cyan", "red", "green"][
                          stages.indexOf(r.stage)
                        ]
                      }
                    >
                      {r.stage}
                    </Tag>
                    {r.refund && <Tag color="green">Rozliczono</Tag>}
                  </>
                ),
              },
            ]}
          />
        )}
        {section === "klienci" && (
          <Table<Client>
            {...table}
            rowKey="key"
            dataSource={customers}
            columns={[
              {
                title: "Klient",
                width: 160,
                sorter: (a, b) => a.name.localeCompare(b.name, "pl"),
                render: (_, c) => (
                  <Button
                    type="link"
                    className="max-w-full [&>span]:truncate"
                    onClick={() => open({ kind: "client", client: c })}
                  >
                    {c.name}
                  </Button>
                ),
              },
              {
                title: "E-mail",
                dataIndex: "email",
                ellipsis: true,
                width: 180,
              },
              { title: "Telefon", dataIndex: "phone" },
              { title: "NIP", dataIndex: "taxId" },
              { title: "Grupa", dataIndex: "group" },
              {
                title: "Zamówienia",
                sorter: (a, b) => a.orders.length - b.orders.length,
                render: (_, c) => c.orders.length,
              },
              {
                title: "Ostatnie zamówienie",
                render: (_, c) => c.orders[0]?.date || "—",
              },
              {
                title: "Status",
                render: (_, c) => (
                  <Tag color={c.archived ? "default" : "green"}>
                    {c.archived ? "Archiwalny" : "Aktywny"}
                  </Tag>
                ),
              },
            ]}
          />
        )}
        {section === "statusy" && (
          <Table<Status>
            {...table}
            rowKey="id"
            dataSource={statuses}
            expandable={{
              rowExpandable: (r) => assignments.has(r.id),
              expandedRowRender: (r) => (
                <div className="flex flex-wrap gap-3">
                  {assignments.get(r.id)?.map((o) => (
                    <OrderLink key={o.key} order={o} base={base} />
                  ))}
                </div>
              ),
            }}
            columns={[
              {
                title: "Status",
                width: 175,
                render: (_, s) => (
                  <Tag
                    className="max-w-full truncate"
                    title={s.name}
                    color={s.color}
                  >
                    {s.name}
                  </Tag>
                ),
              },
              { title: "Grupa", dataIndex: "group" },
              { title: "Nazwa dla klienta", dataIndex: "publicName" },
              { title: "Opis", dataIndex: "description" },
              {
                title: "Zamówienia",
                render: (_, s) => assignments.get(s.id)?.length || 0,
              },
              {
                title: "Akcje",
                width: 265,
                render: (_, s) => (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="small"
                      disabled={!can}
                      onClick={() => open({ kind: "status", status: s })}
                    >
                      Edytuj
                    </Button>
                    <Button
                      size="small"
                      disabled={!can || !orders.length}
                      onClick={() => open({ kind: "assign", status: s })}
                    >
                      Przypisz
                    </Button>
                    {[-1, 1].map((direction) => (
                      <Button
                        key={direction}
                        size="small"
                        disabled={
                          !can ||
                          !!filter ||
                          !!query ||
                          !data.statusy[data.statusy.indexOf(s) + direction]
                        }
                        aria-label={
                          direction < 0 ? "Przenieś wyżej" : "Przenieś niżej"
                        }
                        icon={
                          direction < 0 ? (
                            <ArrowUpOutlined />
                          ) : (
                            <ArrowDownOutlined />
                          )
                        }
                        onClick={() =>
                          save({ action: "move", id: s.id, direction })
                        }
                      />
                    ))}
                    <Popconfirm
                      title="Usunąć status?"
                      onConfirm={() => save({ action: "delete", id: s.id })}
                    >
                      <Button
                        size="small"
                        danger
                        disabled={!can}
                        aria-label="Usuń status"
                        icon={<DeleteOutlined />}
                      />
                    </Popconfirm>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>
      {dialog && (
        <OfficeDialogs
          key={dialog.kind === "invoice" ? dialog.queue?.[0]?.key : dialog.kind}
          {...{ dialog, data, orders, close, save, busy, error, base, demo, closing, afterClose }}
        />
      )}
    </Flex>
  );
}
export default function OrderOffice(props: Props) {
  return (
    <AdminAntProvider>
      <Office {...props} />
    </AdminAntProvider>
  );
}
