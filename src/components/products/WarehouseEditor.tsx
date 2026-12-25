import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  DatePicker,
  Input,
  InputNumber,
  Modal,
  Select,
  Table,
} from "antd";
import dayjs from "dayjs";
import { DeleteOutlined } from "@ant-design/icons";
import { authenticatedFetch } from "../../lib/auth";
import {
  balances,
  incoming,
  planned,
  types,
  type Snapshot,
  type Kind,
  type Draft,
  type Line,
  type Product,
} from "../../lib/warehouse";

type Store = { external_id: string; provider: string; name: string };
type CatalogItem = {
  id: string;
  store_id: string;
  name: string;
  sku?: string;
  stock_quantity?: number;
};
function Picker({ add }: { add: (p: Product) => void }) {
  const [query, search] = useState("");
  const [stores, setStores] = useState<Store[]>();
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    authenticatedFetch("/v1/admin/integrations/stores")
      .then(async (res) => {
        if (!res.ok) throw Error();
        const list: Store[] = await res.json();
        if (active)
          setStores(
            list.filter((s) =>
              ["woocommerce", "prestashop", "csv", "subiekt"].includes(
                s.provider,
              ),
            ),
          );
      })
      .catch(() => {
        if (active) fail("Nie udało się pobrać źródeł katalogu.");
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!stores?.length) return;
    let active = true;
    setBusy(true);
    setItems([]);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          stores: JSON.stringify(stores.map((s) => s.external_id)),
          search: query,
          limit: "50",
        });
        const res = await authenticatedFetch(
          "/v1/admin/catalog/products?" + params,
        );
        if (!res.ok) throw Error();
        const data = await res.json();
        if (active) {
          setItems(data.products);
          fail("");
        }
      } catch {
        if (active) fail("Nie udało się pobrać produktów.");
      } finally {
        if (active) setBusy(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [stores, query]);
  return (
    <>
      <Select
        className="w-full"
        aria-label="Dodaj produkt"
        showSearch
        filterOption={false}
        onSearch={search}
        value={null}
        loading={busy}
        placeholder="Dodaj produkt z katalogu po nazwie lub SKU"
        notFoundContent={busy ? "Wyszukiwanie…" : "Brak produktów"}
        options={items.map((p, i) => ({
          value: i,
          label: [
            p.name,
            p.sku,
            stores?.find((s) => s.external_id === p.store_id)?.name,
            p.stock_quantity != null
              ? "Katalog: " + p.stock_quantity + " szt."
              : "",
          ]
            .filter(Boolean)
            .join(" · "),
        }))}
        onChange={(i) => {
          const p = items[Number(i)];
          add({
            id: JSON.stringify([p.store_id, String(p.id)]),
            name: p.name,
            sku: p.sku || "",
          });
          search("");
        }}
      />
      {error && <Alert type="error" message={error} />}
      {stores?.length === 0 && (
        <Alert
          type="info"
          message="Najpierw dodaj produkty do katalogu SellNexo."
        />
      )}
    </>
  );
}
export default function WarehouseEditor({
  state,
  site,
  kind,
  close,
  submit,
  busy,
  error,
}: {
  state: Snapshot;
  site: string;
  kind: Kind;
  close: () => void;
  submit: (draft: Draft) => void;
  busy: boolean;
  error: string;
}) {
  const stock = balances(state.book, site);
  const [draft, set] = useState<Draft>({
    site,
    kind,
    target: "",
    partner: "",
    note: "",
    due: "",
    extra: 0,
    lines: [],
  });
  const patch = (data: Partial<Draft>) => set((prev) => ({ ...prev, ...data }));
  const edit = (id: string, data: Partial<Line>) =>
    patch({
      lines: draft.lines.map((l) => (l.id === id ? { ...l, ...data } : l)),
    });
  const add = (p: Product) => {
    const line = draft.lines.find((l) => l.id === p.id);
    if (line) {
      if (kind !== "IN") edit(p.id, { qty: line.qty + 1 });
      return;
    }
    patch({ lines: [...draft.lines, { ...p, qty: 1, price: 0 }] });
  };
  const isIn = incoming(kind);
  const count = kind === "IN";
  const available = [...stock.values()].filter((p) => p.qty > 0);
  return (
    <Modal
      open
      width={850}
      title={types[kind] + " · " + state.sites.find((s) => s.id === site)?.name}
      onCancel={close}
      maskClosable={false}
      cancelText="Anuluj"
      confirmLoading={busy}
      okButtonProps={{ disabled: !draft.lines.length }}
      okText={planned(kind) ? "Zapisz plan" : "Zatwierdź dokument"}
      onOk={() => submit(draft)}
    >
      <div className="flex flex-col gap-4 py-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {kind === "MM" ? (
            <label>
              Magazyn docelowy
              <Select
                className="w-full"
                placeholder="Wybierz magazyn"
                value={draft.target || undefined}
                onChange={(target) => patch({ target })}
                options={state.sites
                  .filter((s) => !s.archived && s.id !== site)
                  .map((s) => ({ label: s.name, value: s.id }))}
                notFoundContent="Dodaj drugi magazyn w ustawieniach produktów"
              />
            </label>
          ) : (
            <label>
              {kind === "FF"
                ? "Operator fulfillmentu"
                : count
                  ? "Osoba licząca"
                  : isIn
                    ? "Dostawca"
                    : "Odbiorca"}
              <Input
                maxLength={200}
                value={draft.partner}
                onChange={(e) => patch({ partner: e.target.value })}
              />
            </label>
          )}
          {planned(kind) && (
            <label>
              Termin
              <DatePicker
                className="w-full"
                format="DD.MM.YYYY"
                value={draft.due ? dayjs(draft.due) : null}
                onChange={(d) => patch({ due: d?.format("YYYY-MM-DD") ?? "" })}
              />
            </label>
          )}
          {isIn && (
            <label>
              Koszty dodatkowe (PLN)
              <InputNumber
                className="!w-full"
                min={0}
                precision={2}
                value={draft.extra / 100}
                onChange={(n) => patch({ extra: Math.round((n ?? 0) * 100) })}
              />
            </label>
          )}
          <label>
            Uwagi
            <Input
              maxLength={500}
              value={draft.note}
              onChange={(e) => patch({ note: e.target.value })}
            />
          </label>
        </div>
        {count && (
          <Button
            disabled={!available.length}
            onClick={() =>
              patch({ lines: available.map((p) => ({ ...p, price: 0 })) })
            }
          >
            Wczytaj wszystkie stany ({available.length})
          </Button>
        )}
        {isIn || count ? (
          <Picker add={add} />
        ) : (
          <Select
            showSearch
            optionFilterProp="label"
            placeholder="Dodaj produkt z magazynu"
            aria-label="Dodaj produkt"
            value={null}
            options={available.map((p) => ({
              label: p.name + " · " + p.sku + " · " + p.qty + " szt.",
              value: p.id,
            }))}
            onChange={(id) => add(stock.get(String(id))!)}
            notFoundContent="Brak zapasu. Najpierw przyjmij towar."
          />
        )}
        <Table<Line>
          size="small"
          rowKey="id"
          dataSource={draft.lines}
          pagination={false}
          scroll={{ x: 560, y: 320 }}
          locale={{ emptyText: "Dodaj produkty do dokumentu" }}
          columns={[
            {
              title: "Produkt",
              render: (_, l) => (
                <>
                  {l.name}
                  <div className="text-xs opacity-70">{l.sku}</div>
                </>
              ),
            },
            {
              title: "Stan",
              width: 70,
              render: (_, l) => stock.get(l.id)?.qty ?? 0,
            },
            ...(!count
              ? [
                  {
                    title: "Ilość",
                    width: 115,
                    render: (_: unknown, l: Line) => (
                      <InputNumber
                        aria-label="Ilość"
                        min={1}
                        precision={0}
                        value={l.qty}
                        onChange={(n) => edit(l.id, { qty: n ?? 0 })}
                      />
                    ),
                  },
                ]
              : []),
            ...(isIn || count
              ? [
                  {
                    title: count
                      ? "Cena dla nowych (PLN)"
                      : "Cena zakupu (PLN)",
                    width: 162,
                    render: (_: unknown, l: Line) => (
                      <InputNumber
                        aria-label="Cena zakupu"
                        disabled={count && !!stock.get(l.id)?.qty}
                        min={0}
                        precision={2}
                        value={l.price / 100}
                        onChange={(n) =>
                          edit(l.id, { price: Math.round((n ?? 0) * 100) })
                        }
                      />
                    ),
                  },
                ]
              : []),
            {
              title: "",
              width: 55,
              render: (_, l) => (
                <Button
                  type="text"
                  danger
                  aria-label="Usuń pozycję"
                  icon={<DeleteOutlined />}
                  onClick={() =>
                    patch({ lines: draft.lines.filter((p) => p.id !== l.id) })
                  }
                />
              ),
            },
          ]}
        />
        {isIn && (
          <strong className="text-right">
            Razem z kosztami:{" "}
            {(
              (draft.extra +
                draft.lines.reduce((a, l) => a + l.qty * l.price, 0)) /
              100
            ).toLocaleString("pl-PL", { style: "currency", currency: "PLN" })}
          </strong>
        )}
        {error && <Alert type="error" message={error} />}
      </div>
    </Modal>
  );
}
