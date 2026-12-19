import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Tag,
  Typography,
} from "antd";
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  PictureOutlined,
} from "@ant-design/icons";

type Offer = {
  id: string;
  name: string;
  sku: string;
  price: number;
  quantity: number;
  status: "draft" | "active" | "ended";
  description: string;
  [key: string]: unknown;
};
const grid = "grid min-w-0 grid-cols-1 gap-x-5 md:grid-cols-2 xl:grid-cols-3";
const handlingOptions: [string, string][] = [
  ["1", "24 godziny"],
  ["2", "2 dni"],
  ["3", "3 dni"],
  ["7", "7 dni"],
];

export default function EbayListingEditor({
  offer,
  onCancel,
  onSave,
  demo = true,
  saving = false,
}: {
  offer: Offer;
  demo?: boolean;
  saving?: boolean;
  onCancel: () => void;
  onSave: (offer: Offer) => boolean | Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Offer>({
    condition: "new",
    handlingDays: "2",
    ...offer,
  });
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [modal, contextHolder] = Modal.useModal();
  const editor = useRef<HTMLElement>(null);
  const actionBar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = actionBar.current;
    if (!bar) return;
    const observer = new ResizeObserver(() =>
      editor.current?.style.setProperty(
        "--listing-actions-height",
        `${bar.getBoundingClientRect().height + 16}px`,
      ),
    );
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const update = (key: string, value: unknown) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };
  const cancel = () =>
    dirty
      ? modal.confirm({
          title: "Odrzucić niezapisane zmiany?",
          okText: "Odrzuć zmiany",
          cancelText: "Wróć do edycji",
          onOk: onCancel,
        })
      : onCancel();
  const field = (key: string, label: string, className = "") => (
    <Form.Item label={label} className={className}>
      <Input
        aria-label={label}
        value={String(draft[key] ?? "")}
        maxLength={key === "name" ? 80 : undefined}
        onChange={(event) => update(key, event.target.value)}
      />
    </Form.Item>
  );
  const number = (key: "quantity" | "price", label: string) => (
    <Form.Item label={label}>
      <InputNumber
        aria-label={label}
        className="!w-full"
        min={0}
        step={key === "price" ? 0.01 : 1}
        value={typeof draft[key] === "number" ? draft[key] : null}
        onChange={(value) => update(key, value)}
      />
    </Form.Item>
  );
  const select = (
    key: string,
    label: string,
    values: [string, string][],
    disabled = false,
  ) => (
    <Form.Item label={label}>
      <Select
        aria-label={label}
        value={String(draft[key] ?? "")}
        disabled={disabled}
        onChange={(value) => update(key, value)}
        options={values.map(([value, name]) => ({ value, label: name }))}
      />
    </Form.Item>
  );
  const unavailable = (key: string, label: string) =>
    select(key, label, [["", "Niedostępne"]], true);
  function validate() {
    const errors = [
      !draft.name.trim() || draft.name.length > 80
        ? "Tytuł: wpisz od 1 do 80 znaków."
        : "",
      !Number.isFinite(draft.price) || draft.price <= 0
        ? "Cena: podaj wartość większą od zera."
        : "",
      !Number.isInteger(draft.quantity) || draft.quantity < 0
        ? "Ilość: podaj nieujemną liczbę całkowitą."
        : "",
    ].filter(Boolean);
    setInvalid(!!errors.length);
    setFeedback(
      errors.join(" ") ||
        "Podstawowe dane są poprawne. Wymagania kategorii eBay wymagają osobnego sprawdzenia.",
    );
    if (errors.length) setExpanded(true);
    return !errors.length;
  }
  async function save(publish = false) {
    if (saving || (publish && !demo) || !validate()) return;
    if (publish && draft.quantity < 1) {
      setInvalid(true);
      setFeedback(
        "Do symulacji publikacji potrzebna jest ilość większa od zera.",
      );
      return;
    }
    await onSave({ ...draft, status: publish ? "active" : draft.status });
  }
  return (
    <section
      ref={editor}
      data-editor
      aria-label="Formularz wystawiania eBay"
      className="grid min-w-0 gap-5 pb-[var(--listing-actions-height,160px)]"
    >
      {contextHolder}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="link" icon={<ArrowLeftOutlined />} onClick={cancel}>
          Wróć do produktów
        </Button>
        <Typography.Text>Oferty: 1</Typography.Text>
      </div>
      {bulk && (
        <Card
          title="Operacje na szkicu w formularzu"
          extra={<Button onClick={() => setBulk(false)}>Gotowe</Button>}
        >
          <Typography.Paragraph type="secondary">
            Zmiany dotyczą obecnie edytowanej oferty.
          </Typography.Paragraph>
          <Form layout="vertical" component="div" className={grid}>
            {field("category", "ID kategorii eBay")}
            {number("quantity", "Ilość")}
            {number("price", "Cena stała")}
          </Form>
        </Card>
      )}
      <div data-offer-cards role="list" aria-label="Edytowane oferty">
        <Card role="listitem" styles={{ body: { padding: 20 } }}>
          <Form
            layout="vertical"
            component="div"
            className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_140px_160px_auto]"
          >
            <div className="flex min-w-0 items-center gap-3">
              {typeof offer.imageUrl === "string" && offer.imageUrl ? (
                <img
                  src={offer.imageUrl}
                  alt=""
                  className="size-16 shrink-0 rounded-md border border-[var(--border)] object-contain"
                />
              ) : (
                <PictureOutlined className="text-3xl text-[var(--muted)]" />
              )}
              <div className="min-w-0 break-words">
                <Typography.Text strong className="!block break-words">
                  {offer.name}
                </Typography.Text>
                <Typography.Text type="secondary" className="!block">
                  SKU {offer.sku || "—"}
                </Typography.Text>
                <div className="mt-2">
                  <Tag>
                    {draft.ean
                      ? "Powiązanie przez EAN / GTIN"
                      : "Brak EAN / GTIN"}
                  </Tag>
                </div>
              </div>
            </div>
            {number("quantity", "Ilość")}
            {number("price", `Cena (${String(draft.currency || "PLN")})`)}
            <Button
              danger
              type="text"
              icon={<DeleteOutlined />}
              onClick={cancel}
            >
              Usuń
            </Button>
          </Form>
          <Collapse
            activeKey={expanded ? ["details"] : []}
            onChange={(keys) => setExpanded(keys.includes("details"))}
            items={[
              {
                key: "details",
                label: "Parametry i dane oferty",
                children: (
                  <Form layout="vertical" component="div" className={grid}>
                    {field("manufacturer", "Producent")}
                    {field("manufacturerCode", "Kod producenta")}
                    {field("name", "Tytuł oferty")}
                    {field("category", "ID kategorii eBay")}
                    {field("ean", "EAN / GTIN")}
                    {select("condition", "Stan produktu", [
                      ["", "Wybierz stan"],
                      ["new", "Nowy"],
                      ["used", "Używany"],
                      ["refurbished", "Odnowiony"],
                    ])}
                    <Alert
                      className="!mb-5 md:col-span-2 xl:col-span-3"
                      type="info"
                      showIcon
                      message="Parametry kategorii eBay nie są jeszcze pobierane."
                    />
                    {field("sku", "SKU")}
                    {unavailable("shippingRatesId", "Cennik wysyłki")}
                    {select(
                      "offerTemplate",
                      "Szablon oferty",
                      [["", "Opis i zdjęcia produktu"]],
                      true,
                    )}
                    {unavailable("returnPolicyId", "Warunki zwrotów")}
                    {unavailable("warrantyId", "Warunki reklamacji")}
                    {select("handlingDays", "Wysyłka w ciągu", handlingOptions)}
                    {field(
                      "responsibleProducerName",
                      "Producent odpowiedzialny (GPSR)",
                    )}
                    <Form.Item
                      label="Opis oferty"
                      className="md:col-span-2 xl:col-span-3"
                    >
                      <Input.TextArea
                        aria-label="Opis oferty"
                        rows={6}
                        value={draft.description}
                        onChange={(event) =>
                          update("description", event.target.value)
                        }
                      />
                    </Form.Item>
                  </Form>
                ),
              },
            ]}
          />
          {feedback && (
            <Alert
              className="!m-5"
              type={invalid ? "error" : "info"}
              showIcon
              role="status"
              message={feedback}
            />
          )}
        </Card>
      </div>
      <Collapse
        defaultActiveKey={["common"]}
        items={[
          {
            key: "common",
            label: "Ustawienia wspólne aukcji",
            children: (
              <>
                <Alert
                  className="!mb-5"
                  type="info"
                  showIcon
                  message={
                    demo
                      ? "Demo eBay — ustawienia konta nie są pobierane. Zmiany zapisują się tylko w tej przeglądarce."
                      : "Szkic jest zapisywany na serwerze. Pobieranie ustawień konta i publikacja eBay nie są jeszcze dostępne."
                  }
                />
                <Form layout="vertical" component="div">
                  <div className={grid}>
                    {select("unit", "Jednostka", [["", "Sztuk"]], true)}
                    {select(
                      "duration",
                      "Czas trwania",
                      [["", "Do wyczerpania"]],
                      true,
                    )}
                    <Form.Item label="Data rozpoczęcia">
                      <Radio.Group value="now" aria-label="Data rozpoczęcia">
                        <div className="flex flex-col gap-2">
                          <Radio value="now">Wystaw teraz</Radio>
                          <Radio value="scheduled" disabled>
                            Rozpocznij w określonym momencie
                          </Radio>
                        </div>
                      </Radio.Group>
                    </Form.Item>
                    {select(
                      "interval",
                      "Odstęp czasowy",
                      [["", "Wystaw jednocześnie"]],
                      true,
                    )}
                    {select("handlingDays", "Wysyłka w ciągu", handlingOptions)}
                    {unavailable("paymentPolicy", "Płatność")}
                    {unavailable("shippingRatesId", "Cennik wysyłki")}
                    {unavailable("warrantyId", "Warunki reklamacji")}
                    {unavailable("guarantee", "Informacje o gwarancji")}
                    {unavailable("returnPolicyId", "Warunki zwrotów")}
                    {unavailable("extras", "Usługi dodatkowe")}
                    {unavailable("sync", "Synchronizacja stanu")}
                  </div>
                  {field(
                    "responsibleProducerName",
                    "Producent odpowiedzialny (GPSR)",
                  )}
                  <Form.Item label="Informacje o bezpieczeństwie">
                    <Input.TextArea
                      aria-label="Informacje o bezpieczeństwie"
                      rows={6}
                      maxLength={5000}
                      value={String(draft.safetyInformation || "")}
                      onChange={(event) =>
                        update("safetyInformation", event.target.value)
                      }
                    />
                  </Form.Item>
                  <Form.Item>
                    <Checkbox disabled>
                      Wznawiaj ofertę automatycznie po zakończeniu (niedostępne)
                    </Checkbox>
                  </Form.Item>
                  <Button
                    className="max-w-full !h-auto !whitespace-normal"
                    onClick={() => {
                      setInvalid(false);
                      setFeedback(
                        "Ustawienia są zastosowane do jednej edytowanej oferty. Zapisz szkic, aby je zachować.",
                      );
                    }}
                  >
                    Zastosuj ustawienia do wszystkich ofert
                  </Button>
                </Form>
              </>
            ),
          },
        ]}
      />
      <Card
        ref={actionBar}
        className="!fixed !bottom-0 !left-[var(--sidebar-width)] !right-0 !z-50 max-[900px]:!left-0"
        styles={{ body: { padding: 16 } }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Typography.Text strong className="!block">
              {dirty ? "Niezapisane zmiany" : "Szkic oferty"}
            </Typography.Text>
            <Typography.Text type="secondary">
              Oferty: 1 · {demo ? "Demo eBay" : "Szkic eBay"}
            </Typography.Text>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setBulk(!bulk)}>
              Wypełnij parametry w ofertach
            </Button>
            <Button onClick={validate}>Pokaż błędne</Button>
            <Button loading={saving} onClick={() => void save()}>
              Zapisz szkice
            </Button>
            <Button
              type="primary"
              disabled={!demo || saving}
              title={
                demo ? undefined : "Publikacja eBay nie jest jeszcze dostępna"
              }
              onClick={() =>
                modal.confirm({
                  title: "Symulacja publikacji eBay",
                  content:
                    "Oferta zmieni status wyłącznie w tej przeglądarce. Nic nie zostanie wysłane do eBay.",
                  okText: "Symuluj publikację",
                  cancelText: "Anuluj",
                  onOk: () => save(true),
                })
              }
            >
              Wystaw oferty
            </Button>
          </div>
        </div>
      </Card>
    </section>
  );
}
