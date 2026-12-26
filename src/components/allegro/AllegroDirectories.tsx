import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Drawer,
  Empty,
  Input,
  Popconfirm,
  Select,
  Tag,
  Typography,
  message,
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import { DirectoryTable, TableLoading, api } from "./DirectoryTable";
import Categories from "./AllegroCategories";
import { readFavorites } from "../../lib/allegro-favorites";
import {
  bindingKey,
  fields,
  type Binding,
  type BindingSet,
  type Choice,
} from "../../lib/allegro-bindings";

export type View =
  "shipping" | "person" | "producer" | "bindings" | "categories";

type Person = Choice & {
  personalData?: {
    name: string;
    address: {
      countryCode: string;
      city: string;
      postalCode: string;
      street: string;
    };
    contact: { email?: string; phoneNumber?: string; formUrl?: string };
  };
};
type Rate = {
  name: string;
  quantity?: number;
  cost?: { amount: string; currency: string };
  weight?: { value: string; unit: string };
  time?: { from: string; to: string };
};
type Store = {
  id: string;
  external_id: string;
  name: string;
  provider: string;
};
type Category = { storeId: string; categoryId: string; categoryName: string };
type Lists = {
  shipping: Choice[];
  person: Person[];
  producer: Person[];
  template: Choice[];
  stores: Store[];
  categories: Category[];
};
const labels = {
  category: "Kategoria Allegro",
  shipping: "Cennik wysyłki",
  person: "Osoba odpowiedzialna",
  producer: "Producent odpowiedzialny",
  template: "Szablon oferty",
};
const scopes = {
  account: "Całe konto",
  category: "Kategoria",
  product: "Produkt",
};
const account: Binding = {
  scope: "account",
  source: { id: "*", name: "Całe konto" },
  store: "",
};
const option = (item: Choice) => ({ value: item.id, label: item.name });
function matches(row: Person | Binding, term: string) {
  const query = term.trim().toLocaleLowerCase("pl");
  if (!query) return true;
  const values =
    "scope" in row
      ? [
          scopes[row.scope],
          row.store,
          row.source.name,
          row.source.id,
          ...fields.flatMap((field) => [row[field]?.name, row[field]?.id]),
        ]
      : [
          row.name,
          row.id,
          row.personalData?.name,
          ...Object.values(row.personalData?.address ?? {}),
          ...Object.values(row.personalData?.contact ?? {}),
        ];
  return values.some((value) => value?.toLocaleLowerCase("pl").includes(query));
}
function RuleEditor({
  lists,
  existing,
  initialCategory,
  rules,
  save,
  close: onClosed,
  busy,
  error,
}: {
  lists: Lists;
  existing?: Binding;
  initialCategory?: Choice;
  rules: Binding[];
  save: (rows: Binding[]) => void;
  close: () => void;
  busy: boolean;
  error: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let next = 0;
    const frame = requestAnimationFrame(() => { next = requestAnimationFrame(() => setOpen(true)); });
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(next); };
  }, []);
  const close = () => { if (!busy) setOpen(false); };
  const [rule, setRule] = useState<Binding>(
    existing || {
      ...account,
      category: initialCategory,
      scope: rules.some((r) => r.scope === "account") ? "product" : "account",
      store: lists.stores[0]?.external_id || "",
    },
  );
  const [sources, setSources] = useState<Choice[]>([]);
  const [query, setQuery] = useState("");
  const [phrase, setPhrase] = useState("");
  const [products, setProducts] = useState<Choice[]>([]);
  const [categories, setCategories] = useState<Choice[]>([]);
  const [problem, setProblem] = useState("");
  const [searching, setSearching] = useState(false);
  const store = lists.stores.find((s) => s.external_id === rule.store);
  const targets = existing
    ? [existing.source]
    : rule.scope === "account"
      ? [account.source]
      : sources;
  const rows = targets.map((source) => ({
    ...rule,
    source,
    store: rule.scope === "account" ? "" : rule.store,
  }));
  const duplicate =
    !existing &&
    rows.some((row) =>
      rules.some((current) => bindingKey(row) === bindingKey(current)),
    );
  const available =
    rule.scope === "category"
      ? lists.categories
          .filter((c) => c.storeId === store?.id || c.storeId === rule.store)
          .map((c) => ({
            id: c.categoryId,
            name:
              c.categoryName === c.categoryId
                ? c.categoryName
                : `${c.categoryName} · ${c.categoryId}`,
          }))
      : products;
  useEffect(() => {
    if (existing || rule.scope !== "product" || !rule.store) return;
    let active = true;
    setProducts([]);
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          stores: JSON.stringify([rule.store]),
          search: query,
          limit: "50",
        });
        const data = await api("catalog/products?" + params);
        if (active) {
          setProducts(
            data.products.map((p: any) => ({
              id: String(p.id),
              name: [p.name, p.sku || p.id].join(" · "),
            })),
          );
          setProblem("");
        }
      } catch (e) {
        if (active) setProblem((e as Error).message);
      } finally {
        if (active) setSearching(false);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [rule.store, rule.scope, query, existing]);
  useEffect(() => {
    setCategories(
      phrase.trim()
        ? []
        : readFavorites().map((c) => ({
            id: c.id,
            name: [c.path, c.name].filter(Boolean).join(" › "),
          })),
    );
    if (phrase.trim().length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const data = await api(
          "allegro/categories?phrase=" + encodeURIComponent(phrase.trim()),
        );
        if (active) {
          setCategories(
            data.categories.map((c: any) => ({
              id: c.id,
              name: [c.path, c.name].filter(Boolean).join(" › "),
            })),
          );
          setProblem("");
        }
      } catch (e) {
        if (active) setProblem((e as Error).message);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phrase]);
  return (
    <Drawer
      open={open}
      forceRender
      rootClassName="am-conversations-overlay"
      motion={{ motionName: 'am-drawer-slide', motionAppear: true, motionEnter: true, motionLeave: true, motionDeadline: 450 }}
      afterOpenChange={(visible) => { if (!visible) onClosed(); }}
      title={existing ? "Edytuj powiązanie" : "Dodaj powiązanie"}
      onClose={close}
      maskClosable={false}
      width="min(650px, 100vw)"
      footer={<div className="flex justify-end gap-2">
        <Button disabled={busy} onClick={close}>Anuluj</Button>
        <Button type="primary" loading={busy} disabled={duplicate || !rows.length || !fields.some((f) => rule[f])}
          onClick={() => save([...rules.filter((r) => !existing || bindingKey(r) !== bindingKey(existing)), ...rows])}>
          Zapisz powiązania
        </Button>
      </div>}
    >
      <div className="grid grid-cols-1 gap-4 py-4">
        {existing ? (
          <Typography.Text strong>{existing.source.name}</Typography.Text>
        ) : (
          <>
            <label className="grid gap-1">
              Przypisz do
              <Select
                aria-label="Przypisz do"
                value={rule.scope}
                options={Object.entries(scopes).map(([value, label]) => ({
                  value,
                  label,
                }))}
                onChange={(scope) => {
                  setRule({ ...rule, scope });
                  setSources([]);
                  setQuery("");
                }}
              />
            </label>
            {rule.scope !== "account" && (
              <>
                <label className="grid gap-1">
                  Magazyn
                  <Select
                    aria-label="Magazyn"
                    placeholder="Wybierz magazyn"
                    value={rule.store || undefined}
                    options={lists.stores.map((s) => ({
                      value: s.external_id,
                      label: s.name,
                    }))}
                    onChange={(store) => {
                      setRule({ ...rule, store });
                      setSources([]);
                      setQuery("");
                    }}
                  />
                </label>
                <label className="grid gap-1">
                  {rule.scope === "category"
                    ? "Kategorie w magazynie"
                    : "Produkty"}
                  <Select
                    aria-label="Pozycje w magazynie"
                    mode="multiple"
                    showSearch
                    optionFilterProp="label"
                    disabled={!store}
                    loading={searching && rule.scope === "product"}
                    filterOption={rule.scope === "category"}
                    onSearch={setQuery}
                    placeholder={
                      rule.scope === "category"
                        ? "Wybierz kategorie"
                        : "Szukaj po nazwie, SKU lub ID"
                    }
                    options={available.map(option)}
                    labelInValue
                    value={sources.map(option)}
                    onChange={(values) =>
                      setSources(
                        values.map((v) => ({ id: v.value, name: v.label })),
                      )
                    }
                  />
                </label>
              </>
            )}
          </>
        )}
        <Typography.Text type="secondary">
          Puste pola dziedziczą ustawienia z kategorii lub konta.
        </Typography.Text>
        {fields.map((field) => {
          const current = rule[field];
          const choices = field === "category" ? categories : lists[field];
          return (
            <label key={field} className="grid gap-1">
              {labels[field]}
              <Select
                aria-label={labels[field]}
                allowClear
                showSearch
                optionFilterProp="label"
                filterOption={field !== "category"}
                onSearch={field === "category" ? setPhrase : undefined}
                value={current?.id}
                placeholder={
                  field === "category"
                    ? "Wpisz nazwę lub ID kategorii"
                    : "Bez przypisania"
                }
                options={(current &&
                !choices.some((item) => item.id === current.id)
                  ? [current, ...choices]
                  : choices
                ).map(option)}
                onChange={(id) => {
                  const item = choices.find((c) => c.id === id);
                  setRule({
                    ...rule,
                    [field]: item && { id: item.id, name: item.name },
                  });
                }}
              />
            </label>
          );
        })}
        {(duplicate || problem || error) && (
          <Alert
            type="warning"
            showIcon
            message={
              duplicate
                ? "Dla tej pozycji istnieje już powiązanie. Edytuj je na liście."
                : problem || error
            }
          />
        )}
      </div>
    </Drawer>
  );
}

function Details({
  item,
  close: onClosed,
  seller,
}: {
  item: Person;
  close: () => void;
  seller: string;
}) {
  const [rates, setRates] = useState<Rate[]>();
  const [error, setError] = useState("");
  const person = item.personalData;
  useEffect(() => {
    if (person) return;
    let active = true;
    api("allegro/shipping-rates?id=" + encodeURIComponent(item.id))
      .then((data) => {
        if (seller !== data.seller.id)
          throw new Error("Zmieniono konto. Odśwież listę.");
        if (active) setRates(data.rates);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [item.id, seller, person]);
  return (
    <Drawer open title={item.name} width={580} onClose={close}>
      <div className="grid grid-cols-1 gap-4 wrap-anywhere">
        <Typography.Text type="secondary" copyable>
          {item.id}
        </Typography.Text>
        {person ? (
          <>
            <Typography.Text strong>{person.name}</Typography.Text>
            <div>
              {person.address.street}
              <br />
              {person.address.postalCode} {person.address.city},{" "}
              {person.address.countryCode}
            </div>
            {Object.values(person.contact || {}).map(
              (value) =>
                value && (
                  <Typography.Text key={value} copyable>
                    {value}
                  </Typography.Text>
                ),
            )}
          </>
        ) : error ? (
          <Alert type="error" message={error} />
        ) : (
          <DirectoryTable<Rate>
            rowKey="name"
            loading={!rates}
            size="small"
            pagination={false}
            dataSource={rates}
            minWidth={440}
            columns={[
              {
                title: "Metoda dostawy",
                render: (_, rate) => (
                  <Typography.Text strong>{rate.name}</Typography.Text>
                ),
              },
              {
                title: "Koszt",
                render: (_, r) =>
                  r.cost ? r.cost.amount + " " + r.cost.currency : "—",
              },
              { title: "Szt. w paczce", render: (_, r) => r.quantity ?? "—" },
              {
                title: "Limit wagi",
                render: (_, r) =>
                  r.weight ? r.weight.value + " " + r.weight.unit : "—",
              },
            ]}
          />
        )}
      </div>
    </Drawer>
  );
}

type Props = { view: View; demo: boolean };

function Directory({
  view,
  demo,
}: {
  view: Exclude<View, "categories">;
  demo: boolean;
}) {
  const [toast, holder] = message.useMessage();
  const [data, setData] = useState<BindingSet>();
  const [lists, setLists] = useState<Lists>({
    shipping: [],
    person: [],
    producer: [],
    template: [],
    categories: [],
    stores: [],
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("");
  const [detail, setDetail] = useState<Person>();
  const [editor, setEditor] = useState<{
    row?: Binding;
    initialCategory?: Choice;
  }>();
  const [refresh, setRefresh] = useState(0);

  const bindings = view === "bindings";
  const shipping = view === "shipping";
  const producer = view === "producer";
  const rules = data?.rules || [];
  const readonly = data?.canManage === false;
  const defaults = rules.find((r) => r.scope === "account") || account;
  const title = bindings
    ? "Powiązania"
    : shipping
      ? "Cenniki wysyłek"
      : producer
        ? "Producenci odpowiedzialni"
        : "Osoby odpowiedzialne";
  useEffect(() => {
    let active = true;

    setLoading(true);
    setError("");
    setWarning("");
    async function load() {
      const unavailable: string[] = [];
      const optional = async (path: string, label: string) => {
        try {
          return await api(path);
        } catch (e) {
          if (!bindings) throw e;
          unavailable.push(label);
          return null;
        }
      };
      const [config, rates, people, producers, templates, stores, categories] =
        await Promise.all([
          api("allegro/bindings"),
          (shipping || bindings) &&
            optional("allegro/shipping-rates", "cenniki"),
          (view === "person" || bindings) &&
            optional("allegro/responsible-persons", "osoby odpowiedzialne"),
          (producer || bindings) &&
            optional(
              "allegro/responsible-producers",
              "producenci odpowiedzialni",
            ),
          bindings && optional("allegro/templates", "szablony"),
          bindings && optional("integrations/stores", "magazyny"),
          bindings &&
            optional("allegro/templates/categories", "kategorie magazynowe"),
        ]);
      if (!active) return;
      if (
        [rates, people, producers].some(
          (d) => d && d.seller.id !== config.seller.id,
        )
      )
        throw new Error("Zmieniono konto. Ponownie pobierz dane.");
      setLists({
        shipping: rates?.items || [],
        person: people?.items || [],
        producer: (producers?.items || []).map(
          ({
            id,
            name,
            producerData,
          }: Choice & {
            producerData: {
              tradeName: string;
              address: NonNullable<Person["personalData"]>["address"];
              contact: NonNullable<Person["personalData"]>["contact"];
            };
          }) => ({
            id,
            name,
            personalData: {
              name: producerData.tradeName,
              address: producerData.address,
              contact: producerData.contact,
            },
          }),
        ),
        template:
          templates?.templates?.filter((t: any) => t.status === "active") || [],
        stores: (stores || []).filter((s: Store) =>
          ["woocommerce", "prestashop", "csv", "subiekt"].includes(s.provider),
        ),
        categories: categories?.categories || [],
      });
      setData(config);
      if (bindings && config.canManage !== false) {
        const url = new URL(location.href);
        const id = url.searchParams.get("categoryId");
        if (id && /^\d{1,30}$/.test(id)) {
          const result = await optional(
            "allegro/categories?phrase=" + id,
            "wybrana kategoria",
          );
          if (!active) return;
          const category = result?.categories.find((c: Choice) => c.id === id);
          if (category) {
            setEditor({
              initialCategory: {
                id,
                name: [category.path, category.name]
                  .filter(Boolean)
                  .join(" › "),
              },
            });
            url.searchParams.delete("categoryId");
            history.replaceState(history.state, "", url);
          } else if (result)
            setWarning("Nie znaleziono wybranej kategorii Allegro.");
        }
      }
      if (unavailable.length)
        setWarning(
          "Nie udało się pobrać części danych: " + unavailable.join(", ") + ".",
        );
    }
    load()
      .catch((e) => {
        if (active) {
          setData(undefined);
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh, view]);

  const locked = loading || busy || readonly;
  async function save(next: Binding[]) {
    if (!data || locked) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("allegro/bindings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerId: data.seller.id,
          version: data.version,
          rules: next,
        }),
      });
      setData(result);
      setEditor(undefined);
      toast.success("Zapisano powiązania.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function toggle(item: Choice) {
    if (bindings) return;
    const updated = {
      ...defaults,
      [view]:
        defaults[view]?.id === item.id
          ? undefined
          : { id: item.id, name: item.name },
    };
    const next = rules.filter((r) => r.scope !== "account");
    if (fields.some((f) => updated[f])) next.unshift(updated);
    void save(next);
  }
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-base font-semibold">{title}</span>
        {(demo || data) && (
          <Tag className="max-w-full truncate">
            {data?.seller.name ?? "Konto demonstracyjne"}
          </Tag>
        )}
      </div>
      <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap">
        <Button
          icon={<ReloadOutlined />}
          onClick={() => setRefresh((x) => x + 1)}
          loading={loading && !!data}
          disabled={busy || loading}
        >
          {bindings
            ? "Odśwież"
            : shipping
              ? "Odśwież cenniki"
              : producer
                ? "Odśwież producentów"
                : "Odśwież osoby"}
        </Button>
        {bindings ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!data || locked}
            onClick={() => setEditor({})}
          >
            Dodaj powiązanie
          </Button>
        ) : (
          <Button
            type="primary"
            icon={<ExportOutlined />}
            disabled={demo || !data || readonly}
            target="_blank"
            rel="noopener noreferrer"
            href={
              demo || !data || readonly
                ? undefined
                : "https://salescenter.allegro.com/" +
                  (shipping
                    ? "delivery-settings/shipping-rates/new"
                    : producer
                      ? "responsible-producers"
                      : "responsible-persons")
            }
          >
            {shipping ? "Nowy cennik w Allegro" : "Zarządzaj w Allegro"}
          </Button>
        )}
      </div>
    </div>
  );
  const empty = (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={
        search || scope
          ? "Brak pasujących wyników"
          : bindings
            ? "Dodaj pierwsze powiązanie, aby uzupełniać nowe szkice."
            : "Brak danych. Dodaj je w Allegro i odśwież listę."
      }
    />
  );
  const pagination = {
    defaultPageSize: 10,
    hideOnSinglePage: true,
    showSizeChanger: true,
  };
  return (
    <Card
      className="min-w-0 w-full max-w-full"
      classNames={{ body: "min-w-0 max-sm:p-4!" }}
    >
      {holder}
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-6">
        {header}
        {demo && (
          <Alert
            showIcon
            type="info"
            message="Tryb demonstracyjny. Zmiany zapisują się tylko w tej przeglądarce."
          />
        )}
        {readonly && (
          <Alert
            showIcon
            type="info"
            message="Masz dostęp do podglądu. Powiązania może zmieniać administrator lub właściciel firmy."
          />
        )}
        {data &&
          !bindings &&
          defaults[view] &&
          !lists[view].some((item) => item.id === defaults[view]?.id) && (
            <Alert
              type="warning"
              showIcon
              message="Domyślna pozycja nie jest już dostępna w Allegro. Wybierz inną lub usuń przypisanie w Powiązaniach."
            />
          )}
        {error && !editor && (
          <Alert
            showIcon
            type="error"
            message={error}
            action={
              !data && (
                <Button href={demo ? "/demo/integracje" : "/admin/integracje"}>
                  Integracje
                </Button>
              )
            }
          />
        )}
        {warning && <Alert showIcon type="warning" message={warning} />}
        {(data || loading) && (
          <>
            <Typography.Text type="secondary">
              {bindings
                ? "Nowy szkic najpierw korzysta z ustawień produktu, potem z jego pierwszej kategorii i na końcu z ustawień konta. Zapisane szkice i aktywne oferty pozostają bez zmian."
                : shipping
                  ? "Wybierz domyślny cennik dla nowych ofert. Dla kategorii i produktów możesz ustawić osobne cenniki w Powiązaniach."
                  : producer
                    ? "Wybierz domyślnego producenta dla nowych ofert. Dla wybranych produktów i kategorii możesz przypisać innego producenta w Powiązaniach."
                    : "Wybierz domyślną osobę odpowiedzialną dla nowych ofert. Możesz ją zmienić w Powiązaniach lub bezpośrednio w szkicu."}
            </Typography.Text>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                className="max-w-md"
                prefix={<SearchOutlined className="text-muted" />}
                allowClear
                aria-label="Szukaj"
                placeholder={
                  bindings
                    ? "Szukaj produktu, kategorii lub ustawienia"
                    : shipping
                      ? "Szukaj cennika"
                      : "Szukaj po nazwie, adresie lub e-mailu"
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {bindings ? (
                <Select
                  className="w-full sm:w-48"
                  aria-label="Zakres"
                  value={scope}
                  onChange={setScope}
                  options={[
                    { value: "", label: "Wszystkie zakresy" },
                    ...Object.entries(scopes).map(([value, label]) => ({
                      value,
                      label,
                    })),
                  ]}
                />
              ) : (
                <Button
                  type="link"
                  href={(demo ? "/demo" : "/admin") + "/allegro/powiazania"}
                >
                  Przejdź do powiązań →
                </Button>
              )}
            </div>
            {!data ? (
              <TableLoading />
            ) : bindings ? (
              <DirectoryTable<Binding>
                rowKey={bindingKey}
                pagination={pagination}
                locale={{ emptyText: empty }}
                minWidth={1040}
                dataSource={rules.filter(
                  (r) => (!scope || r.scope === scope) && matches(r, search),
                )}
                columns={[
                  {
                    title: "Zakres",
                    render: (_, r) => (
                      <div className="grid gap-1">
                        <Typography.Text strong>
                          {r.source.name}
                        </Typography.Text>
                        {r.store && (
                          <Typography.Text type="secondary">
                            {scopes[r.scope]} ·{" "}
                            {lists.stores.find((s) => s.external_id === r.store)
                              ?.name || r.store}
                          </Typography.Text>
                        )}
                      </div>
                    ),
                  },
                  ...fields.map((field) => ({
                    title: labels[field],
                    width: {
                      category: "14.5%",
                      shipping: "13.5%",
                      person: "18%",
                      producer: "20.5%",
                      template: "13%",
                    }[field],
                    render: (_: unknown, r: Binding) => {
                      const saved = r[field];
                      if (!saved) return "—";
                      if (field === "category") return saved.name;
                      const current = lists[field].find(
                        (item) => item.id === saved.id,
                      );
                      return (
                        current?.name || (
                          <div>
                            {saved.name}
                            <br />
                            <Tag color="warning">
                              {warning ? "Niezweryfikowane" : "Niedostępne"}
                            </Tag>
                          </div>
                        )
                      );
                    },
                  })),
                  {
                    title: "Akcje",
                    actions: true,
                    width: 122,
                    render: (_, r) => (
                      <div className="flex gap-1">
                        <Button
                          icon={<EditOutlined />}
                          title="Edytuj"
                          aria-label="Edytuj powiązanie"
                          disabled={locked}
                          onClick={() => setEditor({ row: r })}
                        />
                        <Popconfirm
                          title="Usunąć powiązanie?"
                          okText="Usuń"
                          cancelText="Anuluj"
                          onConfirm={() =>
                            save(rules.filter((row) => row !== r))
                          }
                        >
                          <Button
                            danger
                            disabled={locked}
                            title="Usuń"
                            aria-label="Usuń powiązanie"
                            icon={<DeleteOutlined />}
                          />
                        </Popconfirm>
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <DirectoryTable<Person>
                rowKey="id"
                minWidth={shipping ? 680 : 870}
                pagination={pagination}
                locale={{ emptyText: empty }}
                dataSource={lists[view].filter((item) => matches(item, search))}
                columns={[
                  {
                    title: "Nazwa",
                    sorter: (a, b) => a.name.localeCompare(b.name, "pl"),
                    render: (_, item) => (
                      <div className="flex flex-wrap gap-2">
                        <Typography.Text strong>{item.name}</Typography.Text>
                        {defaults[view]?.id === item.id && (
                          <Tag color="success">
                            {shipping || producer ? "Domyślny" : "Domyślna"}
                          </Tag>
                        )}
                      </div>
                    ),
                  },
                  ...(shipping
                    ? []
                    : [
                        {
                          title: producer
                            ? "Dane producenta"
                            : "Dane osoby lub firmy",
                          render: (_: unknown, row: Person) => (
                            <div>
                              {row.personalData?.name}
                              <br />
                              <Typography.Text type="secondary">
                                {row.personalData?.contact?.email ||
                                  row.personalData?.contact?.phoneNumber}
                              </Typography.Text>
                            </div>
                          ),
                        },
                      ]),
                  {
                    title: "Powiązania",
                    width: 125,
                    render: (_, item) =>
                      rules.filter((r) => r[view]?.id === item.id).length,
                  },
                  {
                    title: "Akcje",
                    actions: true,
                    width: 350,
                    render: (_, item) => (
                      <div className="flex w-full flex-wrap gap-2 max-sm:flex-col">
                        <Button onClick={() => setDetail(item)}>
                          Szczegóły
                        </Button>
                        <Button
                          disabled={locked}
                          onClick={() => toggle(item)}
                          icon={
                            defaults[view]?.id === item.id ? (
                              <StarFilled className="text-warning" />
                            ) : (
                              <StarOutlined />
                            )
                          }
                        >
                          {defaults[view]?.id === item.id
                            ? "Cofnij wybór"
                            : shipping || producer
                              ? "Ustaw jako domyślny"
                              : "Ustaw jako domyślną"}
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </>
        )}
      </div>
      {editor && (
        <RuleEditor
          existing={editor.row}
          initialCategory={editor.initialCategory}
          rules={rules}
          save={save}
          lists={lists}
          busy={busy}
          error={error}
          close={() => {
            if (!busy) setEditor(undefined);
          }}
        />
      )}
      {detail && data && (
        <Details
          item={detail}
          seller={data.seller.id}
          close={() => setDetail(undefined)}
        />
      )}
    </Card>
  );
}

export default function AllegroDirectories(props: Props) {
  return (
    <AdminAntProvider>
      {props.view === "categories" ? (
        <Categories demo={props.demo} />
      ) : (
        <Directory view={props.view} demo={props.demo} />
      )}
    </AdminAntProvider>
  );
}
