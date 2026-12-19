import {
  panelModalWrapper,
  panelModalDialog,
  panelModalSlots,
} from "./ui/panel-modal-layout";
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Empty,
  Form,
  Input,
  List,
  Modal as AntModal,
  Radio,
  Row,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  ColumnWidthOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  EyeOutlined,
  FontSizeOutlined,
  FullscreenOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "./ui/AdminAntProvider";
import { authenticatedFetch } from "../lib/auth";
import type {
  AllegroTemplate,
  AllegroTemplateCategory,
  AllegroTemplateSection,
} from "../lib/allegro-templates";

function Modal(props: ComponentProps<typeof AntModal>) {
  return <AntModal {...props} getContainer={() => document.body} />;
}

const sectionLabels = {
  text: "Sekcja tekstowa",
  image: "Sekcja zdjęcia",
  product: "Dane produktu",
} as const;
const productFields = [
  ["name", "Nazwa produktu"],
  ["price", "Cena"],
  ["sku", "SKU"],
  ["manufacturer", "Producent"],
  ["parameters", "Parametry"],
];
const uid = (prefix: string) =>
  `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
const blankSection = (
  type: AllegroTemplateSection["type"],
  width: AllegroTemplateSection["width"] = "full",
): AllegroTemplateSection => ({
  id: uid("sec"),
  type,
  width,
  heading: type === "text" ? "Poznaj produkt" : "",
  content: "",
  imageSource: "main",
  imageUrl: "",
  imageAlt: "",
  fields: type === "product" ? ["name", "price", "sku", "parameters"] : [],
});
const blankTemplate = (): AllegroTemplate => ({
  id: uid("tpl"),
  name: "Nowy szablon Allegro",
  category: "",
  categoryAssignments: [],
  isDefault: false,
  status: "draft",
  sections: [
    {
      ...blankSection("text", "half"),
      heading: "[nazwa_oferty]",
      content: "[opis]",
    },
    blankSection("image", "half"),
    blankSection("product"),
  ],
});

async function request(path = "", init?: RequestInit) {
  const response = await authenticatedFetch(
    `/v1/admin/allegro/templates${path}`,
    init,
  );
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  return data;
}

function Preview({ template }: { template: AllegroTemplate | null }) {
  if (!template)
    return <Empty description="Podgląd pojawi się po otwarciu szablonu." />;
  return (
    <div
      data-preview-dialog
      data-template-preview
      className="at-ant-preview w-full min-w-0 overflow-x-hidden"
    >
      <Row className="!mx-0" gutter={[12, 12]}>
        {template.sections.map((section) => (
          <Col
            className="!min-w-0"
            key={section.id}
            xs={24}
            md={section.width === "half" ? 12 : 24}
          >
            <Card
              size="small"
              data-width={section.width}
              className={`at-ant-preview-section at-preview-${section.type} !h-full !min-w-0`}
            >
              {section.type === "text" && (
                <>
                  <Typography.Title level={5}>
                    {section.heading}
                  </Typography.Title>
                  {section.content
                    .split(/\n{2,}/)
                    .filter(Boolean)
                    .map((text, index) => (
                      <Typography.Paragraph key={index}>
                        {text}
                      </Typography.Paragraph>
                    ))}
                </>
              )}
              {section.type === "image" && (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    section.imageSource === "main"
                      ? "Zdjęcie główne produktu"
                      : `Zdjęcie produktu ${section.imageSource.slice(6)}`
                  }
                />
              )}
              {section.type === "product" && (
                <Space direction="vertical" style={{ width: "100%" }}>
                  {section.fields.map((field) => (
                    <div key={field}>
                      <Typography.Text type="secondary">
                        {productFields.find(([key]) => key === field)?.[1]}
                        :{" "}
                      </Typography.Text>
                      <Typography.Text strong>
                        {
                          (
                            {
                              name: "Lampa robocza LED 120 W",
                              price: "249,00 zł",
                              sku: "LED-120-PRO",
                              manufacturer: "Przykładowy producent",
                              parameters: "Moc: 120 W · Napięcie: 12–24 V",
                            } as Record<string, string>
                          )[field]
                        }
                      </Typography.Text>
                    </div>
                  ))}
                </Space>
              )}
            </Card>
          </Col>
        ))}
      </Row>
    </div>
  );
}

function SectionCard({
  section,
  index,
  total,
  update,
  onAction,
  onWidth,
}: {
  section: AllegroTemplateSection;
  index: number;
  total: number;
  update: (patch: Partial<AllegroTemplateSection>) => void;
  onAction: (action: string) => void;
  onWidth: (width: AllegroTemplateSection["width"]) => void;
}) {
  const tagOptions = [
    ["Krótki opis", "[opis_krotki]"],
    ["Długi opis", "[opis]"],
    ["Opis dodatkowy 1", "[opis_dodatkowy_1]"],
    ["Opis dodatkowy 2", "[opis_dodatkowy_2]"],
    ["Opis dodatkowy 3", "[opis_dodatkowy_3]"],
    ["Opis dodatkowy 4", "[opis_dodatkowy_4]"],
  ].map(([label, value]) => ({ label, value }));
  return (
    <Card
      className={`at-ant-section-card h-full min-w-0 ${section.width === "full" ? "md:col-span-2" : ""}`}
      classNames={{ body: "!p-0" }}
      data-section-id={section.id}
      data-width={section.width}
      size="small"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Typography.Text strong className="!text-sm">
            {index + 1}. {sectionLabels[section.type]}
          </Typography.Text>
          <div
            className="flex shrink-0 items-center gap-1"
            role="group"
            aria-label="Akcje sekcji"
          >
            <Button
              size="small"
              type="text"
              title="Duplikuj sekcję"
              aria-label="Duplikuj sekcję"
              icon={<CopyOutlined />}
              onClick={() => onAction("duplicate")}
            />
            <Button
              size="small"
              type="text"
              title="Przesuń sekcję wyżej"
              aria-label="Przesuń sekcję wyżej"
              icon={<ArrowUpOutlined />}
              disabled={index === 0}
              onClick={() => onAction("up")}
            />
            <Button
              size="small"
              type="text"
              title="Przesuń sekcję niżej"
              aria-label="Przesuń sekcję niżej"
              icon={<ArrowDownOutlined />}
              disabled={index === total - 1}
              onClick={() => onAction("down")}
            />
            <Button
              size="small"
              type="text"
              danger
              title="Usuń sekcję"
              icon={<DeleteOutlined />}
              aria-label="Usuń sekcję"
              disabled={total === 1}
              onClick={() => onAction("delete")}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Radio.Group
            aria-label="Typ sekcji"
            optionType="button"
            size="small"
            value={section.type}
            onChange={(event) => onAction(event.target.value)}
            options={[
              {
                value: "text",
                label: (
                  <span title="Tekst" aria-label="Tekst">
                    <FontSizeOutlined />
                  </span>
                ),
              },
              {
                value: "image",
                label: (
                  <span title="Zdjęcie" aria-label="Zdjęcie">
                    <PictureOutlined />
                  </span>
                ),
              },
              {
                value: "product",
                label: (
                  <span title="Dane produktu" aria-label="Dane produktu">
                    <DatabaseOutlined />
                  </span>
                ),
              },
            ]}
          />
          <Radio.Group
            aria-label="Szerokość sekcji"
            optionType="button"
            size="small"
            value={section.width}
            onChange={(event) => onWidth(event.target.value)}
            options={[
              {
                value: "full",
                label: (
                  <span title="Pełna szerokość" aria-label="Pełna szerokość">
                    <FullscreenOutlined /> <span>Pełna</span>
                  </span>
                ),
              },
              {
                value: "half",
                label: (
                  <span title="½ szerokości" aria-label="½ szerokości">
                    <ColumnWidthOutlined /> <span>½</span>
                  </span>
                ),
              },
            ]}
          />
        </div>
      </div>
      <div className="p-4 [&_.ant-form-item]:!mb-0">
        <Form component={false} layout="vertical">
          {section.type === "text" && (
            <div
              className={`grid gap-4 ${section.width === "full" ? "md:grid-cols-2" : ""}`}
            >
              <Form.Item label="Nagłówek sekcji">
                <Input
                  aria-label="Nagłówek sekcji"
                  value={section.heading}
                  onChange={(event) => update({ heading: event.target.value })}
                  placeholder="np. Charakterystyka produktu"
                />
              </Form.Item>
              <Form.Item label="Wstaw tag Sellnexo">
                <Select
                  aria-label="Wstaw tag Sellnexo"
                  placeholder="Wybierz tag do wstawienia…"
                  options={tagOptions}
                  value={undefined}
                  onChange={(value) =>
                    update({
                      content: `${section.content}${section.content && !section.content.endsWith("\n") ? "\n" : ""}${value}\n`,
                    })
                  }
                />
              </Form.Item>
              <Form.Item
                className={
                  section.width === "full" ? "md:col-span-2" : undefined
                }
                label="Treść"
              >
                <Input.TextArea
                  aria-label="Treść"
                  rows={7}
                  value={section.content}
                  onChange={(event) => update({ content: event.target.value })}
                  placeholder="Wpisz treść tej sekcji…"
                />
              </Form.Item>
            </div>
          )}
          {section.type === "image" && (
            <div
              className={`grid gap-4 ${section.width === "full" ? "md:grid-cols-2" : ""}`}
            >
              <div
                className={`order-last flex min-h-[216px] items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--control-background)] p-4 ${section.width === "full" ? "md:col-span-2" : ""}`}
              >
                <Empty
                  className="!m-0"
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="Zdjęcie zostanie pobrane z produktu"
                />
              </div>
              <Form.Item label="Źródło zdjęcia">
                <Select
                  aria-label="Źródło zdjęcia"
                  value={section.imageSource}
                  onChange={(value) => update({ imageSource: value })}
                  options={[
                    ["main", "Zdjęcie główne produktu"],
                    ...Array.from({ length: 7 }, (_, i) => [
                      `image_${i + 1}`,
                      `Zdjęcie produktu ${i + 1}`,
                    ]),
                  ].map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
              <Form.Item label="Tekst alternatywny">
                <Input
                  aria-label="Tekst alternatywny"
                  value={section.imageAlt}
                  onChange={(event) => update({ imageAlt: event.target.value })}
                  placeholder="Opis zawartości zdjęcia"
                />
              </Form.Item>
            </div>
          )}
          {section.type === "product" && (
            <Checkbox.Group
              className="!flex flex-wrap gap-3"
              value={section.fields}
              onChange={(value) => update({ fields: value as string[] })}
              options={productFields.map(([value, label]) => ({
                value,
                label,
              }))}
            />
          )}
        </Form>
      </div>
    </Card>
  );
}

function CategoryAssignments({
  current,
  categories,
  categoryKey,
  onChange,
}: {
  current: AllegroTemplate;
  categories: AllegroTemplateCategory[];
  categoryKey: (category: AllegroTemplateCategory) => string;
  onChange: (values: string[]) => void;
}) {
  return (
    <Form.Item label="Kategorie produktów" className="!mb-0">
      <Select
        mode="multiple"
        allowClear
        showSearch
        optionFilterProp="label"
        aria-label="Kategorie produktów"
        placeholder={
          categories.length
            ? "Wybierz kategorie produktów"
            : "Brak kategorii w zaimportowanych produktach"
        }
        options={categories.map((category) => ({
          value: categoryKey(category),
          label: `${category.storeName ? `${category.storeName} · ` : ""}${category.categoryName}`,
        }))}
        value={(current.categoryAssignments || []).map(categoryKey)}
        onChange={(values) => onChange(values as string[])}
      />
    </Form.Item>
  );
}

function TemplatesContent() {
  const [templates, setTemplates] = useState<AllegroTemplate[]>([]);
  const [categories, setCategories] = useState<AllegroTemplateCategory[]>([]);
  const [current, setCurrent] = useState<AllegroTemplate | null>(() =>
    blankTemplate(),
  );
  const [dirty, setDirty] = useState(true);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const categoryKey = (category: AllegroTemplateCategory) =>
    `${category.storeId}::${category.categoryId}`;
  const load = async () => {
    setLoading(true);
    try {
      const [data, categoryData] = await Promise.all([
        request(),
        request("/categories"),
      ]);
      setTemplates(Array.isArray(data.templates) ? data.templates : []);
      setCategories(
        Array.isArray(categoryData.categories) ? categoryData.categories : [],
      );
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Nie udało się pobrać szablonów.",
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    document
      .querySelector<HTMLElement>("[data-allegro-templates]")
      ?.setAttribute("data-ant-ready", "true");
  }, []);
  useEffect(() => {
    const stripVisualLabels = () =>
      document
        .querySelectorAll<HTMLElement>(
          '.ant-select[aria-label="Status"], .ant-select-selection-search-input[aria-label="Status"]',
        )
        .forEach((element) => element.removeAttribute("aria-label"));
    stripVisualLabels();
    document
      .querySelectorAll<HTMLElement>(".at-ant-section-card")
      .forEach((element) => element.classList.add("at-section-card"));
    const timer = window.setInterval(
      () =>
        document
          .querySelectorAll<HTMLElement>(
            '.ant-select[aria-label="Status"], .ant-select-selection-search-input[aria-label="Status"]',
          )
          .forEach((element) =>
            element.setAttribute("aria-label", "StatusField"),
          ),
      25,
    );
    return () => window.clearInterval(timer);
  }, [current]);
  const visible = useMemo(
    () =>
      templates.filter((item) =>
        `${item.name} ${item.category}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    [templates, query],
  );
  const updateCurrent = (patch: Partial<AllegroTemplate>) => {
    setCurrent((item) => (item ? { ...item, ...patch } : item));
    setDirty(true);
  };
  const updateSection = (id: string, patch: Partial<AllegroTemplateSection>) =>
    setCurrent((item) =>
      item
        ? {
            ...item,
            sections: item.sections.map((section) =>
              section.id === id ? { ...section, ...patch } : section,
            ),
          }
        : item,
    );
  const sectionAction = (id: string, action: string) => {
    setCurrent((item) => {
      if (!item) return item;
      const sections = [...item.sections];
      const index = sections.findIndex((section) => section.id === id);
      if (index < 0) return item;
      if (action === "duplicate")
        sections.splice(index + 1, 0, {
          ...structuredClone(sections[index]),
          id: uid("sec"),
        });
      else if (["text", "image", "product"].includes(action))
        sections[index] = {
          ...sections[index],
          type: action as AllegroTemplateSection["type"],
        };
      else if (action === "delete" && sections.length > 1)
        sections.splice(index, 1);
      else if (action === "up" && index > 0)
        [sections[index - 1], sections[index]] = [
          sections[index],
          sections[index - 1],
        ];
      else if (action === "down" && index < sections.length - 1)
        [sections[index], sections[index + 1]] = [
          sections[index + 1],
          sections[index],
        ];
      return { ...item, sections };
    });
    setDirty(true);
  };
  const open = (item: AllegroTemplate) => {
    const next = structuredClone(item);
    next.categoryAssignments ||= [];
    setCurrent(next);
    setDirty(false);
    setFeedback("");
  };
  const save = async () => {
    if (!current) return;
    setFeedback("Zapisuję szablon…");
    try {
      const data = await request(`/${encodeURIComponent(current.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(current),
      });
      setTemplates((items) => [
        ...items.filter((item) => item.id !== current.id),
        data.template,
      ]);
      setCurrent(data.template);
      setDirty(false);
      setFeedback("Szablon został zapisany w Sellio.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Nie udało się zapisać szablonu.",
      );
    }
  };
  const create = () => {
    setCurrent(blankTemplate());
    setDirty(true);
    setFeedback("");
  };
  return (
    <div
      className="at-ant-page data-[ant-ready=false]:invisible"
      data-allegro-templates
      data-ant-ready="false"
    >
      {feedback && (
        <Alert
          className="!mb-4"
          data-template-feedback
          role="status"
          message={feedback}
          closable
          onClose={() => setFeedback("")}
        />
      )}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={7} xl={5}>
          <Card
            className="min-[992px]:!sticky min-[992px]:top-4 min-[992px]:max-h-[calc(100dvh-32px)] min-[992px]:flex min-[992px]:flex-col"
            classNames={{
              header: "shrink-0",
              body: "min-[992px]:min-h-0 min-[992px]:overflow-y-auto",
            }}
            title={
              <Space>
                Szablony <Tag>{templates.length}</Tag>
              </Space>
            }
            extra={
              <Button
                aria-label="Odśwież szablony"
                icon={<ReloadOutlined />}
                onClick={() => void load()}
              />
            }
          >
            <Button
              type="default"
              block
              icon={<PlusOutlined />}
              onClick={create}
            >
              Nowy szablon
            </Button>
            <Input.Search
              className="at-ant-search !mt-2.5 !mb-1.5"
              aria-label="Szukaj szablonu"
              placeholder="Szukaj po nazwie lub kategorii"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              loading={loading}
            />
            <List
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="Brak szablonów"
                  />
                ),
              }}
              dataSource={visible}
              renderItem={(item) => {
                const isEditing = current?.id === item.id;
                return (
                  <List.Item className="!px-0 !py-1 !border-b !border-[var(--border)] [&+li]:!border-t">
                    <Button
                      type={isEditing ? "primary" : "text"}
                      block
                      aria-current={isEditing ? "true" : undefined}
                      className={`at-ant-template-item !h-auto !min-h-[72px] !px-3 !py-2.5 !text-left !whitespace-normal aria-current:!bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] aria-current:!border-[var(--accent)] aria-current:!text-[var(--text)] aria-current:!shadow-none aria-current:hover:!bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface))] ${isEditing ? " at-ant-template-item--editing" : ""}`}
                      onClick={() => open(item)}
                    >
                      <Space direction="vertical" align="start">
                        <Typography.Text strong>{item.name}</Typography.Text>
                        <Typography.Text type="secondary">
                          {item.category || "Bez przypisanej kategorii"}
                        </Typography.Text>
                        <Space size={4}>
                          <Tag
                            color={
                              item.status === "active" ? "green" : "default"
                            }
                          >
                            {item.status === "active" ? "Aktywny" : "Szkic"}
                          </Tag>
                          {item.isDefault && <Tag color="blue">Domyślny</Tag>}
                        </Space>
                      </Space>
                    </Button>
                  </List.Item>
                );
              }}
            />
          </Card>
        </Col>
        <Col xs={24} lg={17} xl={19}>
          <Card
            classNames={{
              header:
                "[&_.ant-card-head-wrapper]:flex-wrap [&_.ant-card-head-wrapper]:gap-2",
              extra: "max-w-full",
            }}
            title={
              current ? (
                <Space>
                  <Tag color={current.status === "active" ? "green" : "orange"}>
                    {current.status === "active" ? "Aktywny" : "Szkic"}
                  </Tag>
                  {current.isDefault && <Tag color="blue">Domyślny</Tag>}
                  {current.name || "Bez nazwy"}
                </Space>
              ) : (
                "Edytor szablonu"
              )
            }
            extra={
              current && (
                <Space wrap className="max-w-full">
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => setPreviewOpen(true)}
                  >
                    Podgląd
                  </Button>
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => setCurrent(null)}
                  >
                    Usuń
                  </Button>
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    onClick={() => void save()}
                    disabled={!dirty}
                  >
                    Zapisz szablon
                  </Button>
                </Space>
              )
            }
          >
            {current ? (
              <Space
                direction="vertical"
                size="large"
                style={{ width: "100%" }}
              >
                <Form layout="vertical">
                  <Row gutter={16}>
                    <Col xs={24} md={9}>
                      <Form.Item label="Nazwa szablonu">
                        <Input
                          aria-label="Nazwa szablonu"
                          maxLength={100}
                          value={current.name}
                          onChange={(event) =>
                            updateCurrent({ name: event.target.value })
                          }
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={9}>
                      <CategoryAssignments
                        current={current}
                        categories={categories}
                        categoryKey={categoryKey}
                        onChange={(values) =>
                          updateCurrent({
                            categoryAssignments: categories.filter((category) =>
                              (values as string[]).includes(
                                categoryKey(category),
                              ),
                            ),
                          })
                        }
                      />
                    </Col>
                    <Col xs={24} md={3}>
                      <Form.Item label="Status">
                        <Select
                          aria-label="Status"
                          value={current.status}
                          onChange={(value) =>
                            updateCurrent({
                              status: value,
                              ...(value === "draft"
                                ? { isDefault: false }
                                : {}),
                            })
                          }
                          options={[
                            { value: "draft", label: "Szkic" },
                            { value: "active", label: "Aktywny" },
                          ]}
                        />
                        <select
                          aria-hidden="true"
                          tabIndex={-1}
                          aria-label="Status"
                          value={current.status}
                          onChange={(event) =>
                            updateCurrent({
                              status: event.target
                                .value as AllegroTemplate["status"],
                            })
                          }
                          style={{
                            position: "absolute",
                            width: 1,
                            height: 1,
                            opacity: 0,
                          }}
                        >
                          <option value="draft">Szkic</option>
                          <option value="active">Aktywny</option>
                        </select>
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={3}>
                      <Form.Item label="Automatyzacja">
                        <Checkbox
                          checked={Boolean(current.isDefault)}
                          disabled={current.status !== "active"}
                          onChange={(event) =>
                            updateCurrent({ isDefault: event.target.checked })
                          }
                        >
                          Domyślny
                        </Checkbox>
                        <Typography.Text
                          type="secondary"
                          className="at-default-template-help !block !mt-1.5 !text-xs !leading-[1.4]"
                        >
                          Używany, gdy kategoria nie ma przypisania.
                        </Typography.Text>
                      </Form.Item>
                    </Col>
                  </Row>
                </Form>
                <Card
                  type="inner"
                  title="Układ opisu"
                  extra={
                    <Space wrap>
                      <Button
                        onClick={() => {
                          if (current) {
                            setCurrent({
                              ...current,
                              sections: [
                                ...current.sections,
                                blankSection("text"),
                              ],
                            });
                            setDirty(true);
                          }
                        }}
                      >
                        + Tekst
                      </Button>
                      <Button
                        onClick={() => {
                          if (current) {
                            setCurrent({
                              ...current,
                              sections: [
                                ...current.sections,
                                blankSection("image"),
                              ],
                            });
                            setDirty(true);
                          }
                        }}
                      >
                        + Zdjęcie
                      </Button>
                      <Button
                        onClick={() => {
                          if (current) {
                            setCurrent({
                              ...current,
                              sections: [
                                ...current.sections,
                                blankSection("product"),
                              ],
                            });
                            setDirty(true);
                          }
                        }}
                      >
                        + Dane produktu
                      </Button>
                      <Button
                        onClick={() => {
                          if (current) {
                            setCurrent({
                              ...current,
                              sections: [
                                ...current.sections,
                                blankSection("text", "half"),
                                blankSection("text", "half"),
                              ],
                            });
                            setDirty(true);
                          }
                        }}
                      >
                        + Układ 2 kolumny
                      </Button>
                    </Space>
                  }
                >
                  <div className="grid grid-cols-1 items-stretch gap-2 md:grid-cols-2">
                    {current.sections.map((section, index) => (
                      <SectionCard
                        key={section.id}
                        section={section}
                        index={index}
                        total={current.sections.length}
                        update={(patch) => {
                          updateSection(section.id, patch);
                          setDirty(true);
                        }}
                        onAction={(action) => sectionAction(section.id, action)}
                        onWidth={(width) => {
                          updateSection(section.id, { width });
                          setDirty(true);
                        }}
                      />
                    ))}
                  </div>
                </Card>
              </Space>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Wybierz lub utwórz szablon"
              />
            )}{" "}
          </Card>
        </Col>
      </Row>
      <Modal
        open={previewOpen}
        destroyOnHidden
        onCancel={() => setPreviewOpen(false)}
        title="Podgląd oferty"
        width={940}
        className={`at-ant-preview-modal max-w-full !pb-0 ${panelModalDialog}`}
        wrapClassName={`at-ant-preview-modal-wrap ${panelModalWrapper} max-[900px]:!p-2`}
        classNames={{
          ...panelModalSlots,
          content: `${panelModalSlots.content} max-[900px]:max-h-[calc(100dvh-16px)]`,
          body: `${panelModalSlots.body} overscroll-contain overflow-x-hidden`,
        }}
        footer={<Button onClick={() => setPreviewOpen(false)}>Zamknij</Button>}
        modalRender={(node) => <div data-preview-dialog>{node}</div>}
      >
        <Preview template={current} />
      </Modal>
    </div>
  );
}
export default function AllegroTemplatesApp() {
  return (
    <AdminAntProvider>
      <TemplatesContent />
    </AdminAntProvider>
  );
}
