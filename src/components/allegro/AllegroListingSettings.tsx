import { useEffect, useState } from 'react';
import { Alert, Form, Modal, Radio, Select, Typography } from 'antd';
import { panelModalDialog, panelModalSlots, panelModalWrapper } from '../ui/panel-modal-layout';

const storageKey = 'sellio-allegro-listing-settings-v1';
const productizationOptions = [
  { value: 'create', label: 'Utwórz nowy produkt w produktyzacji, nie próbuj dopasowywać' },
  { value: 'search', label: 'Od razu wyszukaj ofertę w produktyzacji' },
  { value: 'single', label: 'Od razu wyszukaj ofertę w produktyzacji i dopasuj jeśli znaleziono tylko jeden produkt' },
  { value: 'first', label: 'Od razu wyszukaj ofertę w produktyzacji i dopasuj pierwszą znalezioną ofertę z listy' },
  { value: 'create-if-missing', label: 'Od razu wyszukaj ofertę w produktyzacji, w przypadku braku dopasowania utwórz nowy produkt' },
];

export default function AllegroListingSettings() {
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  useEffect(() => {
    try { form.setFieldsValue(JSON.parse(localStorage.getItem(storageKey) || '{}')); } catch { /* Defaults remain available. */ }
    const show = () => setOpen(true);
    window.addEventListener('allegro:listing-settings-open', show);
    return () => window.removeEventListener('allegro:listing-settings-open', show);
  }, [form]);
  const cancel = () => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('allegro:listing-settings-cancel'));
  };
  return <Modal open={open} forceRender title="Ustawienia wystawiania" width={900} centered
    className={panelModalDialog} classNames={{ ...panelModalSlots, wrapper: panelModalWrapper, footer: `${panelModalSlots.footer} max-[600px]:flex max-[600px]:flex-col-reverse max-[600px]:gap-2 max-[600px]:[&_.ant-btn]:!m-0 max-[600px]:[&_.ant-btn]:w-full` }}
    okText="Przejdź do formularza wystawiania" cancelText="Anuluj" onCancel={cancel} onOk={() => form.submit()}
    okButtonProps={{ className: 'max-[600px]:!h-auto max-[600px]:min-h-[42px] max-[600px]:!whitespace-normal' }}>
    <Form form={form} layout="vertical" initialValues={{ matchingField: 'gtin', language: 'pl', variants: 'none' }}
      onFinish={settings => {
        try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Opening the editor does not require local storage. */ }
        setOpen(false);
        window.dispatchEvent(new CustomEvent('allegro:listing-settings-submit'));
      }}>
      <section aria-labelledby="al-productization-title" className="pt-3">
        <Typography.Title level={5} id="al-productization-title">Produktyzacja</Typography.Title>
        <Alert type="info" showIcon description="Czy chcesz połączyć ofertę z innymi ofertami tego produktu? Produktyzacja to grupowanie ofert z tym samym produktem po stronie marketu. Więcej informacji znajdziesz w naszej bazie wiedzy." />
        <Form.Item name="productization" className="!mt-5">
          <Radio.Group aria-label="Sposób produktyzacji" className="!flex flex-col gap-3" options={productizationOptions} />
        </Form.Item>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="matchingField" label="Wyszukaj produkty według">
            <Radio.Group optionType="button" options={[{ value: 'gtin', label: 'GTIN' }, { value: 'mpn', label: 'MPN' }, { value: 'name', label: 'Nazwa' }]} />
          </Form.Item>
          <Form.Item name="language" label="Język wyszukiwania">
            <Select options={[{ value: 'pl', label: 'Polski' }, { value: 'en', label: 'Angielski' }, { value: 'de', label: 'Niemiecki' }]} />
          </Form.Item>
        </div>
      </section>
      <section aria-labelledby="al-variants-title" className="border-t border-[var(--border)] pt-5">
        <Typography.Title level={5} id="al-variants-title">Warianty</Typography.Title>
        <Form.Item name="variants" className="!mb-0">
          <Radio.Group aria-label="Sposób wystawiania wariantów" className="!flex flex-col gap-3" options={[{ value: 'none', label: 'Nie wystawiaj wariantów' }, { value: 'separate', label: 'Wystawiaj wszystkie warianty jako oddzielne oferty' }]} />
        </Form.Item>
      </section>
    </Form>
  </Modal>;
}
