import { useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Select,
  Table,
  Tag,
} from "antd";
import { PrinterOutlined } from "@ant-design/icons";
import {
  colors,
  stages,
  type Snapshot,
  type Command,
  type Order,
  type Invoice,
  type ReturnCase,
  type Profile,
  type Status,
} from "../../lib/order-office";

export const currency = (n: number, c: string) =>
  (n / 100).toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) +
  " " +
  c;
export const day = (date: string) =>
  new Date(date).toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
export type Client = Profile & { orders: Order[]; key: string };
export type Dialog =
  | { kind: "invoice"; queue?: Order[] }
  | { kind: "return" }
  | { kind: "document" | "correct"; doc: Invoice }
  | { kind: "case"; entry: ReturnCase }
  | { kind: "client"; client?: Client }
  | { kind: "status"; status?: Status }
  | { kind: "assign"; status?: Status; ids?: string[] };
function invoiceLines(o: Order) {
  return o.items
    .map(
      (l) =>
        l.qty +
        " × " +
        l.name +
        (l.sourceAmount === null
          ? ""
          : " · " +
            (o.provider === "allegro"
              ? "cena jednostkowa "
              : "kwota pozycji ") +
            currency(l.sourceAmount, o.currency)),
    )
    .join("\n");
}
type Props = {
  dialog: Dialog;
  data: Snapshot;
  orders: Order[];
  close: () => void;
  save: (c: Command) => void;
  busy: boolean;
  error: string;
  base: string;
  demo: boolean;
};
export function OrderLink({ order, base }: { order: Order; base: string }) {
  return (
    <a
      className="text-[var(--accent)] hover:underline"
      href={
        base +
        "lista?" +
        new URLSearchParams({ store: order.store, order: order.id })
      }
    >
      {order.number}
    </a>
  );
}
function Money({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
}) {
  return (
    <label>
      {label}
      <InputNumber
        className="!w-full"
        min={0}
        precision={2}
        value={value === null ? null : value / 100}
        onChange={(v) => onChange(v === null ? null : Math.round(v * 100))}
      />
    </label>
  );
}
export const palette = [
  "Niebieski",
  "Turkusowy",
  "Zielony",
  "Złoty",
  "Pomarańczowy",
  "Czerwony",
  "Fioletowy",
  "Różowy",
  "Szary",
];
export default function OfficeDialogs({
  dialog: d,
  data,
  orders,
  close,
  save,
  busy,
  error,
  base,
  demo,
}: Props) {
  const selected = d.kind === "client" ? d.client : undefined;
  const current = d.kind === "case" ? d.entry : undefined;
  const initialStatus =
    d.kind === "status" || d.kind === "assign" ? d.status : undefined;
  const [client, setClient] = useState<Profile>(
    selected ?? {
      id: "",
      name: "",
      email: "",
      phone: "",
      address: "",
      taxId: "",
      group: "",
      note: "",
      archived: false,
    },
  );
  const [status, setStatus] = useState<Status>(
    initialStatus ?? {
      id: "",
      name: "",
      publicName: "",
      group: "",
      color: "blue",
      description: "",
    },
  );
  const first = d.kind === "invoice" ? d.queue?.[0] : undefined;
  const [ids, setIds] = useState<string[]>(
    d.kind === "assign" ? (d.ids ?? []) : [],
  );
  const [key, select] = useState<string | undefined>(first?.key);
  const [series, setSeries] = useState(
    data.faktury.find((x) => !x.original)?.id.split("/")[0] || "FV",
  );
  const [seller, setSeller] = useState(data.faktury[0]?.seller || "");
  const [buyer, setBuyer] = useState(
    first
      ? [first.customer, first.address, first.taxId].filter(Boolean).join("\n")
      : "",
  );
  const [lines, setLines] = useState(() => (first ? invoiceLines(first) : ""));
  const [due, setDue] = useState("");
  const [gross, setGross] = useState<number | null>(null);
  const [tax, setTax] = useState<number | null>(first?.tax ?? null);
  const [note, setNote] = useState("");
  const [kind, setKind] = useState("Zwrot");
  const [tracking, setTracking] = useState(current?.tracking || "");
  const [stage, setStage] = useState(current?.stage || stages[0]);
  const [refund, setRefund] = useState(current?.refund ?? false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const order = orders.find((o) => o.key === key);
  const common = {
    open: true,
    width: 740,
    className: "!pb-0 min-w-0",
    classNames: {
      content: "flex max-h-[calc(100dvh_-_3rem)] flex-col !p-0",
      header: "shrink-0 !mb-0",
      body: "min-h-0 overflow-y-auto overscroll-contain",
      footer: "shrink-0 !mt-0 flex flex-wrap justify-end gap-y-2",
    },
    onCancel: () => !busy && close(),
    maskClosable: false,
    cancelText: "Anuluj",
    confirmLoading: busy,
  };
  const warning = error ? (
    <Alert type="error" showIcon message={error} />
  ) : null;
  const reason = (
    <label>
      {d.kind === "case" ? "Notatka" : "Powód"}
      <Input.TextArea
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
      />
    </label>
  );
  const shipment = (
    <label>
      Numer przesyłki
      <Input value={tracking} onChange={(e) => setTracking(e.target.value)} />
    </label>
  );
  const orderOptions = orders.map((o) => ({
    value: o.key,
    label: [
      o.number,
      o.customer,
      o.channel,
      currency(o.gross, o.currency),
    ].join(" · "),
  }));
  if (d.kind === "assign")
    return (
      <Modal
        {...common}
        title="Przypisz status do zamówień"
        okText="Zastosuj"
        okButtonProps={{ disabled: !ids.length }}
        onOk={() => save({ action: "assign", orders: ids, status: status.id })}
      >
        <div className="flex flex-col gap-4 py-4">
          <label>
            Status wewnętrzny
            <Select
              className="w-full"
              value={status.id}
              options={[
                { value: "", label: "Usuń przypisanie" },
                ...data.statusy.map((s) => ({ value: s.id, label: s.name })),
              ]}
              onChange={(id) => setStatus({ ...status, id })}
            />
          </label>
          <label>
            Zamówienia
            <Select
              mode="multiple"
              className="w-full"
              maxCount={100}
              optionFilterProp="label"
              placeholder="Wyszukaj numer lub klienta"
              value={ids}
              options={orderOptions}
              onChange={setIds}
            />
          </label>
          {warning}
        </div>
      </Modal>
    );
  if (d.kind === "status")
    return (
      <Modal
        {...common}
        title={status.id ? "Edytuj status" : "Nowy status"}
        okText="Zapisz status"
        onOk={() => save({ action: "status", status })}
      >
        <div className="grid gap-4 py-4 sm:grid-cols-2">
          <label>
            Nazwa statusu
            <Input
              value={status.name}
              maxLength={30}
              onChange={(e) => setStatus({ ...status, name: e.target.value })}
            />
          </label>
          <label>
            Grupa
            <Input
              value={status.group}
              maxLength={80}
              onChange={(e) => setStatus({ ...status, group: e.target.value })}
            />
          </label>
          <label>
            Kolor
            <Select
              className="w-full"
              value={status.color}
              options={colors.map((value, i) => ({
                value,
                label: <Tag color={value}>{palette[i]}</Tag>,
              }))}
              onChange={(color) => setStatus({ ...status, color })}
            />
          </label>
          <label>
            Nazwa dla klienta
            <Input
              maxLength={80}
              value={status.publicName}
              onChange={(e) =>
                setStatus({ ...status, publicName: e.target.value })
              }
            />
          </label>
          <label className="sm:col-span-2">
            Opis
            <Input.TextArea
              value={status.description}
              maxLength={500}
              onChange={(e) =>
                setStatus({ ...status, description: e.target.value })
              }
            />
          </label>
          {warning}
        </div>
      </Modal>
    );
  if (d.kind === "client") {
    const fields = [
      ["name", "Nazwa klienta"],
      ["email", "E-mail"],
      ["phone", "Telefon"],
      ["taxId", "NIP"],
      ["group", "Grupa"],
      ["address", "Adres"],
    ] as const;
    const totals = new Map<string, number>();
    for (const o of selected?.orders ?? [])
      if (o.gross >= 0)
        totals.set(o.currency, (totals.get(o.currency) ?? 0) + o.gross);
    return (
      <Modal
        {...common}
        title={selected ? "Karta klienta" : "Nowy klient"}
        okText="Zapisz klienta"
        okButtonProps={{ disabled: !data.canManage }}
        onOk={() => {
          const {
            id,
            name,
            email,
            phone,
            taxId,
            address,
            group,
            note,
            archived,
          } = client;
          save({
            action: "client",
            profile: {
              id,
              name,
              email,
              phone,
              taxId,
              address,
              group,
              note,
              archived,
            },
          });
        }}
      >
        <div className="grid gap-3 py-4 sm:grid-cols-2">
          {fields.map(([k, label]) => (
            <label key={k}>
              {label}
              <Input
                disabled={!data.canManage}
                value={client[k]}
                onChange={(e) => setClient({ ...client, [k]: e.target.value })}
              />
            </label>
          ))}
          <label className="sm:col-span-2">
            Notatka
            <Input.TextArea
              disabled={!data.canManage}
              maxLength={1000}
              value={client.note}
              onChange={(e) => setClient({ ...client, note: e.target.value })}
            />
          </label>
          <Checkbox
            disabled={!data.canManage}
            checked={client.archived}
            onChange={(e) =>
              setClient({ ...client, archived: e.target.checked })
            }
          >
            Archiwalny
          </Checkbox>
        </div>
        {selected && (
          <>
            <strong className="mb-3 block">
              Historia zamówień ·{" "}
              {[...totals].map(([c, n]) => currency(n, c)).join(", ")}
            </strong>
            <Table<Order>
              rowKey="key"
              size="small"
              scroll={{ x: 510 }}
              dataSource={selected.orders}
              pagination={{ pageSize: 5 }}
              columns={[
                {
                  title: "Numer",
                  render: (_, o) => <OrderLink order={o} base={base} />,
                },
                { title: "Data", dataIndex: "date" },
                { title: "Kanał", dataIndex: "channel" },
                {
                  title: "Kwota",
                  render: (_, o) => currency(o.gross, o.currency),
                },
              ]}
            />
          </>
        )}
        {warning}
      </Modal>
    );
  }
  if (d.kind === "document") {
    const r = d.doc;
    const details = [
      (demo ? "DEMO · " : "") + (r.original ? "Korekta " : "Faktura ") + r.id,
      "Data " + day(r.created),
      "Zamówienie " + r.number,
      r.original && "Do faktury " + r.original,
      "Sprzedawca\n" + r.seller,
      "Nabywca\n" + r.buyer,
      r.lines,
      r.note && "Powód korekty · " + r.note,
      "Netto " +
        currency(r.gross - r.tax, r.currency) +
        " · VAT " +
        currency(r.tax, r.currency) +
        " · Brutto " +
        currency(r.gross, r.currency),
      r.due && "Termin płatności " + r.due,
    ]
      .filter(Boolean)
      .join("\n\n");
    function print() {
      const w = window.open("", "_blank");
      if (!w) return;
      w.document.title = r.id;
      for (const line of details.split("\n")) {
        const p = w.document.createElement("p");
        p.textContent = line;
        w.document.body.append(p);
      }
      w.print();
    }
    return (
      <Modal
        {...common}
        title="Podgląd dokumentu"
        footer={
          <Button icon={<PrinterOutlined aria-hidden />} onClick={print}>
            Drukuj / PDF
          </Button>
        }
      >
        <div className="whitespace-pre-wrap break-words py-3">{details}</div>
      </Modal>
    );
  }
  if (d.kind === "correct")
    return (
      <Modal
        {...common}
        title={"Korekta do " + d.doc.id}
        okText="Zapisz korektę"
        okButtonProps={{ disabled: gross === null || tax === null }}
        onOk={() =>
          save({
            action: "correct",
            id: d.doc.id,
            note,
            gross: gross!,
            tax: tax!,
          })
        }
      >
        <div className="flex flex-col gap-3 py-4">
          <Money
            label={"Zmniejszenie brutto (" + d.doc.currency + ")"}
            value={gross}
            onChange={setGross}
          />
          <Money label="W tym VAT" value={tax} onChange={setTax} />
          {reason}
          {warning}
        </div>
      </Modal>
    );
  if (current) {
    const locked =
      !data.canManage || ["Odrzucony", "Zamknięty"].includes(current.stage);
    return (
      <Modal
        {...common}
        title={current.kind + " · " + current.id}
        okText="Zapisz zmiany"
        okButtonProps={{ disabled: locked }}
        onOk={() =>
          save({
            action: "progress",
            id: current.id,
            stage,
            note,
            tracking,
            refund,
          })
        }
      >
        <div className="flex flex-col gap-3 py-4">
          <strong>
            {current.number} · {current.customer} ·{" "}
            {currency(current.gross, current.currency)}
          </strong>
          {current.items.map((l) => (
            <div key={l.key}>
              {l.qty} × {l.name}
            </div>
          ))}
          <div>Powód · {current.note}</div>
          {locked ? (
            <span>
              {current.stage} · {current.tracking}{" "}
              {current.refund && " · Rozliczono"}
            </span>
          ) : (
            <>
              <Select
                aria-label="Status zgłoszenia"
                value={stage}
                onChange={setStage}
                options={stages.map((value) => ({ value, label: value }))}
              />
              {shipment}
              {reason}
              <Checkbox
                checked={refund}
                disabled={
                  current.refund ||
                  !current.gross ||
                  !["Zaakceptowany", "Zamknięty"].includes(stage)
                }
                onChange={(e) => setRefund(e.target.checked)}
              >
                Potwierdzam rozliczenie poza SellNexo
              </Checkbox>
            </>
          )}
          <strong>Historia zgłoszenia</strong>
          {current.history.map((h, i) => (
            <div key={i}>
              {day(h.at)} · {h.stage} {h.note}
            </div>
          ))}
          {warning}
        </div>
      </Modal>
    );
  }
  const invoice = d.kind === "invoice";
  const prior = data.zwroty.filter(
    (r) => r.order === key && r.stage !== "Odrzucony",
  );
  const available =
    order?.items.map((l) => ({
      ...l,
      qty:
        l.qty -
        prior
          .flatMap((r) => r.items)
          .filter((x) => x.key === l.key)
          .reduce((a, x) => a + x.qty, 0),
    })) ?? [];
  const items = available
    .map((l) => ({ key: l.key, qty: counts[l.key] || 0 }))
    .filter((l) => l.qty > 0);
  const issued = new Set(data.faktury.map((r) => r.order));
  return (
    <Modal
      {...common}
      title={
        d.kind === "invoice" && d.queue
          ? "Nowa faktura · pozostało " + d.queue.length
          : invoice
            ? "Nowa faktura"
            : "Nowe zgłoszenie"
      }
      okText={invoice ? "Zapisz fakturę" : "Zapisz zgłoszenie"}
      okButtonProps={{
        disabled:
          !order || (invoice ? tax === null : !items.length || gross === null),
      }}
      onOk={() =>
        order &&
        save(
          invoice
            ? {
                action: "invoice",
                order: order.key,
                expectedGross: order.gross,
                currency: order.currency,
                buyer,
                seller,
                series,
                lines,
                tax: tax!,
                due,
              }
            : {
                action: "return",
                order: order.key,
                expectedGross: order.gross,
                currency: order.currency,
                items,
                gross: gross!,
                note,
                tracking,
                kind,
              },
        )
      }
    >
      <div className="flex flex-col gap-3 py-4">
        <Select
          aria-label="Zamówienie"
          disabled={!!first}
          showSearch
          optionFilterProp="label"
          options={orderOptions.filter((o) => !invoice || !issued.has(o.value))}
          placeholder="Wybierz zamówienie"
          notFoundContent="Brak dostępnych zamówień"
          value={key}
          onChange={(value) => {
            const o = orders.find((x) => x.key === value)!;
            select(value);
            setCounts({});
            setBuyer(
              [o.customer, o.address, o.taxId].filter(Boolean).join("\n"),
            );
            setTax(o.tax);
            setGross(null);
            setLines(invoiceLines(o));
          }}
        />
        {order && (
          <strong>
            {order.number} · {order.customer} ·{" "}
            {currency(order.gross, order.currency)}
          </strong>
        )}
        {invoice ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Seria
                <Input
                  maxLength={12}
                  value={series}
                  onChange={(e) => setSeries(e.target.value)}
                />
              </label>
              <label>
                Termin płatności
                <DatePicker
                  format="DD.MM.YYYY"
                  className="w-full"
                  onChange={(date) => setDue(date?.format("YYYY-MM-DD") || "")}
                />
              </label>
              <label>
                Sprzedawca
                <Input.TextArea
                  rows={3}
                  placeholder="Nazwa, adres, NIP"
                  value={seller}
                  onChange={(e) => setSeller(e.target.value)}
                />
              </label>
              <label>
                Nabywca
                <Input.TextArea
                  rows={3}
                  value={buyer}
                  onChange={(e) => setBuyer(e.target.value)}
                />
              </label>
            </div>
            <label>
              Pozycje i ceny
              <Input.TextArea
                value={lines}
                rows={4}
                onChange={(e) => setLines(e.target.value)}
              />
            </label>
            <Money
              label="VAT w kwocie zamówienia"
              value={tax}
              onChange={setTax}
            />
            <Alert
              type="info"
              message="Sprawdź dane i ceny przed zapisem. Dokument pozostanie w SellNexo, bez wysyłki do KSeF."
            />
          </>
        ) : (
          <>
            <Select
              aria-label="Typ zgłoszenia"
              options={["Zwrot", "Reklamacja", "Wymiana"].map((value) => ({
                value,
                label: value,
              }))}
              value={kind}
              onChange={setKind}
            />
            {available.map((l) => (
              <div
                key={l.key}
                className="flex items-center justify-between gap-2"
              >
                <span>
                  {l.name} · dostępne {l.qty}
                </span>
                <InputNumber
                  aria-label="Zwracane sztuki"
                  precision={0}
                  min={0}
                  max={l.qty}
                  value={counts[l.key] || 0}
                  onChange={(n) => setCounts({ ...counts, [l.key]: n ?? 0 })}
                />
              </div>
            ))}
            <Money
              label={"Kwota do rozliczenia " + (order?.currency ?? "")}
              value={gross}
              onChange={setGross}
            />
            {shipment}
            {reason}
          </>
        )}
        {warning}
      </div>
    </Modal>
  );
}
