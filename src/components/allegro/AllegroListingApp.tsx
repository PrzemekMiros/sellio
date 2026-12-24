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
  Typography,
} from "antd";
import {
  ArrowLeftOutlined,
  PlayCircleOutlined,
} from "@ant-design/icons";
import AdminAntProvider from "../ui/AdminAntProvider";
import { panelModalDialog, panelModalWrapper } from "../ui/panel-modal-layout";
import AllegroCatalogFilters from "./AllegroCatalogFilters";
import AllegroCatalogTable from "./AllegroCatalogTable";
import AllegroOfferEditor from "./AllegroOfferEditor";
import ListingSelect from "./ListingSelect";
import { initAllegroListing } from "../../lib/allegro-listing";
const options = (values: string[][]) =>
  values.map(([value, label]) => ({ value, label }));
function ListingContents() {
  const editor = useRef<HTMLElement>(null);
  const actionBar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = actionBar.current;
    if (!bar) return;
    const observer = new ResizeObserver(() => {
      editor.current?.style.setProperty('--listing-actions-height', `${bar.getBoundingClientRect().height + 16}px`);
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const [bulkForm] = Form.useForm();
  useEffect(() => {
    const reset = () => bulkForm.resetFields();
    window.addEventListener('allegro:editor-reset', reset);
    return () => window.removeEventListener('allegro:editor-reset', reset);
  }, [bulkForm]);
  const [modal, contextHolder] = Modal.useModal();
  useEffect(() => {
    const confirm = (event: Event) => {
      const { message, resolve } = (
        event as CustomEvent<{
          message: string;
          resolve: (value: boolean) => void;
        }>
      ).detail;
      modal.confirm({
        wrapClassName: panelModalWrapper,
        className: panelModalDialog,
        title: "Potwierdź operację",
        content: message,
        okText: "Potwierdź",
        cancelText: "Anuluj",
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    };
    window.addEventListener("allegro:confirm", confirm);
    return () => window.removeEventListener("allegro:confirm", confirm);
  }, [modal]);
  const started = useRef(false);
  const [notice, setNotice] = useState({ message: "", error: false, publication: false });
  const feedbackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice.publication) feedbackRef.current?.scrollIntoView({ block: "center" });
  }, [notice]);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      initAllegroListing((message, status) =>
        setNotice({ message, error: status === "error", publication: status === "publication" }));
    }
  }, []);
  const commonSelect = (
    label: string,
    key: string,
    values: string[][],
    setting?: string,
  ) => (
    <Form.Item label={label}>
      <ListingSelect
        label={label}
        data-common={key}
        data-setting={setting}
        disabled={!!setting}
        options={options(values)}
      />
    </Form.Item>
  );
  return (
    <div data-allegro-listing className="grid min-w-0 grid-cols-1 gap-5">
      {contextHolder}
      <div hidden>
        <span data-step="catalog" />
        <span data-step="editor" />
      </div>
      <div
        ref={feedbackRef}
        data-feedback
        data-error={notice.error}
        role="status"
        aria-live="polite"
        className="empty:hidden text-sm data-[error=true]:text-[var(--danger)]"
      >
        {notice.publication ? (
          <Alert type="success" showIcon role="presentation" message={notice.message}
            description={<>Status i wynik sprawdzisz w <Typography.Link href={location.pathname.startsWith("/demo") ? "/demo/zadania" : "/admin/zadania"}>Centrum zadań</Typography.Link>.</>}
          />
        ) : notice.message}
      </div>
      <section data-catalog className="min-w-0">
        <Card styles={{ body: { padding: 0 } }}>
          <AllegroCatalogFilters />
          <div hidden aria-hidden="true">
            <span data-selected-top />
            <span data-results />
            <span data-total />
            <select data-page-size defaultValue="50">
              <option>25</option>
              <option>50</option>
              <option>100</option>
            </select>
            <button data-prev />
            <button data-next />
          </div>
          <div data-products data-allegro-react-table="true">
            <AllegroCatalogTable />
          </div>
          {/* The catalog is loading while templates and bindings initialize. */}
          <div data-data-skeleton />
          <div data-empty hidden className="p-8 text-center">
            <Typography.Title level={5} data-empty-title />
            <p data-empty-description />
            <Button data-empty-import href="/admin/produkty/import-eksport">
              Przejdź do importu produktów
            </Button>
          </div>
        </Card>
        <div hidden>
          <strong data-selected />
          <button data-select-filtered />
          <button data-clear-selection />
          <small data-selection-note />
          <select data-batch-action defaultValue="save">
            <option value="save">Zapisz jako szkice</option>
            <option value="edit">Edytuj</option>
            <option value="check">Sprawdź</option>
            <option value="delete">Usuń</option>
          </select>
          <button data-run-batch />
        </div>
        <div className="sticky bottom-3 z-[2] mt-4 flex justify-end">
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            data-open-selected
            hidden
            disabled
            aria-hidden="true"
          >
            Wystaw zaznaczone (formularz)
          </Button>
        </div>
        <section
          data-batch-report
          hidden
          className="mt-4 rounded-lg border border-[var(--border)] p-5"
        >
          <Typography.Title level={5} id="al-batch-title" tabIndex={-1}>
            Wynik akcji masowej
          </Typography.Title>
          <p data-batch-summary role="status" />
          <progress
            data-batch-progress
            value={0}
            max={1}
            aria-label="Postęp akcji masowej"
          />
          <ul data-batch-errors />
          <Button data-retry-batch hidden>
            Ponów nieudane
          </Button>
        </section>
      </section>
      <section
        ref={editor}
        data-editor
        hidden
        aria-label="Formularz ofert"
        className="space-y-5 pb-[var(--listing-actions-height,120px)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Button type="link" icon={<ArrowLeftOutlined />} data-back aria-label="Wróć do produktów">
              Wróć do produktów
            </Button>
          </div>
          <Typography.Text data-editing-count />
        </div>
        <form
          data-bulk
          hidden
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5"
        >
          <Form form={bulkForm} layout="vertical" component="div">
            <Typography.Title level={5}>
              Operacje na wszystkich szkicach w formularzu
            </Typography.Title>
            <Typography.Paragraph type="secondary">
              Puste pola pozostawią dotychczasowe wartości. Wpisz cenę stałą
              albo zmianę procentową.
            </Typography.Paragraph>
            <div className="grid gap-x-4 md:grid-cols-2 xl:grid-cols-3">
              <Form.Item name="category" label="ID kategorii Allegro">
                <Input
                  name="category"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="np. 12345"
                />
              </Form.Item>
              <Form.Item name="quantity" label="Ilość">
                <InputNumber
                  className="!w-full"
                  name="quantity"
                  min={0}
                  precision={0}
                  placeholder="Bez zmian"
                />
              </Form.Item>
              <Form.Item name="price" label="Cena stała">
                <InputNumber
                  className="!w-full"
                  name="price"
                  min={0}
                  max={999999999}
                  precision={2}
                  placeholder="Bez zmian"
                />
              </Form.Item>
              <Form.Item name="percent" label="Zmień ceny o (%)">
                <InputNumber
                  className="!w-full"
                  name="percent"
                  min={-100}
                  max={10000}
                  precision={2}
                  placeholder="np. 10"
                />
              </Form.Item>
              <Form.Item label="Stan produktu">
                <ListingSelect
                  label="Stan produktu"
                  name="condition"
                  options={options([
                    ["", "Bez zmian"],
                    ["new", "Nowy"],
                    ["used", "Używany"],
                    ["refurbished", "Odnowiony"],
                  ])}
                />
              </Form.Item>
            </div>
            <Button htmlType="submit">Zastosuj</Button>
          </Form>
        </form>
        <div
          data-offer-cards
          role="list"
          aria-label="Edytowane oferty"
          className="grid min-w-0 gap-4"
        >
          <AllegroOfferEditor />
        </div>
        <Collapse
          defaultActiveKey={["common"]}
          items={[
            {
              key: "common",
              label: "Ustawienia wspólne aukcji",
              forceRender: true,
              children: (
                <Form component="div" layout="vertical">
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                    <Typography.Text
                      type="secondary"
                      data-settings-feedback
                      role="status"
                    >
                      Połącz konto Allegro, aby pobrać ustawienia sprzedaży.
                    </Typography.Text>
                    <Button data-load-settings hidden>
                      Pobierz ponownie
                    </Button>
                  </div>
                  <div className="grid gap-x-5 md:grid-cols-2 xl:grid-cols-3">
                    <Form.Item label="Jednostka">
                      <Input value="Sztuk" disabled />
                    </Form.Item>
                    <Form.Item label="Czas trwania">
                      <Input value="Do wyczerpania" disabled />
                    </Form.Item>
                    <Form.Item label="Data rozpoczęcia">
                      <Radio.Group
                        value="now"
                        options={[
                          { value: "now", label: "Wystaw teraz" },
                          {
                            value: "later",
                            label: "Rozpocznij później",
                            disabled: true,
                          },
                        ]}
                      />
                    </Form.Item>
                    <Form.Item label="Odstęp czasowy">
                      <Input value="Wystaw jednocześnie" disabled />
                    </Form.Item>
                    {commonSelect("Wysyłka w ciągu", "handlingTime", [
                      ["", "Wybierz czas wysyłki"],
                      ["PT24H", "24 godziny"],
                      ["PT48H", "2 dni"],
                      ["PT72H", "3 dni"],
                      ["P7D", "7 dni"],
                    ])}
                    <Form.Item label="Płatność">
                      <Input value="Faktura VAT" disabled />
                    </Form.Item>
                    {commonSelect(
                      "Cennik wysyłki",
                      "shippingRatesId",
                      [["", "Ustawienia niedostępne"]],
                      "shippingRates",
                    )}
                      {commonSelect("Osoba odpowiedzialna (GPSR)", "responsiblePersonId", [["", "Wybierz osobę"]], "responsiblePersons")}
                    {commonSelect(
                      "Warunki reklamacji",
                      "warrantyId",
                      [["", "Ustawienia niedostępne"]],
                      "impliedWarranties",
                    )}
                    {commonSelect(
                      "Warunki zwrotów",
                      "returnPolicyId",
                      [["", "Ustawienia niedostępne"]],
                      "returnPolicies",
                    )}
                    <Form.Item label="Informacje o gwarancji">
                      <Input value="Brak dodatkowej gwarancji" disabled />
                    </Form.Item>
                    <Form.Item label="Usługi dodatkowe">
                      <Input value="Brak usług dodatkowych" disabled />
                    </Form.Item>
                    <Form.Item label="Synchronizacja stanu">
                      <Input
                        value="Pełna synchronizacja (ustawienia integracji)"
                        disabled
                      />
                    </Form.Item>
                  </div>
                  <Form.Item
                    label="Producent odpowiedzialny (GPSR)"
                    extra="Maksymalnie 50 znaków. Podaj dokładną nazwę danych producenta zapisaną na połączonym koncie Allegro. Zmiana dotyczy wszystkich ofert w formularzu."
                  >
                    <Input
                      aria-label="Producent odpowiedzialny (GPSR) — wszystkie oferty"
                      data-common="responsibleProducerName"
                      maxLength={50}
                    />
                  </Form.Item>
                  <Form.Item
                    label="Informacje o bezpieczeństwie"
                    extra="Maksymalnie 5000 znaków. Zmiana dotyczy wszystkich ofert. Zapisz szkice, aby ją zachować."
                  >
                    <Input.TextArea
                      aria-label="Informacje o bezpieczeństwie"
                      data-common="safetyInformation"
                      maxLength={5000}
                      rows={6}
                    />
                  </Form.Item>
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <Checkbox checked disabled>
                      Wznawiaj ofertę automatycznie po zakończeniu
                    </Checkbox>
                    <Button data-apply-common>
                      Zastosuj ustawienia do wszystkich ofert
                    </Button>
                  </div>
                </Form>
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
              <Typography.Text strong data-save-state className="!block">
                Niezapisane zmiany
              </Typography.Text>
              <Typography.Text type="secondary" data-editing-count-footer />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button data-toggle-bulk>Wypełnij parametry w ofertach</Button>
              <Button data-check>Pokaż błędne</Button>
              <Button data-save>Zapisz szkice</Button>
              <Button type="primary" data-publish>
                Wystaw oferty
              </Button>
            </div>
          </div>
        </Card>
      </section>
    </div>
  );
}
export default function AllegroListingApp() {
  return (
    <AdminAntProvider>
      <ListingContents />
    </AdminAntProvider>
  );
}
