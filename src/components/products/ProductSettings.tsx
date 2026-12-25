import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from "antd";
import {
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import {
  kinds,
  initialSettings,
  formats,
  linked,
  type Entry,
  type Kind,
  type Settings,
} from "../../lib/product-settings";
import { useProductSettings } from "./useProductSettings";

const descriptions: Record<Kind, string> = {
  catalog:
    "Katalog określa, które magazyny, ceny, pola i tagi są dostępne przy produkcie. Domyślny katalog dotyczy produktów bez przypisania.",
  warehouse:
    "Zapisuj stan i lokalizację produktu osobno dla każdego magazynu. Przy niskim stanie zobaczysz ostrzeżenie w danych produktu.",
  price:
    "Ustalaj osobne ceny dla różnych rynków i klientów. Kwoty wpisujesz w walucie grupy, bez automatycznego przeliczania.",
  field:
    "Rozszerz dane produktu o własne informacje, np. termin ważności, kod dostawcy lub materiał.",
  tag: "Oznaczaj produkty etykietami, np. „Nowość”, „Sezonowe” lub „Do weryfikacji”.",
};
const allKinds = Object.keys(kinds) as Kind[];
const option = (e: Entry) => ({ label: e.name, value: e.id });
const catalogSummary = "Wszystkie aktywne ustawienia";

function summary(row: Entry, entries: Entry[]) {
  switch (row.kind) {
    case "catalog":
      return row.links
        ? entries
            .filter((e) => linked(row, e))
            .map((e) => e.name)
            .join(", ") || "Bez przypisanych ustawień"
        : catalogSummary;
    case "price":
      return row.currency;
    case "warehouse":
      return [row.address, "Próg niskiego stanu: " + row.threshold + " szt."]
        .filter(Boolean)
        .join(" · ");
    case "field":
      return [
        formats[row.format!],
        row.required ? "Wymagane" : "Opcjonalne",
        row.options?.join(", "),
      ]
        .filter(Boolean)
        .join(" · ");
    case "tag":
      return <Tag color="blue">{row.name}</Tag>;
  }
}
function Editor({
  row,
  entries,
  busy,
  error,
  close,
  submit,
}: {
  row: Entry;
  entries: Entry[];
  busy: boolean;
  error: string;
  close: () => void;
  submit: (value: Entry) => void;
}) {
  const [form] = Form.useForm();
  const kind = row.kind;
  const editing = entries.some((e) => e.id === row.id);
  const format = Form.useWatch("format", form) ?? row.format;
  const custom = Form.useWatch("custom", form) ?? !!row.links;
  return (
    <Modal
      open
      title={(editing ? "Edytuj " : "Dodaj ") + kinds[kind][1]}
      onCancel={close}
      onOk={() => form.submit()}
      confirmLoading={busy}
      okText="Zapisz"
      cancelText="Anuluj"
      maskClosable={false}
    >
      <Form
        layout="vertical"
        disabled={busy}
        form={form}
        initialValues={{ ...row, custom: !!row.links }}
        onFinish={(values) =>
          submit({
            ...row,
            ...values,
            links: values.custom ? values.links || [] : undefined,
          })
        }
      >
        <Form.Item
          name="name"
          label="Nazwa"
          rules={[
            { required: true, whitespace: true, message: "Podaj nazwę." },
          ]}
        >
          <Input maxLength={80} autoFocus />
        </Form.Item>
        {kind === "warehouse" && (
          <>
            <Form.Item name="address" label="Adres magazynu">
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item
              name="threshold"
              label="Próg niskiego stanu (szt.)"
              rules={[{ required: true, message: "Podaj próg." }]}
            >
              <InputNumber className="w-full!" min={0} precision={0} />
            </Form.Item>
          </>
        )}
        {kind === "price" && (
          <Form.Item
            name="currency"
            label="Waluta"
            extra="Po zapisaniu grupy waluta pozostaje stała."
          >
            <Select
              showSearch
              disabled={editing}
              options={[
                "PLN",
                "EUR",
                "USD",
                "GBP",
                "CZK",
                "HUF",
                "RON",
                "SEK",
                "NOK",
                "DKK",
                "CHF",
                "UAH",
              ].map((value) => ({ value, label: value }))}
            />
          </Form.Item>
        )}
        {kind === "field" && (
          <>
            <Form.Item name="format" label="Typ pola">
              <Select
                disabled={editing}
                options={Object.entries(formats).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </Form.Item>
            {format === "choice" && (
              <Form.Item
                name="options"
                label="Dostępne wartości"
                extra="Zatwierdź każdą wartość klawiszem Enter."
                rules={[{ required: true, message: "Dodaj wartości." }]}
              >
                <Select mode="tags" tokenSeparators={[","]} />
              </Form.Item>
            )}
            <Form.Item name="required" valuePropName="checked">
              <Checkbox>Pole wymagane</Checkbox>
            </Form.Item>
          </>
        )}
        {kind === "catalog" && (
          <>
            <Form.Item
              name="custom"
              valuePropName="checked"
              extra="Domyślnie katalog korzysta ze wszystkich aktywnych ustawień, także dodanych później."
            >
              <Checkbox>Wybierz ustawienia dla tego katalogu</Checkbox>
            </Form.Item>
            {custom && (
              <Form.Item name="links" label="Dostępne ustawienia">
                <Select
                  mode="multiple"
                  optionFilterProp="label"
                  placeholder="Wybierz pozycje"
                  options={allKinds
                    .filter((k) => k !== "catalog")
                    .map((k) => ({
                      label: kinds[k][0],
                      options: entries
                        .filter((e) => e.kind === k && !e.archived)
                        .map(option),
                    }))
                    .filter((group) => group.options.length)}
                />
              </Form.Item>
            )}
          </>
        )}
        {error && <Alert showIcon type="error" message={error} />}
      </Form>
    </Modal>
  );
}

type Props = { demo: boolean; productsUrl: string };
export default function ProductSettings(props: Props) {
  return (
    <AdminAntProvider>
      <Panel {...props} />
    </AdminAntProvider>
  );
}
function Panel({ demo, productsUrl }: Props) {
  const { data, busy, error, save, reload, clearError } = useProductSettings();
  const [toast, holder] = message.useMessage();
  const [kind, setKind] = useState<Kind>("catalog");
  const [editor, setEditor] = useState<Entry>();
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const settings = data?.settings;
  const entries = settings?.entries || [];
  const locked = !data?.canManage || busy;
  const rows = entries.filter(
    (e) =>
      e.kind === kind &&
      !!e.archived === archived &&
      e.name
        .toLocaleLowerCase("pl")
        .includes(search.trim().toLocaleLowerCase("pl")),
  );
  async function persist(settings: Settings) {
    if (await save({ settings })) {
      setEditor(undefined);
      setSearch("");
      toast.success("Zapisano ustawienia produktów.");
    }
  }
  function update(row: Entry) {
    if (!settings) return;
    void persist({
      ...settings,
      entries: entries.some((e) => e.id === row.id)
        ? entries.map((e) => (e.id === row.id ? row : e))
        : [...entries, row],
    });
  }
  const edit = (row: Entry) => {
    clearError();
    setEditor(row);
  };
  return (
    <Card
      className="min-w-0 w-full"
      classNames={{ body: "min-w-0 max-sm:p-4!" }}
    >
      {holder}
      <div className="grid grid-cols-1 gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-base font-semibold">Ustawienia produktów</span>
          <div className="flex flex-wrap gap-2">
            <Button icon={<ReloadOutlined />} onClick={reload} disabled={busy}>
              Odśwież
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={locked}
              onClick={() => {
                setArchived(false);
                edit({
                  kind,
                  id: "e-" + crypto.randomUUID(),
                  name: "",
                  threshold: 0,
                  format: "text",
                  currency: "PLN",
                });
              }}
            >
              Dodaj {kinds[kind][1]}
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
          <Alert
            type="info"
            showIcon
            message="Ustawienia może zmieniać administrator lub właściciel firmy."
          />
        )}
        <Tabs
          className="min-w-0"
          activeKey={kind}
          onChange={(k) => {
            setKind(k as Kind);
            setSearch("");
            setArchived(false);
          }}
          items={allKinds.map((key) => ({ key, label: kinds[key][0] }))}
        />
        <Typography.Text type="secondary">{descriptions[kind]}</Typography.Text>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input
            allowClear
            className="max-w-md"
            prefix={<SearchOutlined />}
            aria-label="Szukaj po nazwie"
            placeholder="Szukaj po nazwie"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Checkbox
            checked={archived}
            onChange={(e) => {
              setArchived(e.target.checked);
              setSearch("");
            }}
          >
            Archiwum
          </Checkbox>
        </div>
        {error && !editor && <Alert type="error" showIcon message={error} />}
        {(!error || settings) && (
          <Table<Entry>
            className="min-w-0 wrap-anywhere"
            tableLayout="fixed"
            loading={!data}
            rowKey="id"
            dataSource={rows}
            pagination={{ hideOnSinglePage: true, defaultPageSize: 10 }}
            locale={{
              emptyText: !data ? (
                // Match the first catalog row, including its wrapped summary on narrow screens.
                <div aria-hidden="true" className="invisible grid w-[calc(50%-16px)] gap-1">
                  <strong>{initialSettings.entries[0].name}</strong>
                  <span className="h-[1lh]" />
                  <span className="lg:hidden">{catalogSummary}</span>
                </div>
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    search
                      ? "Brak pasujących wyników"
                      : archived
                        ? "Archiwum jest puste"
                        : "Brak pozycji. Dodaj " + kinds[kind][1] + "."
                  }
                />
              ),
            }}
            columns={[
              {
                title: "Nazwa",
                className: "max-lg:w-1/2 transition-none!",
                sorter: (a, b) => a.name.localeCompare(b.name, "pl"),
                render: (_, row) => (
                  <div className="grid justify-items-start gap-1">
                    <Typography.Text strong>{row.name}</Typography.Text>
                    {row.id === settings?.defaultId && (
                      <Tag color="success">Domyślny</Tag>
                    )}
                    <span className="lg:hidden">{summary(row, entries)}</span>
                  </div>
                ),
              },
              {
                title: "Szczegóły",
                className: "hidden! lg:table-cell!",
                render: (_, row) => summary(row, entries),
              },
              {
                title: "Akcje",
                className: "max-lg:w-1/2 transition-none!",
                render: (_, row) => (
                  <div className="flex flex-wrap gap-2">
                    {archived ? (
                      <Button
                        disabled={locked}
                        onClick={() => update({ ...row, archived: false })}
                      >
                        Przywróć
                      </Button>
                    ) : (
                      <>
                        <Button disabled={locked} onClick={() => edit(row)}>
                          Edytuj
                        </Button>
                        {row.id !== settings?.defaultId && (
                          <>
                            {kind === "catalog" && (
                              <Button
                                className="h-auto! max-w-full whitespace-normal! py-2!"
                                disabled={locked}
                                icon={<StarOutlined />}
                                onClick={() =>
                                  settings &&
                                  persist({ ...settings, defaultId: row.id })
                                }
                              >
                                Ustaw jako domyślny
                              </Button>
                            )}
                            <Popconfirm
                              title="Przenieść do archiwum?"
                              description="Zachowasz zapisane dane i możesz je później przywrócić."
                              okText="Archiwizuj"
                              cancelText="Anuluj"
                              onConfirm={() =>
                                update({ ...row, archived: true })
                              }
                            >
                              <Button disabled={locked}>Archiwizuj</Button>
                            </Popconfirm>
                          </>
                        )}
                      </>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Typography.Text type="secondary">
            Na liście produktów otwórz menu ••• i wybierz „Dane katalogowe”.
            Zmiany pozostają w Sellnexo.
          </Typography.Text>
          <Button type="link" href={productsUrl}>
            Przejdź do produktów →
          </Button>
        </div>
      </div>
      {editor && (
        <Editor
          row={editor}
          entries={entries}
          busy={busy}
          error={error}
          close={() => {
            if (!busy) {
              setEditor(undefined);
              clearError();
            }
          }}
          submit={update}
        />
      )}
    </Card>
  );
}
