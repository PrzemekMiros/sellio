import { useState, useMemo } from "react";
import {
  Alert,
  Button,
  DatePicker,
  Input,
  Modal,
  Popconfirm,
  Select,
  Table,
  Tabs,
  Tag,
} from "antd";
import {
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  PlusOutlined,
  PrinterOutlined,
} from "@ant-design/icons";
import type { Order } from "../../lib/order-office";
import { fields, type Template, type Field } from "../../lib/order-tools";
import { generate, report } from "../../lib/order-output";
import { dialogProps, type ToolProps } from "./tool-props";

const layouts = {
  cards: "Karty zamówień",
  rows: "Tabela zamówień",
  products: "Suma produktów",
};
const blank: Template = {
  id: "",
  name: "",
  format: "print",
  layout: "rows",
  columns: ["number", "customer", "products"],
  footer: "",
};
export default function OrderPrints({
  state,
  orders,
  tools,
  busy,
  error,
  save,
  clear,
  selection,
}: ToolProps) {
  const [active, go] = useState("report");
  const [template, pick] = useState("");
  const [query, search] = useState("");
  const [status, filter] = useState<string>();
  const [dates, range] = useState<string[]>([]);
  const [picked, choose] = useState<string[]>();
  const keys = useMemo(
    () => picked ?? Array.from(selection ?? []),
    [picked, selection],
  );
  const [edit, set] = useState<Template>();
  const [preview, show] = useState(false);
  const [blocked, block] = useState(false);
  const can = state.canManage && !busy;
  const t =
    tools.templates.find((x) => x.id === template) ?? tools.templates[0];
  const filtered = useMemo(
    () =>
      orders.filter(
        (o) =>
          (!status || state.assigned[o.key] === status) &&
          (!dates[0] || o.date >= dates[0]) &&
          (!dates[1] || o.date <= dates[1]) &&
          [o.number, o.customer, o.channel, o.email]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [orders, query, dates, status, state.assigned],
  );
  const selected = useMemo(() => {
    const ids = new Set(keys);
    return filtered.filter((o) => ids.has(o.key));
  }, [filtered, keys]);
  const result = useMemo(
    () => (preview && t ? report(t, selected, state, tools) : null),
    [preview, t, selected, state, tools],
  );
  const patch = (part: Partial<Template>) => edit && set({ ...edit, ...part });
  return (
    <>
      <Tabs
        activeKey={active}
        onChange={go}
        items={[
          { key: "report", label: "Generowanie" },
          { key: "templates", label: "Szablony" },
        ]}
      />
      {active === "report" ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Select
              aria-label="Szablon"
              className="w-full sm:w-80"
              placeholder="Wybierz szablon"
              value={t?.id}
              onChange={pick}
              options={tools.templates.map((x) => ({
                value: x.id,
                label: (x.format === "csv" ? "CSV" : "PDF") + " · " + x.name,
              }))}
            />
            <Button
              onClick={() => choose(filtered.map((o) => o.key))}
              disabled={!filtered.length}
            >
              Zaznacz wyniki ({filtered.length})
            </Button>
            <Button disabled={!keys.length} onClick={() => choose([])}>
              Wyczyść wybór
            </Button>
            <Button
              className="ml-auto"
              type="primary"
              icon={
                t?.format === "csv" ? (
                  <DownloadOutlined aria-hidden />
                ) : (
                  <PrinterOutlined aria-hidden />
                )
              }
              disabled={!t || !selected.length || busy}
              onClick={() => {
                block(false);
                show(true);
              }}
            >
              Podgląd ({selected.length})
            </Button>
          </div>
          <div className="mb-4 flex flex-wrap gap-3">
            <Input
              className="sm:!w-64"
              allowClear
              placeholder="Numer, klient lub kanał"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <Select
              aria-label="Status"
              className="w-full sm:w-52"
              allowClear
              placeholder="Wszystkie statusy"
              value={status}
              options={state.statusy.map((s) => ({
                value: s.id,
                label: s.name,
              }))}
              onChange={filter}
            />
            <DatePicker.RangePicker
              className="max-w-full"
              format="DD.MM.YYYY"
              onChange={(d) =>
                range(d?.map((x) => x?.format("YYYY-MM-DD") || "") ?? [])
              }
            />
          </div>
          <Table<Order>
            rowKey="key"
            size="small"
            tableLayout="fixed"
            scroll={{ x: 900 }}
            dataSource={filtered}
            pagination={{
              pageSize: tools.prefs.pageSize,
              showSizeChanger: false,
            }}
            locale={{
              emptyText: busy ? "Wczytywanie zamówień…" : "Brak zamówień",
            }}
            rowSelection={{
              preserveSelectedRowKeys: true,
              selectedRowKeys: keys,
              onChange: (v) => choose(v.map(String)),
            }}
            columns={[
              { title: "Numer", dataIndex: "number" },
              { title: "Data", dataIndex: "date" },
              { title: "Klient", dataIndex: "customer" },
              { title: "Kanał", dataIndex: "channel" },
              { title: "Wysyłka", dataIndex: "shipping" },
              {
                title: "Brutto",
                align: "right",
                render: (_, o) =>
                  o.gross < 0
                    ? "—"
                    : (o.gross / 100).toFixed(2) + " " + o.currency,
              },
            ]}
          />
        </>
      ) : (
        <>
          <Button
            type="primary"
            className="mb-4"
            disabled={!can}
            icon={<PlusOutlined aria-hidden />}
            onClick={() => {
              clear();
              set(blank);
            }}
          >
            Dodaj szablon
          </Button>
          <Table<Template>
            rowKey="id"
            tableLayout="fixed"
            scroll={{ x: 800 }}
            dataSource={tools.templates}
            size="small"
            columns={[
              { title: "Szablon", dataIndex: "name" },
              {
                title: "Format",
                width: 100,
                render: (_, x) => (
                  <Tag color={x.format === "print" ? "blue" : "green"}>
                    {x.format === "print" ? "PDF" : "CSV"}
                  </Tag>
                ),
              },
              { title: "Układ", render: (_, x) => layouts[x.layout] },
              {
                title: "Akcje",
                width: 265,
                render: (_, x) => (
                  <div className="flex gap-1">
                    <Button
                      size="small"
                      onClick={() => {
                        pick(x.id);
                        go("report");
                      }}
                    >
                      Użyj
                    </Button>
                    <Button
                      size="small"
                      disabled={!can}
                      onClick={() => {
                        clear();
                        set(x);
                      }}
                    >
                      Edytuj
                    </Button>
                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      aria-label="Kopiuj szablon"
                      disabled={!can}
                      onClick={() => {
                        clear();
                        set({
                          ...x,
                          id: "",
                          name: (x.name + " (kopia)").slice(0, 80),
                        });
                      }}
                    />
                    <Popconfirm
                      title="Usunąć szablon?"
                      onConfirm={() =>
                        save({
                          action: "removeTool",
                          kind: "templates",
                          id: x.id,
                        })
                      }
                    >
                      <Button
                        size="small"
                        disabled={!can}
                        danger
                        aria-label="Usuń szablon"
                        icon={<DeleteOutlined />}
                      />
                    </Popconfirm>
                  </div>
                ),
              },
            ]}
          />
        </>
      )}
      {edit && (
        <Modal
          {...dialogProps}
          title={edit.id ? "Edytuj szablon" : "Nowy szablon"}
          okText="Zapisz szablon"
          confirmLoading={busy}
          onCancel={() => {
            if (!busy) {
              clear();
              set(undefined);
            }
          }}
          onOk={async () => {
            if (await save({ action: "template", template: edit }))
              set(undefined);
          }}
        >
          <div className="flex flex-col gap-3 py-3">
            <label>
              Nazwa szablonu
              <Input
                value={edit.name}
                maxLength={80}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              Format
              <Select
                className="w-full"
                value={edit.format}
                options={[
                  { value: "print", label: "Wydruk / PDF" },
                  { value: "csv", label: "CSV" },
                ]}
                onChange={(format) =>
                  patch({
                    format,
                    layout:
                      format === "csv" && edit.layout === "cards"
                        ? "rows"
                        : edit.layout,
                  })
                }
              />
            </label>
            <label>
              Układ
              <Select
                className="w-full"
                value={edit.layout}
                options={Object.entries(layouts)
                  .filter(([k]) => k !== "cards" || edit.format === "print")
                  .map(([value, label]) => ({ value, label }))}
                onChange={(layout) => patch({ layout })}
              />
            </label>
            {edit.layout !== "products" && (
              <label>
                Kolumny w kolejności wyboru
                <Select<Field[]>
                  mode="multiple"
                  className="w-full"
                  value={edit.columns}
                  optionFilterProp="label"
                  options={Object.entries(fields).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                  onChange={(columns) => patch({ columns })}
                />
              </label>
            )}
            {edit.format === "print" && (
              <label>
                Stopka wydruku
                <Input.TextArea
                  value={edit.footer}
                  maxLength={500}
                  onChange={(e) => patch({ footer: e.target.value })}
                />
              </label>
            )}
            {error && <Alert type="error" message={error} />}
          </div>
        </Modal>
      )}
      {preview && t && result && (
        <Modal
          {...dialogProps}
          width={980}
          title={t.name + " · " + selected.length}
          cancelText="Zamknij"
          okText={t.format === "csv" ? "Pobierz CSV" : "Drukuj / PDF"}
          onCancel={() => show(false)}
          onOk={() => block(!generate(t, tools, result))}
        >
          {blocked && (
            <Alert
              type="warning"
              message="Przeglądarka zablokowała okno wydruku."
            />
          )}
          {t.format === "print" && <p>{tools.prefs.company}</p>}
          <Table
            rowKey="id"
            size="small"
            scroll={{ x: "max-content" }}
            dataSource={result.rows
              .slice(0, 50)
              .map((cells, id) => ({ cells, id }))}
            columns={result.header.map((title, i) => ({
              title,
              key: i,
              render: (_, r) => (
                <span className="whitespace-pre-line">{r.cells[i]}</span>
              ),
            }))}
          />
          {result.rows.length > 50 && (
            <p>
              Podgląd obejmuje pierwszych 50 wierszy. Plik obejmie wszystkie
              wybrane pozycje.
            </p>
          )}
          {t.format === "print" && <p>{t.footer || tools.prefs.footer}</p>}
        </Modal>
      )}
    </>
  );
}
