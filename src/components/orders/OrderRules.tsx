import { useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Input,
  InputNumber,
  Modal,
  Drawer,
  Popconfirm,
  Select,
  Switch,
  Table,
  Tabs,
  Tag,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import SlackRuleChannel from "../SlackRuleChannel";
import { events, matchesRule, type Rule } from "../../lib/order-tools";
import type { Order } from "../../lib/order-office";
import { dialogProps, type ToolProps } from "./tool-props";

const blank: Rule = {
  id: "",
  name: "",
  group: "",
  enabled: true,
  event: "status",
  provider: "",
  status: "",
  min: 0,
  currency: "PLN",
  product: "",
  shipping: "",
  paid: false,
  target: "",
  tag: "",
  stop: true,
};
const channels = [
  ["", "Wszystkie kanały"],
  ["woocommerce", "WooCommerce"],
  ["prestashop", "PrestaShop"],
  ["allegro", "Allegro"],
].map(([value, label]) => ({ label, value }));
export default function OrderRules({
  tools,
  state,
  orders,
  save,
  busy,
  error,
  clear,
  selection,
}: ToolProps) {
  const [edit, set] = useState<Rule>();
  const [preview, show] = useState<Rule>();
  const [q, search] = useState("");
  const [checked, choose] = useState<string[]>([]);
  const [tab, go] = useState("rules");
  const can = state.canManage && !busy;
  const labels = state.statusy.map((s) => ({ value: s.id, label: s.name }));
  const name = (id: string) => labels.find((l) => l.value === id)?.label;
  const patch = (part: Partial<Rule>) => edit && set({ ...edit, ...part });
  const matching = preview
    ? orders.filter(
        (o) =>
          (!selection || selection.has(o.key)) &&
          matchesRule(preview, o, state.assigned[o.key] || ""),
      )
    : [];
  async function commit(c: Parameters<typeof save>[0]) {
    if (await save(c)) {
      set(undefined);
      show(undefined);
    }
  }
  const summary = (r: Rule) =>
    [name(r.target), r.tag && "#" + r.tag, r.slack && "Slack #" + r.slack.name].filter(Boolean).join(" · ");
  const conditions = (r: Rule) =>
    [
      r.provider && channels.find((x) => x.value === r.provider)?.label,
      name(r.status),
      r.product,
      r.shipping,
      r.paid && "Opłacone",
      r.min > 0 && "Od " + (r.min / 100).toFixed(2) + " " + r.currency,
    ]
      .filter(Boolean)
      .join(" · ") || "Wszystkie zamówienia";
  const filtered = tools.rules.filter((r) =>
    [r.name, r.group, conditions(r), summary(r)]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <Tabs
        activeKey={tab}
        onChange={go}
        items={[
          { key: "rules", label: "Reguły" },
          { key: "history", label: "Historia wykonań" },
        ]}
      />
      {tab === "rules" ? (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Input
              className="sm:!w-80"
              placeholder="Szukaj reguły lub grupy"
              allowClear
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <Button
              type="primary"
              icon={<PlusOutlined aria-hidden />}
              disabled={!can}
              onClick={() => {
                clear();
                set(blank);
              }}
            >
              Dodaj regułę
            </Button>
          </div>
          <Table<Rule>
            rowKey="id"
            tableLayout="fixed"
            size="small"
            scroll={{ x: 1140 }}
            dataSource={filtered}
            pagination={{ pageSize: 15, hideOnSinglePage: true }}
            locale={{
              emptyText: busy
                ? "Wczytywanie reguł…"
                : q
                  ? "Brak wyników"
                  : "Dodaj pierwszą regułę, aby automatycznie przypisywać statusy i tagi.",
            }}
            columns={[
              {
                title: "Aktywna",
                width: 90,
                render: (_, r) => (
                  <Switch
                    aria-label={"Aktywność " + r.name}
                    disabled={!can}
                    checked={r.enabled}
                    onChange={(enabled) =>
                      save({ action: "rule", rule: { ...r, enabled } })
                    }
                  />
                ),
              },
              {
                title: "Reguła",
                render: (_, r) => (
                  <>
                    <strong>{r.name}</strong>
                    <div>{r.group}</div>
                  </>
                ),
              },
              { title: "Zdarzenie", render: (_, r) => events[r.event] },
              { title: "Warunki", render: (_, r) => conditions(r) },
              { title: "Działanie", render: (_, r) => summary(r) },
              {
                title: "Akcje",
                width: 342,
                render: (_, r) => (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="small"
                      onClick={() => {
                        clear();
                        choose([]);
                        show(r);
                      }}
                    >
                      Testuj
                    </Button>
                    <Button
                      size="small"
                      disabled={!can}
                      onClick={() => {
                        clear();
                        set(r);
                      }}
                    >
                      Edytuj
                    </Button>
                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      aria-label="Kopiuj regułę"
                      disabled={!can}
                      onClick={() => {
                        clear();
                        set({
                          ...r,
                          id: "",
                          name: (r.name + " (kopia)").slice(0, 80),
                          enabled: false,
                        });
                      }}
                    />
                    {[-1, 1].map((direction) => (
                      <Button
                        size="small"
                        key={direction}
                        disabled={
                          !can ||
                          !!q ||
                          !tools.rules[tools.rules.indexOf(r) + direction]
                        }
                        icon={
                          direction < 0 ? (
                            <ArrowUpOutlined />
                          ) : (
                            <ArrowDownOutlined />
                          )
                        }
                        aria-label={
                          direction < 0 ? "Przenieś wyżej" : "Przenieś niżej"
                        }
                        onClick={() =>
                          save({ action: "moveRule", direction, id: r.id })
                        }
                      />
                    ))}
                    <Popconfirm
                      title="Usunąć regułę?"
                      onConfirm={() =>
                        save({ action: "removeTool", kind: "rules", id: r.id })
                      }
                    >
                      <Button
                        size="small"
                        aria-label="Usuń regułę"
                        icon={<DeleteOutlined />}
                        disabled={!can}
                        danger
                      />
                    </Popconfirm>
                  </div>
                ),
              },
            ]}
          />
        </>
      ) : (
        <Table
          size="small"
          rowKey="id"
          scroll={{ x: 720 }}
          dataSource={tools.runs}
          locale={{ emptyText: "Nie wykonano jeszcze żadnej reguły." }}
          columns={[
            {
              title: "Data",
              render: (_, r) => new Date(r.date).toLocaleString("pl-PL"),
            },
            { title: "Zamówienie", dataIndex: "order" },
            { title: "Reguła", dataIndex: "rule" },
            { title: "Działanie", dataIndex: "action" },
          ]}
        />
      )}
      <Drawer
        open={!!edit}
        forceRender
        width="min(650px, 100vw)"
        rootClassName="am-conversations-overlay"
        motion={{ motionName: 'am-drawer-slide', motionAppear: true, motionEnter: true, motionLeave: true, motionDeadline: 450 }}
        title={edit?.id ? 'Edytuj regułę' : 'Nowa reguła'}
        maskClosable={false}
        onClose={() => { if (!busy) { clear(); set(undefined); } }}
        footer={<div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={() => { clear(); set(undefined); }}>Anuluj</Button>
          <Button type="primary" loading={busy} disabled={!edit || !can} onClick={() => edit && commit({ action: 'rule', rule: edit })}>Zapisz regułę</Button>
        </div>}
      >
        {edit && (
          <div className="grid gap-3 py-2 sm:grid-cols-2">
            <label>
              Nazwa reguły
              <Input
                maxLength={80}
                value={edit.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              Grupa
              <Input
                value={edit.group}
                onChange={(e) => patch({ group: e.target.value })}
              />
            </label>
            <label className="sm:col-span-2">
              Zdarzenie
              <Select
                className="w-full"
                value={edit.event}
                options={Object.entries(events).map(([value, label]) => ({
                  value,
                  label,
                }))}
                onChange={(event) => patch({ event })}
              />
            </label>
            <strong className="sm:col-span-2">
              Warunki · wszystkie muszą być spełnione
            </strong>
            <label>
              Kanał
              <Select
                className="w-full"
                options={channels}
                value={edit.provider}
                onChange={(provider) => patch({ provider })}
              />
            </label>
            <label>
              Status SellNexo
              <Select
                className="w-full"
                options={[{ value: "", label: "Dowolny" }, ...labels]}
                value={edit.status}
                onChange={(status) => patch({ status })}
              />
            </label>
            <label>
              Produkt lub SKU zawiera
              <Input
                value={edit.product}
                onChange={(e) => patch({ product: e.target.value })}
              />
            </label>
            <label>
              Metoda dostawy zawiera
              <Input
                value={edit.shipping}
                onChange={(e) => patch({ shipping: e.target.value })}
              />
            </label>
            <label>
              Minimalna kwota brutto
              <InputNumber
                className="!w-full"
                min={0}
                precision={2}
                value={edit.min / 100}
                onChange={(n) => patch({ min: Math.round((n ?? 0) * 100) })}
              />
            </label>
            <label>
              Waluta progu
              <Input
                maxLength={3}
                value={edit.currency}
                onChange={(e) =>
                  patch({ currency: e.target.value.toUpperCase() })
                }
              />
            </label>
            <Checkbox
              checked={edit.paid}
              onChange={(e) => patch({ paid: e.target.checked })}
            >
              Tylko opłacone
            </Checkbox>
            <strong className="sm:col-span-2">Działania</strong>
            <label>
              Zmień status na
              <Select
                className="w-full"
                options={[{ value: "", label: "Bez zmiany" }, ...labels]}
                value={edit.target}
                onChange={(target) => patch({ target })}
              />
            </label>
            <label>
              Dodaj tag
              <Input
                maxLength={40}
                value={edit.tag}
                onChange={(e) => patch({ tag: e.target.value })}
              />
            </label>
            <div className="sm:col-span-2 min-w-0">
              <SlackRuleChannel value={edit.slack} onChange={(slack) => patch({ slack })} />
            </div>
            <Checkbox
              checked={edit.stop}
              onChange={(e) => patch({ stop: e.target.checked })}
            >
              Zatrzymaj kolejne reguły
            </Checkbox>
            <Checkbox
              checked={edit.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
            >
              Aktywna
            </Checkbox>
            {error && (
              <Alert className="sm:col-span-2" type="error" message={error} />
            )}
          </div>


        )}
      </Drawer>
      {preview && (
        <Modal
          {...dialogProps}
          title={"Test reguły · " + preview.name}
          okText={"Uruchom dla zaznaczonych (" + checked.length + ")"}
          okButtonProps={{
            disabled:
              !can ||
              !preview.enabled ||
              !checked.length ||
              checked.length > 100,
          }}
          confirmLoading={busy}
          onCancel={() => {
            if (!busy) {
              clear();
              show(undefined);
            }
          }}
          onOk={() =>
            commit({ action: "execute", id: preview.id, orders: checked })
          }
        >
          <div className="my-3 flex flex-wrap gap-2">
            <Tag color="blue">Pasujące zamówienia · {matching.length}</Tag>
            {summary(preview)}
          </div>
          <p>
            Podgląd nie zmienia zamówień. Ręczne wykonanie zastosuje tę regułę
            do maksymalnie 100 zaznaczonych zamówień.
          </p>
          <Table<Order>
            rowKey="key"
            size="small"
            scroll={{ x: 520 }}
            pagination={{ pageSize: 10 }}
            dataSource={matching}
            rowSelection={{
              selectedRowKeys: checked,
              onChange: (keys) => choose(keys.map(String)),
            }}
            columns={[
              { title: "Numer", dataIndex: "number" },
              { title: "Klient", dataIndex: "customer" },
              { title: "Kanał", dataIndex: "channel" },
              {
                title: "Status",
                render: (_, o) => name(state.assigned[o.key]) || "—",
              },
            ]}
          />
          {error && <Alert type="error" message={error} />}
        </Modal>
      )}
    </>
  );
}
