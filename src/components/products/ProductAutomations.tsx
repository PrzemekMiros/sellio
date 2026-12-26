import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Select,
  Switch,
  Tag,
  Typography,
  message,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import { DirectoryTable } from "../allegro/DirectoryTable";
import SlackRuleChannel from "../SlackRuleChannel";
import { useProductSettings } from "./useProductSettings";
import type { Entry, Settings } from "../../lib/product-settings";
import {
  arithmetic,
  choices,
  events,
  operations,
  needsValue,
  ruleIssue,
  targets,
  type Op,
  type Rule,
  type Step,
} from "../../lib/product-automations";

const labels = {
  warehouse: "Stan",
  price: "Cena",
  field: "Pole",
  tag: "Tag",
  catalog: "Katalog",
};
const eventOptions = Object.entries(events).map(([value, label]) => ({
  value,
  label,
}));
const fresh = (entry: Entry | undefined, action: boolean): Step => ({
  target: entry?.id || "",
  op: entry ? choices(entry, action)[0] : "set",
});
const selectEntry = (entry: Entry) => ({
  value: entry.id,
  label:
    labels[entry.kind] +
    " · " +
    entry.name +
    (entry.currency ? " (" + entry.currency + ")" : ""),
});
function describe(step: Step, settings: Settings) {
  const name = (key: string) =>
    settings.entries.find((e) => e.id === key)?.name || "Niedostępna pozycja";
  return [
    name(step.target),
    operations[step.op],
    step.source && name(step.source),
    step.value,
  ]
    .filter((v) => v != null)
    .join(" · ");
}
function StepRow({
  step,
  entries,
  action,
  change,
  remove,
  index,
}: {
  step: Step;
  entries: Entry[];
  action: boolean;
  change: (step: Step) => void;
  remove: () => void;
  index: number;
}) {
  const entry = entries.find((e) => e.id === step.target);
  const numeric =
    entry &&
    (entry.kind === "price" ||
      (entry.kind === "warehouse" && step.op !== "locate") ||
      entry.format === "number");
  const label = (action ? "Działanie " : "Warunek ") + (index + 1);
  const set = (value?: string | number) => change({ ...step, value });
  const fieldLabel = label + " – wartość";
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 rounded-lg bg-[var(--list-header)] p-3">
      <div className="flex items-center gap-2">
        <Select
          aria-label={label + " – pole"}
          className="min-w-0 flex-1"
          showSearch
          optionFilterProp="label"
          placeholder="Wybierz pole"
          value={entry?.id}
          options={entries.map(selectEntry)}
          onChange={(id) =>
            change(
              fresh(
                entries.find((e) => e.id === id),
                action,
              ),
            )
          }
        />
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          aria-label={"Usuń " + label.toLowerCase()}
          onClick={remove}
        />
      </div>
      {entry && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            aria-label={label + " – operacja"}
            value={step.op}
            options={choices(entry, action).map((value) => ({
              value,
              label: operations[value],
            }))}
            onChange={(op: Op) =>
              change({
                target: step.target,
                op,
                ...(arithmetic(op) ? { source: entry.id } : {}),
              })
            }
          />
          {arithmetic(step.op) && (
            <Select
              aria-label={label + " – cena źródłowa"}
              value={step.source}
              placeholder="Cena źródłowa"
              options={entries
                .filter(
                  (e) => e.kind === "price" && e.currency === entry.currency,
                )
                .map((e) => ({ label: "Z grupy: " + e.name, value: e.id }))}
              onChange={(source) => change({ ...step, source })}
            />
          )}
          {needsValue(step.op) &&
            (numeric ? (
              <InputNumber
                aria-label={fieldLabel}
                className="w-full!"
                placeholder={
                  step.op === "multiply" ? "Mnożnik, np. 1,15" : "Wartość"
                }
                precision={
                  entry.kind === "warehouse"
                    ? 0
                    : entry.kind === "price"
                      ? step.op === "multiply"
                        ? 6
                        : 2
                      : undefined
                }
                min={entry.kind === "field" ? undefined : 0}
                decimalSeparator=","
                value={typeof step.value === "number" ? step.value : null}
                onChange={(v) => set(v ?? undefined)}
              />
            ) : entry.format === "choice" ? (
              <Select
                aria-label={fieldLabel}
                placeholder="Wybierz wartość"
                value={step.value}
                options={entry.options?.map((value) => ({
                  label: value,
                  value,
                }))}
                onChange={set}
              />
            ) : (
              <Input
                aria-label={fieldLabel}
                type={entry.format === "date" ? "date" : "text"}
                maxLength={step.op === "locate" ? 80 : 255}
                placeholder={
                  step.op === "locate" ? "Lokalizacja, np. A-01" : "Wartość"
                }
                value={step.value ?? ""}
                onChange={(e) => set(e.target.value)}
              />
            ))}
        </div>
      )}
    </div>
  );
}
function Editor({
  initial,
  settings,
  busy,
  error,
  close: onClosed,
  save,
  settingsUrl,
}: {
  initial: Rule;
  settings: Settings;
  busy: boolean;
  error: string;
  close: () => void;
  save: (rule: Rule) => void;
  settingsUrl: string;
}) {
  const [r, set] = useState(initial);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => setOpen(true));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, []);
  const close = () => { if (!busy) setOpen(false); };
  const available = targets(settings, r.catalog);
  const editing = settings.rules?.some((e) => e.id === r.id);
  const issue = ruleIssue(r, settings);
  const blocked = !!issue || !r.name.trim() || (!r.actions.length && !r.slack);
  const compound = r.actions.some(
    (a) => arithmetic(a.op) && a.target === a.source,
  );
  return (
    <Drawer
      forceRender
      rootClassName="am-conversations-overlay"
      motion={{ motionName: 'am-drawer-slide', motionAppear: true, motionEnter: true, motionLeave: true, motionDeadline: 450 }}
      open={open}
      afterOpenChange={(visible) => { if (!visible) onClosed(); }}
      width={650}
      maskClosable={false}
      title={editing ? "Edytuj automatyczną akcję" : "Dodaj automatyczną akcję"}
      onClose={close}
      footer={
        <div className="grid gap-2">
          {error && <Alert showIcon type="error" message={error} />}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2">
              <Switch
                aria-label="Aktywna"
                disabled={busy}
                checked={r.enabled}
                onChange={(enabled) => set({ ...r, enabled })}
              />
              Aktywna
            </label>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={close}>
                Anuluj
              </Button>
              <Button
                type="primary"
                loading={busy}
                disabled={blocked}
                onClick={() => save(r)}
              >
                Zapisz akcję
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <Form layout="vertical" disabled={busy} component="div">
        <Form.Item label="Nazwa akcji" required>
          <Input
            aria-label="Nazwa akcji"
            value={r.name}
            maxLength={100}
            placeholder="np. Oznacz produkty z niskim stanem"
            onChange={(e) => set({ ...r, name: e.target.value })}
          />
        </Form.Item>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item label="Katalog">
            <Select
              aria-label="Katalog"
              value={r.catalog}
              options={settings.entries
                .filter((e) => e.kind === "catalog" && !e.archived)
                .map((e) => ({ value: e.id, label: e.name }))}
              onChange={(catalog) => set({ ...r, catalog })}
            />
          </Form.Item>
          <Form.Item label="Grupa">
            <Input
              aria-label="Grupa"
              placeholder="Opcjonalnie, np. Magazyn"
              maxLength={60}
              value={r.group}
              onChange={(e) => set({ ...r, group: e.target.value })}
            />
          </Form.Item>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <div className="grid gap-2">
            <Typography.Text strong>1. Kiedy uruchomić?</Typography.Text>
            <Select
              aria-label="Zdarzenie"
              options={eventOptions}
              value={r.event}
              onChange={(event) => set({ ...r, event })}
            />
            <Typography.Text type="secondary">
              Reguły działają przy zapisie „Danych katalogowych” z menu
              produktu. Nie uruchamia ich import ani synchronizacja sklepu.
            </Typography.Text>
          </div>
          {(["conditions", "actions"] as const).map((key) => {
            const action = key === "actions";
            const rows = r[key];
            return (
              <div key={key} className="grid grid-cols-1 gap-3">
                <Typography.Text strong>
                  {action
                    ? "3. Co wykonać?"
                    : "2. Jakie warunki musi spełnić produkt?"}
                </Typography.Text>
                {!action && (
                  <Typography.Text type="secondary">
                    {rows.length
                      ? "Wszystkie warunki muszą być spełnione."
                      : "Bez warunków reguła obejmie każdy produkt w tym katalogu przy wybranym zdarzeniu."}
                  </Typography.Text>
                )}
                {rows.map((step, i) => (
                  <StepRow
                    key={i}
                    index={i}
                    step={step}
                    entries={available}
                    action={action}
                    change={(s) =>
                      set({
                        ...r,
                        [key]: rows.map((old, j) => (j === i ? s : old)),
                      })
                    }
                    remove={() =>
                      set({ ...r, [key]: rows.filter((_, j) => j !== i) })
                    }
                  />
                ))}
                <Button
                  type="dashed"
                  icon={<PlusOutlined />}
                  disabled={rows.length >= 10 || !available.length}
                  onClick={() =>
                    set({ ...r, [key]: [...rows, fresh(available[0], action)] })
                  }
                >
                  {action ? "Dodaj działanie" : "Dodaj warunek"}
                </Button>
              </div>
            );
          })}
          <SlackRuleChannel value={r.slack} onChange={(slack) => set({ ...r, slack })} />
          {compound && (
            <Alert
              showIcon
              type="warning"
              message="Każde uruchomienie przeliczy już zmienioną cenę. Wybierz inną grupę źródłową, aby liczyć zawsze od ceny bazowej."
            />
          )}
          {issue && <Alert showIcon type="warning" message={issue} />}
          <Checkbox
            checked={r.stop}
            onChange={(e) => set({ ...r, stop: e.target.checked })}
          >
            Po wykonaniu pomiń kolejne reguły
          </Checkbox>
          <Typography.Link href={settingsUrl} target="_blank" rel="noopener">
            Zarządzaj magazynami, cenami, polami i tagami ↗
          </Typography.Link>
        </div>
      </Form>
    </Drawer>
  );
}

function Panel({ demo, base }: { demo: boolean; base: string }) {
  const { data, busy, error, save, reload, clearError } = useProductSettings();
  const [editor, edit] = useState<Rule>();
  const [query, search] = useState("");
  const [status, filter] = useState("all");
  const [toast, holder] = message.useMessage();
  const settings = data?.settings;
  const rules = settings?.rules ?? [];
  const locked = !data?.canManage || busy;
  function open(rule?: Rule) {
    if (!settings) return;
    clearError();
    const catalog = settings.defaultId;
    const available = targets(settings, catalog);
    edit(
      rule ?? {
        id: crypto.randomUUID(),
        catalog,
        name: "",
        group: "",
        enabled: true,
        event: available.some((e) => e.kind === "warehouse") ? "stock" : "save",
        conditions: [],
        actions: [fresh(available[0], true)],
        stop: false,
      },
    );
  }
  async function persist(next: Rule[]) {
    if (await save({ rules: next })) {
      edit(undefined);
      toast.success("Zapisano reguły.");
    }
  }
  function update(rule: Rule) {
    return persist(
      rules.some((r) => r.id === rule.id)
        ? rules.map((r) => (r.id === rule.id ? rule : r))
        : [...rules, rule],
    );
  }
  function move(i: number, by: number) {
    const next = rules.slice();
    next.splice(i + by, 0, ...next.splice(i, 1));
    return persist(next);
  }
  const shown = rules.filter(
    (r) =>
      (status === "all" || r.enabled === (status === "enabled")) &&
      [r.name, r.group, events[r.event]]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const filtered = !!query.trim() || status !== "all";
  return (
    <Card
      className="min-w-0 w-full"
      classNames={{ body: "min-w-0 max-sm:p-4!" }}
    >
      {holder}
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Typography.Text strong className="text-base!">
              Automatyczne akcje
            </Typography.Text>
            {data && (
              <Tag>
                Aktywne: {rules.filter((r) => r.enabled).length} /{" "}
                {rules.length}
              </Tag>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} icon={<ReloadOutlined />} onClick={reload}>
              Odśwież
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={locked}
              onClick={() => open()}
            >
              Dodaj akcję
            </Button>
          </div>
        </div>
        {demo && (
          <Alert
            showIcon
            type="info"
            message="Tryb demonstracyjny. Zmiany zapisują się tylko w tej przeglądarce."
          />
        )}
        {data && !data.canManage && (
          <Alert showIcon type="info" message="Masz dostęp tylko do odczytu." />
        )}
        {error && !editor && <Alert showIcon type="error" message={error} />}
        <Typography.Text type="secondary">
          Reguły działają od góry przy zapisie w{" "}
          <Typography.Link href={base + "/produkty/lista"}>
            Lista produktów → ••• → Dane katalogowe
          </Typography.Link>
          . Tam też sprawdzisz wynik przed zapisem. Akcje zmieniają tylko dane w
          Sellnexo.
        </Typography.Text>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="w-full! sm:max-w-sm"
            prefix={<SearchOutlined />}
            allowClear
            aria-label="Szukaj reguły"
            placeholder="Szukaj nazwy, grupy lub zdarzenia"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Select
            className="w-full sm:w-48"
            aria-label="Status"
            value={status}
            onChange={filter}
            options={[
              { value: "all", label: "Wszystkie statusy" },
              { value: "enabled", label: "Aktywne" },
              { value: "paused", label: "Wstrzymane" },
            ]}
          />
          <Typography.Link
            className="sm:ms-auto"
            href={base + "/produkty/ustawienia"}
          >
            Ustawienia produktów →
          </Typography.Link>
        </div>
        <DirectoryTable<Rule>
          rowKey="id"
          minWidth={900}
          dataSource={shown}
          pagination={false}
          loading={!data && !error}
          locale={{
            emptyText: !data ? (
              " "
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  filtered
                    ? "Brak pasujących reguł"
                    : "Nie masz jeszcze automatycznych akcji."
                }
              >
                {filtered ? (
                  <Button
                    onClick={() => {
                      search("");
                      filter("all");
                    }}
                  >
                    Wyczyść filtry
                  </Button>
                ) : (
                  !locked && (
                    <Button onClick={() => open()}>
                      Utwórz pierwszą regułę
                    </Button>
                  )
                )}
              </Empty>
            ),
          }}
          columns={[
            {
              title: "Reguła",
              render: (_, r) => (
                <div className="grid gap-1">
                  <Typography.Text strong>
                    {rules.indexOf(r) + 1}. {r.name}
                  </Typography.Text>
                  <Typography.Text type="secondary">
                    {[
                      r.group,
                      settings!.entries.find((e) => e.id === r.catalog)?.name,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Typography.Text>
                  {ruleIssue(r, settings!) && (
                    <Typography.Text type="warning">
                      {ruleIssue(r, settings!)}
                    </Typography.Text>
                  )}
                </div>
              ),
            },
            {
              title: "Zdarzenie i warunki",
              render: (_, r) => (
                <div className="grid gap-1">
                  <Typography.Text>{events[r.event]}</Typography.Text>
                  {r.conditions.map((s, i) => (
                    <Typography.Text type="secondary" key={i}>
                      {describe(s, settings!)}
                    </Typography.Text>
                  ))}
                </div>
              ),
            },
            {
              title: "Działania",
              render: (_, r) => (
                <div className="grid gap-1">
                  {r.slack && <span>Slack #{r.slack.name}</span>}
                  {r.actions.map((s, i) => (
                    <span key={i}>{describe(s, settings!)}</span>
                  ))}
                  {r.stop && (
                    <Typography.Text type="secondary">
                      Pomiń kolejne reguły
                    </Typography.Text>
                  )}
                </div>
              ),
            },
            {
              title: "Aktywna",
              width: 92,
              render: (_, r) => (
                <Switch
                  aria-label={"Aktywna: " + r.name}
                  checked={r.enabled}
                  disabled={locked || !!ruleIssue(r, settings!)}
                  onChange={(enabled) => update({ ...r, enabled })}
                />
              ),
            },
            {
              title: "Akcje",
              actions: true,
              width: 240,
              render: (_, r) => {
                const i = rules.indexOf(r);
                return (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="small"
                      disabled={locked || filtered || !i}
                      title="Przenieś wyżej"
                      aria-label="Przenieś wyżej"
                      icon={<ArrowUpOutlined />}
                      onClick={() => move(i, -1)}
                    />
                    <Button
                      size="small"
                      disabled={locked || filtered || i === rules.length - 1}
                      title="Przenieś niżej"
                      aria-label="Przenieś niżej"
                      icon={<ArrowDownOutlined />}
                      onClick={() => move(i, 1)}
                    />
                    <Button
                      size="small"
                      disabled={locked}
                      onClick={() => open(r)}
                    >
                      Edytuj
                    </Button>
                    <Button
                      size="small"
                      disabled={locked}
                      title="Duplikuj"
                      aria-label="Duplikuj"
                      icon={<CopyOutlined />}
                      onClick={() =>
                        open({
                          ...r,
                          id: crypto.randomUUID(),
                          name: r.name.slice(0, 92) + " (kopia)",
                          enabled: false,
                        })
                      }
                    />
                    <Popconfirm
                      title={"Usunąć regułę „" + r.name + "”?"}
                      okText="Usuń"
                      cancelText="Anuluj"
                      onConfirm={() => persist(rules.filter((x) => x !== r))}
                    >
                      <Button
                        size="small"
                        danger
                        disabled={locked}
                        aria-label="Usuń"
                        title="Usuń"
                        icon={<DeleteOutlined />}
                      />
                    </Popconfirm>
                  </div>
                );
              },
            },
          ]}
        />
      </div>
      {editor && settings && (
        <Editor
          initial={editor}
          busy={busy}
          settings={settings}
          settingsUrl={base + "/produkty/ustawienia"}
          error={error}
          close={() => {
            if (!busy) {
              clearError();
              edit(undefined);
            }
          }}
          save={update}
        />
      )}
    </Card>
  );
}
export default function ProductAutomations(props: {
  demo: boolean;
  base: string;
}) {
  return (
    <AdminAntProvider>
      <Panel {...props} />
    </AdminAntProvider>
  );
}
