import { useEffect, useState } from "react";
import {
  Alert,
  AutoComplete,
  Button,
  Card,
  Collapse,
  Form,
  Input,
  InputNumber,
  Select,
  Tag,
  Typography,
} from "antd";
import { SearchOutlined } from "@ant-design/icons";
import AllegroCategorySelect from "./AllegroCategorySelect";
import { authenticatedFetch } from "../../lib/auth";
import { useRef } from "react";
import { parameterError, parameterField, parameterRequired, type AllegroDraft } from "../../lib/allegro-drafts";
import type {
  AllegroParameter,
  AllegroParameterDefinition,
} from "../../lib/allegro-parameters";
import type { AllegroTemplate } from "../../lib/allegro-templates";
export interface EditorState {
  categories: Map<string, { category: string; definitions: AllegroParameterDefinition[] }>;
  drafts: AllegroDraft[];
  products: Record<string, any>[];
  templates: AllegroTemplate[];
  templateError: string;
  settings: Record<string, { id: string; name: string }[]> | null;
  change: (draft: AllegroDraft) => void;
}
const grid = "grid min-w-0 grid-cols-1 gap-x-5 md:grid-cols-2 xl:grid-cols-3";
const fieldHelp: Partial<Record<keyof AllegroDraft, string>> = {
  title: "Podaj tytuł o długości 12–75 znaków",
  quantity: "Podaj dodatnią liczbę całkowitą",
  price: "Podaj cenę większą od zera, maksymalnie dwa miejsca po przecinku",
  categoryId: "Wybierz kategorię Allegro z listy",
  responsibleProducerName: "Wpisz nazwę zapisaną na koncie Allegro (do 50 znaków)",
  offerTemplate: "Uzupełnij opis produktu lub wybierz szablon",
};
const times = [
  ["PT24H", "24 godziny"],
  ["PT48H", "2 dni"],
  ["PT72H", "3 dni"],
  ["P4D", "4 dni"],
  ["P5D", "5 dni"],
  ["P7D", "7 dni"],
  ["P10D", "10 dni"],
  ["P14D", "14 dni"],
].map(([value, label]) => ({ value, label }));
export default function AllegroOfferEditor() {
  const [state, setState] = useState<EditorState>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const update = (e: Event) =>
      setState({ ...(e as CustomEvent<EditorState>).detail });
    const lock = (e: Event) => setBusy((e as CustomEvent<boolean>).detail);
    window.addEventListener("allegro:editor-update", update);
    window.addEventListener("allegro:editor-busy", lock);
    return () => {
      window.removeEventListener("allegro:editor-update", update);
      window.removeEventListener("allegro:editor-busy", lock);
    };
  }, []);
  return (
    <>
      {state?.drafts.map((draft) => (
        <Offer key={draft.productId} draft={draft} state={state} busy={busy} />
      ))}
    </>
  );
}
function Offer({
  draft,
  state,
  busy,
}: {
  draft: AllegroDraft;
  state: EditorState;
  busy: boolean;
}) {
  const [, redraw] = useState(0);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [definitions, setDefinitions] = useState<AllegroParameterDefinition[]>(
    [],
  );
  const [notice, setNotice] = useState<{
    message: string; error: boolean; run?: () => void;
  }>();
  useEffect(() => {
    const change = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d.id === draft.productId) setNotice(d);
    };
    const reset = () => setNotice(undefined);
    window.addEventListener("allegro:offer-feedback", change);
    window.addEventListener("allegro:editor-reset", reset);
    return () => {
      window.removeEventListener("allegro:offer-feedback", change);
      window.removeEventListener("allegro:editor-reset", reset);
    };
  }, [draft.productId]);
  const tableError = notice?.error && /(?:<|&lt;)table\b/i.test(notice.message);
  const product = state.products.find((p) => String(p.id) === draft.productId);
  const update = (key: keyof AllegroDraft, value: any) => {
    if (busy) return;
    if (key === "categoryId" && draft.categoryId !== value) {
      draft.parameters = [];
      draft.parameterCategoryId = "";
      draft.allegroProductId = "";
    }
    if (key === "manufacturer" || key === "manufacturerCode")
      draft.parameters = draft.parameters?.filter(
        (p) =>
          p.name.toLocaleLowerCase("pl") !==
            (key === "manufacturer" ? "producent" : "kod producenta") &&
          !(key === "manufacturerCode" && p.id === "224017"),
      );
    (draft as any)[key] = value;
    setNotice(current => current?.message.startsWith("Popraw przed publikacją:") ? undefined : current);
    setIssues((current) => current.filter((issue) => issue !== key));
    state.change(draft);
    redraw((v) => v + 1);
  };
  useEffect(() => {
    const show = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail.id === draft.productId) {
        setIssues(detail.fields);
        if (detail.fields.length) setExpanded(["details"]);
      }
    };
    window.addEventListener("allegro:editor-issues", show);
    return () => window.removeEventListener("allegro:editor-issues", show);
  }, [draft.productId]);
  const fieldErrors = new Map<string, string>();
  for (const definition of definitions) {
    const field = parameterField(definition);
    if (field.startsWith("parameter-") || (!issues.includes(field) && !draft[field as keyof AllegroDraft])) continue;
    const error = parameterError(draft, definition);
    if (error) fieldErrors.set(field, error);
  }
  const item = (
    key: keyof AllegroDraft,
    label: string,
    child: React.ReactNode,
    extra?: string,
  ) => (
    <Form.Item
      label={label}
      required={["quantity", "price", "title", "categoryId", "condition", "shippingRatesId", "returnPolicyId", "warrantyId", "handlingTime", "responsibleProducerName"].includes(key)
        || definitions.some(d => parameterField(d) === key && parameterRequired(d, draft))}
      validateStatus={issues.includes(key) || fieldErrors.has(key) ? "error" : undefined}
      help={fieldErrors.get(key) || (issues.includes(key) ? fieldHelp[key] || "Uzupełnij pole" : undefined)}
      extra={extra}
    >
      {child}
    </Form.Item>
  );
  const input = (key: keyof AllegroDraft, label: string, maxLength?: number) =>
    item(
      key,
      label,
      <Input
        aria-label={label}
        data-field={key}
        maxLength={maxLength}
        value={String(draft[key] ?? "")}
        onChange={(e) => update(key, e.target.value)}
      />,
    );
  const manufacturer = (
    key: "manufacturer" | "manufacturerCode",
    label: string,
  ) => {
    const definition = definitions.find(
      (d) => d.name.toLocaleLowerCase("pl") === label.toLocaleLowerCase("pl"),
    );
    const saved = draft.parameters?.find(
      (p) =>
        p.name.toLocaleLowerCase("pl") === label.toLocaleLowerCase("pl") ||
        (key === "manufacturerCode" && p.id === "224017"),
    );
    const value =
      draft[key] ||
      saved?.values?.join(", ") ||
      saved?.valuesIds
        ?.map(
          (id) => definition?.dictionary?.find((d) => d.id === id)?.value || "",
        )
        .filter(Boolean)
        .join(", ") ||
      "";
    return item(
      key,
      label,
      <AutoComplete
        value={value}
        options={definition?.dictionary?.map((d) => ({ value: d.value }))}
        filterOption={(query, option) =>
          String(option?.value || "")
            .toLocaleLowerCase("pl")
            .includes(query.toLocaleLowerCase("pl"))
        }
        onChange={(v) => update(key, v.slice(0, 200))}
      >
        <Input aria-label={label} data-field={key} />
      </AutoComplete>,
    );
  };
  const select = (
    key: keyof AllegroDraft,
    label: string,
    options: { value: string; label: string }[],
    disabled = false,
    extra?: string,
  ) =>
    item(
      key,
      label,
      <Select
        aria-label={label}
        data-field={key}
        className="w-full"
        disabled={disabled || busy}
        value={String(draft[key] || "") || undefined}
        placeholder="Wybierz"
        options={options}
        onChange={(value) => update(key, value)}
      />,
      extra,
    );
  const setting = (key: keyof AllegroDraft, label: string, type: string) => {
    const options = (state.settings?.[type] || []).map((x) => ({
      value: x.id,
      label: x.name,
    }));
    const value = String(draft[key] || "");
    if (value && !options.some((o) => o.value === value))
      options.push({ value, label: `Zapisane ustawienie (${value})` });
    if (key === "responsiblePersonId") options.unshift({ value: "", label: "Bez osoby odpowiedzialnej" });
    return select(key, label, options, !state.settings?.[type]?.length && !value);
  };
  const templates = state.templates.map((t) => ({
    value: t.id,
    label: t.name,
  }));
  if (
    draft.offerTemplate &&
    !templates.some((t) => t.value === draft.offerTemplate!.id)
  )
    templates.push({
      value: draft.offerTemplate.id,
      label: `${draft.offerTemplate.name} (zapisany w szkicu)`,
    });
  return (
    <article
      data-product-id={draft.productId}
      role="listitem"
      className="min-w-0"
    >
      <Card styles={{ body: { padding: 20 } }}>
        {notice && (
          <Alert
            data-offer-feedback
            data-error={notice.error}
            className="!mb-4 [overflow-wrap:anywhere]"
            type={notice.error ? "error" : notice.run ? "warning" : "info"}
            role={notice.error ? "alert" : "status"}
            showIcon
            message={tableError ? "Publikacja wstrzymana — tabela w opisie oferty" : notice.message}
            description={tableError ? (
              <div className="flex flex-col gap-2">
                <span>Usuń całą tabelę z opisu produktu lub zastąp ją tekstem. Jeśli używasz szablonu, sprawdź też jego treść. Zapisz zmiany, odśwież produkt i ponownie otwórz formularz.</span>
                <details>
                  <summary className="cursor-pointer font-medium">Szczegóły błędu</summary>
                  <div className="mt-1">{notice.message}</div>
                </details>
              </div>
            ) : notice.run ? (
              <Button disabled={busy} onClick={notice.run}>Utwórz nową ofertę</Button>
            ) : undefined}
          />
        )}
        <Form layout="vertical" disabled={busy} component="div">
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_140px_160px]">
            <div className="flex min-w-0 items-center gap-3">
              {product?.images?.[0]?.url && (
                <img
                  className="size-16 shrink-0 rounded-md border border-[var(--border)] object-contain"
                  src={product.images[0].url}
                  alt=""
                />
              )}
              <div className="min-w-0">
                <Typography.Text strong className="!block break-words">
                  {product?.name || draft.title}
                </Typography.Text>
                <Typography.Text type="secondary">
                  SKU {draft.sku || "—"}
                </Typography.Text>
                <div className="mt-2">
                  <Tag>
                    {draft.allegroProductId
                      ? "Wybrano produkt Allegro"
                      : draft.ean
                        ? "Powiązanie przez EAN / GTIN"
                        : "Brak EAN / GTIN"}
                  </Tag>
                </div>
              </div>
            </div>
            {item(
              "quantity",
              "Ilość",
              <InputNumber
                aria-label="Ilość"
                data-field="quantity"
                className="!w-full"
                min={0}
                precision={0}
                value={draft.quantity}
                onChange={(v) => update("quantity", v)}
              />,
            )}
            {input("price", "Cena (PLN)")}
          </div>
          <Collapse
            activeKey={expanded}
            onChange={(keys) =>
              setExpanded(Array.isArray(keys) ? keys : [keys])
            }
            items={[
              {
                key: "details",
                forceRender: true,
                label: "Parametry i dane oferty",
                children: (
                  <>
                    <div className={grid}>
                      {input("title", "Tytuł oferty", 200)}
                      {item("categoryId", "Kategoria Allegro",
                        <AllegroCategorySelect value={draft.categoryId} title={draft.title}
                          expanded={expanded.includes("details")} onChange={id => update("categoryId", id)} />,
                      )}
                      {input("ean", "EAN / GTIN", 50)}
                      {select("condition", "Stan produktu", [
                        { value: "new", label: "Nowy" },
                        { value: "used", label: "Używany" },
                        { value: "refurbished", label: "Odnowiony" },
                      ])}
                      {manufacturer("manufacturer", "Producent")}
                      {manufacturer("manufacturerCode", "Kod producenta")}
                      {input("sku", "SKU", 100)}
                      {setting(
                        "shippingRatesId",
                        "Cennik wysyłki",
                        "shippingRates",
                      )}
                      {setting("responsiblePersonId", "Osoba odpowiedzialna (GPSR)", "responsiblePersons")}
                      {setting(
                        "returnPolicyId",
                        "Warunki zwrotów",
                        "returnPolicies",
                      )}
                      {setting(
                        "warrantyId",
                        "Warunki reklamacji",
                        "impliedWarranties",
                      )}
                      {select(
                        "handlingTime",
                        "Czas wysyłki",
                        draft.handlingTime &&
                          !times.some((t) => t.value === draft.handlingTime)
                          ? [
                              ...times,
                              {
                                value: draft.handlingTime,
                                label: `Zapisany czas (${draft.handlingTime})`,
                              },
                            ]
                          : times,
                      )}
                      {item(
                        "responsibleProducerName",
                        "Producent odpowiedzialny (GPSR)",
                        <AutoComplete
                          className="w-full"
                          options={state.settings?.responsibleProducers?.map(({name}) => ({value:name}))}
                          filterOption={(phrase, option) => String(option?.value).toLocaleLowerCase("pl").includes(phrase.toLocaleLowerCase("pl"))}
                          value={draft.responsibleProducerName || ""}
                          onChange={value => update("responsibleProducerName", value.slice(0, 50))}
                        >
                          <Input aria-label="Producent odpowiedzialny (GPSR)" data-field="responsibleProducerName" maxLength={50} placeholder="Wybierz lub wpisz nazwę z Allegro" />
                        </AutoComplete>,
                      )}
                      {item(
                        "offerTemplate",
                        "Szablon oferty",
                        <Select
                          aria-label="Szablon oferty"
                          data-field="offerTemplate"
                          value={draft.offerTemplate?.id || ""}
                          options={[
                            {
                              value: "",
                              label: "Bez szablonu — opis z produktu",
                            },
                            ...templates,
                          ]}
                          onChange={(v) =>
                            update(
                              "offerTemplate",
                              structuredClone(
                                state.templates.find((t) => t.id === v) ||
                                  (v ? draft.offerTemplate : null),
                              ),
                            )
                          }
                        />,
                        state.templateError ||
                          (!templates.length
                            ? "Brak aktywnych szablonów. Dodaj je w zakładce Szablony ofert."
                            : undefined),
                      )}
                    </div>
                    <Parameters
                      draft={draft}
                      update={update}
                      busy={busy}
                      issues={issues}
                      clearIssue={(id) => setIssues(current => current.filter(issue => issue !== id))}
                      onDefinitions={(items) => {
                        setDefinitions(items || []);
                        if (items) state.categories.set(draft.productId, { category: draft.categoryId, definitions: items });
                        else state.categories.delete(draft.productId);
                      }}
                    />
                    <ProductMatch draft={draft} update={update} busy={busy} />
                  </>
                ),
              },
            ]}
          />
        </Form>
      </Card>
    </article>
  );
}
function Parameters({
  draft,
  update,
  busy,
  onDefinitions,
  issues,
  clearIssue,
}: {
  draft: AllegroDraft;
  update: (key: keyof AllegroDraft, value: any) => void;
  busy: boolean;
  onDefinitions: (definitions?: AllegroParameterDefinition[]) => void;
  issues: string[];
  clearIssue: (id: string) => void;
}) {
  const [definitions, setDefinitions] = useState<AllegroParameterDefinition[]>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const load = async () => {
    const sequence = ++request.current;
    setDefinitions([]);
    onDefinitions();
    setError("");
    if (!/^\d+$/.test(draft.categoryId)) { setLoading(false); return; }
    const category = draft.categoryId;
    setLoading(true);
    try {
      const response = await authenticatedFetch(
        `/v1/admin/allegro/categories/${category}/parameters`,
      );
      const data = await response.json();
      if (!response.ok || !Array.isArray(data?.parameters))
        throw Error(data?.error || "Nie udało się pobrać parametrów.");
      if (sequence === request.current && category === draft.categoryId) {
        setDefinitions(data.parameters);
        onDefinitions(data.parameters);
      }
    } catch (e) {
      if (sequence === request.current) setError((e as Error).message);
    } finally {
      if (sequence === request.current) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, [draft.categoryId, draft.productId]);
  const change = (
    d: AllegroParameterDefinition,
    value: Partial<AllegroParameter>,
  ) => {
    draft.parameterCategoryId = draft.categoryId;
    clearIssue(parameterField(d));
    update("parameters", [
      ...(draft.parameters || []).filter((p) => p.id !== d.id),
      {
        id: d.id,
        name: d.name,
        product: d.options?.describesProduct === true,
        ...value,
      },
    ]);
  };
  return (
    <section className="mt-4 border-t border-[var(--border)] pt-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Typography.Title level={5}>
          Parametry kategorii Allegro
        </Typography.Title>
        <Button
          loading={loading}
          disabled={busy || !/^\d+$/.test(draft.categoryId)}
          onClick={() => void load()}
        >
          Pobierz parametry
        </Button>
      </div>
      {!draft.categoryId && (
        <Alert
          type="info"
          showIcon
          message="Wybierz kategorię Allegro z listy, a parametry wczytają się automatycznie."
        />
      )}
      {error && <Alert type="error" showIcon message={error} />}
      <div className={grid}>
        {definitions
          .filter((d) => parameterField(d).startsWith("parameter-"))
          .map((d) => {
            const saved = draft.parameters?.find((p) => p.id === d.id);
            const label = `${d.name}${d.unit ? ` (${d.unit})` : ""}`;
            const multi = d.restrictions?.multipleChoices === true;
            const error = saved || issues.includes(parameterField(d)) ? parameterError(draft, d) : undefined;
            return (
              <Form.Item
                key={d.id}
                label={label}
                required={parameterRequired(d, draft)}
                validateStatus={error ? "error" : undefined}
                help={error}
              >
                {d.type === "dictionary" ? (
                  <>
                    <Select
                      aria-label={label}
                      allowClear
                      showSearch={multi || d.name.trim().toLocaleLowerCase("pl") === "producent części"}
                      optionFilterProp="label"
                      mode={multi ? "multiple" : undefined}
                      value={multi ? saved?.valuesIds : saved?.valuesIds?.[0]}
                      options={d.dictionary?.map((x) => ({
                        value: x.id,
                        label: x.value,
                      }))}
                      onChange={(v) =>
                        change(d, { valuesIds: Array.isArray(v) ? v : v ? [v] : [] })
                      }
                    />
                    {d.options?.customValuesEnabled &&
                      saved?.valuesIds?.includes(
                        d.options.ambiguousValueId || "",
                      ) && (
                        <Input
                          className="mt-2"
                          aria-label={`${d.name} - własna wartość`}
                          placeholder="Własna wartość"
                          value={saved.values?.[0] || ""}
                          onChange={(e) =>
                            change(d, {
                              valuesIds: saved.valuesIds,
                              values: [e.target.value],
                            })
                          }
                        />
                      )}
                  </>
                ) : d.restrictions?.range ? (
                  <div className="flex gap-2">
                    {(["from", "to"] as const).map((key, i) => (
                      <Input
                        key={key}
                        aria-label={`${d.name} - ${i ? "do" : "od"}`}
                        placeholder={i ? "Do" : "Od"}
                        value={saved?.rangeValue?.[key] || ""}
                        onChange={(e) =>
                          change(d, {
                            rangeValue: {
                              from: saved?.rangeValue?.from || "",
                              to: saved?.rangeValue?.to || "",
                              [key]: e.target.value.replace(",", "."),
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                ) : (d.restrictions?.allowedNumberOfValues || 1) > 1 ? (
                  <Input.TextArea
                    aria-label={label}
                    placeholder="Każda wartość w osobnym wierszu"
                    value={saved?.values?.join("\n") || ""}
                    onChange={(e) =>
                      change(d, {
                        values: e.target.value
                          .split("\n")
                          .map((v) => ["integer", "float"].includes(d.type) ? v.replace(",", ".") : v),
                      })
                    }
                  />
                ) : (
                  <Input
                    aria-label={label}
                    maxLength={d.restrictions?.maxLength}
                    value={saved?.values?.[0] || ""}
                    onChange={(e) =>
                      change(d, {
                        values: [
                          ["integer", "float"].includes(d.type)
                            ? e.target.value.replace(",", ".")
                            : e.target.value,
                        ],
                      })
                    }
                  />
                )}
              </Form.Item>
            );
          })}
      </div>
    </section>
  );
}
function ProductMatch({
  draft,
  update,
  busy,
}: {
  draft: AllegroDraft;
  update: (key: keyof AllegroDraft, value: any) => void;
  busy: boolean;
}) {
  const [query, setQuery] = useState(draft.ean || draft.title),
    [mode, setMode] = useState(draft.ean ? "GTIN" : ""),
    [results, setResults] = useState<
      { id: string; name: string; categoryId: string }[]
    >([]),
    [loading, setLoading] = useState(false),
    [status, setStatus] = useState("");
  const search = async () => {
    setLoading(true);
    setResults([]);
    try {
      const response = await authenticatedFetch(
        `/v1/admin/allegro/catalog/products?${new URLSearchParams({ phrase: query.trim(), mode })}`,
      );
      const data = await response.json();
      if (!response.ok || !Array.isArray(data?.products))
        throw Error(data?.error || "Nie udało się wyszukać produktów.");
      setResults(data.products);
      setStatus(
        data.products.length
          ? `Wyniki: ${data.products.length}. Porównaj nazwę i kategorię.`
          : "Brak wyników. Spróbuj wyszukać po nazwie lub innym EAN.",
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  return (
    <section className="mt-4 border-t border-[var(--border)] pt-4">
      <Typography.Title level={5}>
        Wyszukaj produkt w katalogu Allegro
      </Typography.Title>
      <div className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
        <Input
          aria-label="Wyszukaj produkt w katalogu Allegro"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          aria-label="Szukaj według"
          value={mode}
          onChange={setMode}
          options={[
            { value: "GTIN", label: "EAN / GTIN" },
            { value: "", label: "Nazwa produktu" },
          ]}
        />
        <Button
          icon={<SearchOutlined />}
          loading={loading}
          disabled={busy}
          onClick={() => void search()}
        >
          Szukaj w Allegro
        </Button>
      </div>
      <p role="status" className="my-3">
        {status}
      </p>
      <div className="grid gap-2">
        {results.map((p) => (
          <Button
            key={p.id}
            className="!h-auto !whitespace-normal !text-left"
            onClick={() => {
              update("categoryId", p.categoryId);
              update("allegroProductId", p.id);
              setResults([]);
            }}
          >
            {p.name} · kategoria {p.categoryId}
          </Button>
        ))}
      </div>
      {draft.allegroProductId && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Tag>Wybrany produkt: {draft.allegroProductId}</Tag>
          <Button onClick={() => update("allegroProductId", "")}>
            Usuń dopasowanie
          </Button>
        </div>
      )}
    </section>
  );
}
