import { useState } from "react";
import {
  Alert,
  Button,
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  Tag,
  Typography,
  message,
} from "antd";
import {
  linked,
  simulate,
  type Entry,
  type Snapshot,
  type Values,
} from "../../lib/product-settings";
import { ruleIssue } from "../../lib/product-automations";
import type { CatalogProduct } from "../../lib/products-table-store";
import { useProductSettings } from "./useProductSettings";

export default function ProductCatalogModal({
  product,
  close,
}: {
  product: CatalogProduct;
  close: () => void;
}) {
  const params = new URLSearchParams({
    store: product.__sellioConnection.store_id,
    product: String(product.id),
  });
  const { data, busy, error, save, reload } = useProductSettings("?" + params);
  const [toast, holder] = message.useMessage();
  const [open, setOpen] = useState(true);
  const [selection, selectCatalog] = useState<string>();
  const catalogId = selection ?? data?.values?.catalog ?? data?.settings.defaultId;
  const catalog = data?.settings.entries.find(
    (entry) => entry.kind === "catalog" && entry.id === catalogId && !entry.archived,
  );
  const cancel = () => {
    if (!busy) setOpen(false);
  };
  return (
    <Modal
      open={open}
      centered
      width={720}
      title="Dane katalogowe"
      maskClosable={false}
      closable={!busy}
      keyboard={!busy}
      onCancel={cancel}
      afterClose={close}
      classNames={{
        content: "flex max-h-[calc(100dvh-3rem)] flex-col max-sm:p-0!",
        header: "shrink-0",
        body: "min-h-0 overflow-y-auto",
        footer: "shrink-0",
      }}
      footer={
        <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
          <Button disabled={busy} onClick={cancel}>
            {data?.canManage ? "Anuluj" : "Zamknij"}
          </Button>
          {data?.canManage && (
            <Button type="primary" htmlType="submit" form="product-catalog-form"
              disabled={!catalog || busy} loading={busy}>
              Zapisz dane katalogowe
            </Button>
          )}
        </div>
      }
      loading={!data && !error}
    >
      {holder}
      <div className="grid grid-cols-1 gap-4">
        <Typography.Text strong>{product.name}</Typography.Text>
        <Typography.Text type="secondary">
          Dane wewnętrzne Sellnexo. Zapis nie zmienia cen ani stanów w
          połączonym sklepie.
        </Typography.Text>
        {error && (
          <Alert
            showIcon
            type="error"
            message={error}
            action={<Button onClick={() => { selectCatalog(undefined); reload(); }}>Odśwież</Button>}
          />
        )}
        {data && (
          <CatalogForm
            key={data.itemVersion}
            snapshot={data}
            catalog={catalog}
            setCatalogId={selectCatalog}
            busy={busy}
            submit={async (values, manual) => {
              if (await save({ values, manual }))
                toast.success("Zapisano dane katalogowe.");
            }}
          />
        )}
        {!!data?.values?.runs?.length && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">
              Historia automatycznych akcji
            </summary>
            {data.values.runs.map((run, i) => (
              <p key={i} className="my-2 wrap-anywhere">
                {new Date(run.at).toLocaleString("pl-PL")} ·{" "}
                {run.names.join(", ")}
              </p>
            ))}
          </details>
        )}
      </div>
    </Modal>
  );
}

const option = (e: Entry) => ({ label: e.name, value: e.id });
function CatalogForm({
  snapshot,
  catalog,
  setCatalogId,
  busy,
  submit,
}: {
  snapshot: Snapshot;
  catalog?: Entry;
  setCatalogId: (id: string) => void;
  busy: boolean;
  submit: (value: Values, manual?: string) => void;
}) {
  const { values, settings, canManage } = snapshot;
  const catalogs = settings.entries.filter(
    (e) => e.kind === "catalog" && !e.archived,
  );
  const catalogId = catalog?.id ?? values?.catalog ?? settings.defaultId;
  const [form] = Form.useForm();
  const entries = catalog
    ? settings.entries.filter((e) => linked(catalog, e))
    : [];
  const list = (kind: Entry["kind"]) => entries.filter((e) => e.kind === kind);
  const tags = list("tag");
  const [manual, setManual] = useState<string>();
  const [preview, setPreview] = useState<{
    error?: boolean;
    text: string;
    changes?: string[];
  }>();
  const active = (settings.rules || []).filter(
    (rule) =>
      rule.enabled && rule.catalog === catalogId && !ruleIssue(rule, settings),
  );
  const manualRules = active.filter((r) => r.event === "manual");
  function prepare(input: Values) {
    return {
      ...input,
      tags: (input.tags || []).filter((id) => tags.some((e) => e.id === id)),
    };
  }
  function test() {
    try {
      const {
        submitted,
        values: result,
        names,
      } = simulate(settings, prepare(form.getFieldsValue()), values, manual);
      const changes: string[] = [];
      for (const entry of entries) {
        const read = (v: Values) =>
          entry.kind === "tag"
            ? v.tags.includes(entry.id)
              ? "tak"
              : "nie"
            : entry.kind === "warehouse"
              ? v.locations[entry.id]
              : v.fields[entry.id];
        if (read(submitted) !== read(result))
          changes.push(
            entry.name +
              ": " +
              (read(submitted) ?? "—") +
              " → " +
              (read(result) ?? "—"),
          );
      }
      setPreview({
        text: names.length
          ? "Pasujące reguły: " + names.join(", ")
          : "Żadna reguła nie pasuje do tych danych.",
        changes,
      });
    } catch (e) {
      setPreview({ error: true, text: (e as Error).message });
    }
  }
  return (
    <Form
      id="product-catalog-form"
      scrollToFirstError
      form={form}
      layout="vertical"
      disabled={busy || !canManage}
      initialValues={{
        ...values,
        tags: values?.tags || [],
        catalog: catalogId,
      }}
      onValuesChange={() => setPreview(undefined)}
      onFinish={(input) => submit(prepare(input), manual)}
    >
      {!canManage && (
        <Alert type="info" message="Masz dostęp do podglądu danych." />
      )}
      {!catalog && (
        <Alert
          type="warning"
          message="Poprzedni katalog jest w archiwum. Wybierz inny katalog lub przywróć poprzedni."
        />
      )}
      <Form.Item name="catalog" label="Katalog">
        <Select
          options={catalogs.map(option)}
          onChange={(id) => {
            setCatalogId(id);
            setManual(undefined);
          }}
          labelRender={(item) =>
            catalog?.name ||
            settings.entries.find((e) => e.id === item.value)?.name
          }
        />
      </Form.Item>
      {tags.length > 0 && (
        <Form.Item
          name="tags"
          label="Tagi"
          getValueProps={(value) => ({
            value: (value || []).filter((id: string) =>
              tags.some((e) => e.id === id),
            ),
          })}
        >
          <Select
            mode="multiple"
            options={tags.map(option)}
            optionFilterProp="label"
            allowClear
          />
        </Form.Item>
      )}
      {list("warehouse").map((e) => (
        <div key={e.id}>
          <div className="flex flex-wrap gap-2 items-center mb-3">
            <Typography.Text strong>{e.name}</Typography.Text>
            <Form.Item noStyle shouldUpdate>
              {() => {
                const qty = form.getFieldValue(["fields", e.id]);
                return typeof qty === "number" && qty <= e.threshold! ? (
                  <Tag color="warning">Niski stan</Tag>
                ) : null;
              }}
            </Form.Item>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name={["fields", e.id]} label="Stan (szt.)">
              <InputNumber className="w-full!" min={0} precision={0} />
            </Form.Item>
            <Form.Item name={["locations", e.id]} label="Lokalizacja">
              <Input placeholder="np. A-01-03" maxLength={80} />
            </Form.Item>
          </div>
        </div>
      ))}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        {list("price").map((e) => (
          <Form.Item
            key={e.id}
            name={["fields", e.id]}
            label={e.name + " (" + e.currency + ")"}
          >
            <InputNumber
              decimalSeparator=","
              className="w-full!"
              min={0}
              precision={2}
            />
          </Form.Item>
        ))}
      </div>
      {list("field").map((e) => (
        <Form.Item
          key={e.id}
          label={e.name}
          name={["fields", e.id]}
          rules={[{ required: e.required, message: "Uzupełnij pole." }]}
        >
          {e.format === "choice" ? (
            <Select
              options={e.options?.map((value) => ({ value, label: value }))}
              allowClear
            />
          ) : e.format === "number" ? (
            <InputNumber className="w-full!" />
          ) : e.format === "long" ? (
            <Input.TextArea rows={4} maxLength={4000} />
          ) : (
            <Input
              type={e.format === "date" ? "date" : "text"}
              maxLength={255}
            />
          )}
        </Form.Item>
      ))}
      {canManage && active.length > 0 && (
        <div className="mb-5 grid gap-3">
          <Typography.Text strong>Automatyczne akcje</Typography.Text>
          {!!manualRules.length && (
            <Select
              aria-label="Akcja ręczna"
              placeholder="Wybierz akcję ręczną (opcjonalnie)"
              allowClear
              value={manual}
              onChange={(v) => {
                setManual(v);
                setPreview(undefined);
              }}
              options={manualRules.map((r) => ({ value: r.id, label: r.name }))}
            />
          )}
          <Typography.Text type="secondary">
            Przy zapisie wykonają się pasujące reguły i wybrana akcja ręczna.
          </Typography.Text>
          <Button onClick={test}>Sprawdź akcje bez zapisywania</Button>
          {preview && (
            <Alert
              className="wrap-anywhere"
              type={preview.error ? "error" : "info"}
              message={preview.text}
              description={preview.changes?.map((change, i) => (
                <div key={i}>{change}</div>
              ))}
            />
          )}
        </div>
      )}
    </Form>
  );
}
