import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Drawer,
  Empty,
  Input,
  Select,
  Tag,
  Typography,
} from "antd";
import {
  RightOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import { api, DirectoryTable, TableLoading } from "./DirectoryTable";
import {
  readFavorites,
  saveFavorites,
  type SaleCategory,
} from "../../lib/allegro-favorites";
import type { AllegroParameterDefinition as Parameter } from "../../lib/allegro-parameters";

const types: Record<string, string> = {
  dictionary: "Lista wartości",
  string: "Tekst",
  float: "Liczba dziesiętna",
  integer: "Liczba całkowita",
  boolean: "Tak / nie",
};
const match = (value: string, term: string) =>
  value.toLocaleLowerCase("pl").includes(term.trim().toLocaleLowerCase("pl"));
function constraints(p: Parameter) {
  const limits = p.restrictions;
  return [
    types[p.type] || p.type,
    p.unit,
    limits?.multipleChoices && "Wielokrotny wybór",
    limits?.range && "Zakres",
    limits?.min != null && "Min. " + limits.min,
    limits?.max != null && "Maks. " + limits.max,
    limits?.minLength != null && "Min. znaków: " + limits.minLength,
    limits?.maxLength != null && "Maks. znaków: " + limits.maxLength,
    limits?.precision != null && "Miejsca dziesiętne: " + limits.precision,
    limits?.allowedNumberOfValues != null &&
      "Liczba wartości: " + limits.allowedNumberOfValues,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Parameters({
  category,
  close,
  demo,
}: {
  category: SaleCategory;
  close: () => void;
  demo: boolean;
}) {
  const [params, setParams] = useState<Parameter[]>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    api("allegro/categories/" + category.id + "/parameters")
      .then((data) => {
        if (!Array.isArray(data.parameters))
          throw Error("Nie udało się odczytać parametrów.");
        if (active) setParams(data.parameters);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [category.id, retry]);
  const filtered = params?.filter(
    (p) =>
      match(p.name + " " + p.id, search) &&
      (filter === "all" ||
        (filter === "required"
          ? p.required || p.requiredForProduct
          : !p.required && !p.requiredForProduct)),
  );
  return (
    <Drawer
      open
      width={850}
      title={"Parametry · " + category.name}
      onClose={close}
    >
      <div className="grid grid-cols-1 gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Typography.Text type="secondary">
            {[category.path, category.name].filter(Boolean).join(" › ")} · #
            {category.id}
          </Typography.Text>
          <Button
            type="primary"
            href={
              (demo ? "/demo" : "/admin") +
              "/allegro/powiazania?categoryId=" +
              category.id
            }
          >
            Przypisz kategorię
          </Button>
        </div>
        <div className="flex flex-wrap gap-3">
          <Input
            aria-label="Szukaj parametru"
            className="min-w-0 flex-1 basis-52"
            prefix={<SearchOutlined />}
            allowClear
            placeholder="Nazwa lub ID parametru"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            className="min-w-44"
            aria-label="Wymagalność"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Wszystkie parametry" },
              { value: "required", label: "Wymagane" },
              { value: "optional", label: "Opcjonalne" },
            ]}
          />
        </div>
        {error ? (
          <Alert
            type="error"
            message={error}
            action={
              <Button onClick={() => setRetry((x) => x + 1)}>Ponów</Button>
            }
          />
        ) : !filtered ? (
          <TableLoading />
        ) : (
          <DirectoryTable<Parameter>
            minWidth={610}
            rowKey="id"
            dataSource={filtered}
            pagination={{
              pageSize: 10,
              hideOnSinglePage: true,
              showSizeChanger: false,
            }}
            locale={{
              emptyText:
                search || filter !== "all"
                  ? "Brak pasujących parametrów"
                  : "Brak parametrów w tej kategorii",
            }}
            columns={[
              {
                title: "Parametr",
                width: 180,
                render: (_, p) => (
                  <div className="grid gap-1">
                    <Typography.Text strong>{p.name}</Typography.Text>
                    <Typography.Text type="secondary" copyable>
                      {p.id}
                    </Typography.Text>
                  </div>
                ),
              },
              {
                title: "Wymagania",
                width: 182,
                render: (_, p) => (
                  <div className="flex flex-wrap gap-1">
                    {p.required && <Tag color="orange">Oferta</Tag>}
                    {p.requiredForProduct && <Tag color="blue">Produkt</Tag>}
                    {!p.required && !p.requiredForProduct && (
                      <Tag>Opcjonalny</Tag>
                    )}
                  </div>
                ),
              },
              {
                title: "Format i wartości",
                render: (_, p) => (
                  <div className="grid min-w-0 gap-2">
                    <span>{constraints(p)}</span>
                    {!!p.dictionary?.length && (
                      <Select
                        showSearch
                        optionFilterProp="label"
                        aria-label={"Wartości: " + p.name}
                        className="w-full"
                        placeholder={
                          "Pokaż wartości (" + p.dictionary.length + ")"
                        }
                        allowClear
                        options={p.dictionary.map((v) => ({
                          label: v.value + " · " + v.id,
                          value: v.id,
                        }))}
                      />
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>
    </Drawer>
  );
}

export default function Categories({ demo }: { demo: boolean }) {
  const [path, setPath] = useState<SaleCategory[]>([]);
  const [query, setQuery] = useState("");
  const [onlySaved, setOnlySaved] = useState(false);
  const [favorites, setFavorites] = useState<SaleCategory[]>([]);
  const [rows, setRows] = useState<SaleCategory[]>();
  const [selected, setSelected] = useState<SaleCategory>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [storageError, setStorageError] = useState(false);
  const search = query.trim();
  useEffect(() => setFavorites(readFavorites()), []);
  useEffect(() => {
    let active = true;
    setError("");
    if (onlySaved) return;
    setRows(undefined);
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams(
            search ? { phrase: search } : { parent: path.at(-1)?.id || "" },
          );
          const data = await api("allegro/categories?" + params);
          if (!Array.isArray(data.categories))
            throw Error("Nie udało się odczytać kategorii.");
          if (active)
            setRows(
              data.categories.map((row: SaleCategory) => ({
                ...row,
                path:
                  row.path ||
                  (search ? "" : path.map((c) => c.name).join(" › ")),
              })),
            );
        } catch (e) {
          if (active) setError((e as Error).message);
        }
      },
      search ? 300 : 0,
    );
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [search, path, refresh, onlySaved]);
  function navigate(next: SaleCategory[]) {
    setQuery("");
    setOnlySaved(false);
    setPath(next);
  }
  function toggle(row: SaleCategory, saved: boolean) {
    const next = saved
      ? favorites.filter((c) => c.id !== row.id)
      : [...favorites, row];
    try {
      saveFavorites(next);
      setFavorites(next);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  const visible = onlySaved
    ? favorites.filter((c) => match([c.path, c.name, c.id].join(" "), search))
    : rows;
  return (
    <Card
      className="w-full min-w-0"
      classNames={{ body: "min-w-0 max-sm:p-4!" }}
    >
      <div className="grid grid-cols-1 gap-4 sm:gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-base font-semibold">Kategorie i parametry</span>
          <div className="flex flex-wrap gap-2">
            <Button
              icon={<ReloadOutlined />}
              onClick={() => {
                setFavorites(readFavorites());
                setRefresh((n) => n + 1);
              }}
            >
              Odśwież
            </Button>
            <Button
              type={onlySaved ? "primary" : "default"}
              aria-pressed={onlySaved}
              icon={<StarOutlined />}
              onClick={() => {
                setOnlySaved(!onlySaved);
                setQuery("");
              }}
            >
              Ulubione ({favorites.length})
            </Button>
          </div>
        </div>
        {demo && (
          <Alert
            type="info"
            showIcon
            message="Tryb demonstracyjny. Kategorie i parametry są przykładowe."
          />
        )}
        <Typography.Text type="secondary">
          Wybierz kategorię, żeby sprawdzić wymagane parametry i przypisać ją do
          produktów. Ulubione są dostępne w tej przeglądarce przy wystawianiu
          ofert.
        </Typography.Text>
        <Input
          aria-label="Szukaj kategorii"
          className="max-w-md"
          prefix={<SearchOutlined className="text-muted" />}
          placeholder="Szukaj po nazwie lub ID kategorii"
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="link" className="px-0!" onClick={() => navigate([])}>
            Kategorie Allegro
          </Button>
          {onlySaved || search ? (
            <span>› {onlySaved ? "Ulubione" : "Wyniki wyszukiwania"}</span>
          ) : (
            path.map((c, i) => (
              <span key={c.id}>
                ›{" "}
                <Button
                  type="link"
                  className="px-0!"
                  onClick={() => navigate(path.slice(0, i + 1))}
                >
                  {c.name}
                </Button>
              </span>
            ))
          )}
        </div>
        {storageError && (
          <Alert
            type="warning"
            message="Przeglądarka nie pozwala zapisać ulubionych."
          />
        )}
        {error ? (
          <Alert
            showIcon
            type="error"
            message={error}
            action={
              <Button onClick={() => setRefresh((n) => n + 1)}>Ponów</Button>
            }
          />
        ) : !visible ? (
          <TableLoading />
        ) : (
          <DirectoryTable<SaleCategory>
            minWidth={580}
            rowKey="id"
            dataSource={visible}
            pagination={{ defaultPageSize: 15, hideOnSinglePage: true }}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    onlySaved && !search
                      ? "Oznacz kategorię gwiazdką, aby dodać ją do ulubionych."
                      : "Nie znaleziono kategorii."
                  }
                />
              ),
            }}
            columns={[
              {
                title: "Kategoria",
                sorter: (a, b) => a.name.localeCompare(b.name, "pl"),
                render: (_, c) => (
                  <div className="grid gap-1">
                    <Typography.Text strong>{c.name}</Typography.Text>
                    {c.path && (
                      <Typography.Text type="secondary">
                        {c.path}
                      </Typography.Text>
                    )}
                  </div>
                ),
              },
              {
                title: "ID kategorii",
                width: 130,
                render: (_, c) => (
                  <Typography.Text copyable>{c.id}</Typography.Text>
                ),
              },
              {
                title: "Akcje",
                actions: true,
                width: 240,
                render: (_, c) => {
                  const saved = favorites.some((f) => f.id === c.id);
                  return c.leaf === false ? (
                    <Button
                      icon={<RightOutlined />}
                      onClick={() => navigate([...path, c])}
                    >
                      Podkategorie
                    </Button>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => setSelected(c)}>Parametry</Button>
                      <Button
                        aria-label={
                          saved ? "Usuń z ulubionych" : "Dodaj do ulubionych"
                        }
                        aria-pressed={saved}
                        icon={
                          saved ? (
                            <StarFilled className="text-warning" />
                          ) : (
                            <StarOutlined />
                          )
                        }
                        onClick={() => toggle(c, saved)}
                      />
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </div>
      {selected && (
        <Parameters
          demo={demo}
          category={selected}
          close={() => setSelected(undefined)}
        />
      )}
    </Card>
  );
}
