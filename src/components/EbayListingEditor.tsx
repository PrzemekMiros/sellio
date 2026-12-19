import { useState } from 'react';
import { Button, Input, Modal } from 'antd';

type Offer = { id: string; name: string; sku: string; price: number; quantity: number; status: 'draft' | 'active' | 'ended'; description: string; [key: string]: unknown };
export default function EbayListingEditor({ offer, onCancel, onSave, demo = true, saving = false }: { offer: Offer; demo?: boolean; saving?: boolean; onCancel: () => void; onSave: (offer: Offer) => boolean | Promise<boolean> }) {
  const [draft, setDraft] = useState<Offer>({ condition: 'new', handlingDays: '2', ...offer });
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [bulk, setBulk] = useState(false);
  const [modal, contextHolder] = Modal.useModal();
  const update = (key: string, value: unknown) => { setDraft(current => ({ ...current, [key]: value })); setDirty(true); };
  const cancel = () => dirty ? modal.confirm({ title: 'Odrzucić niezapisane zmiany?', okText: 'Odrzuć zmiany', cancelText: 'Wróć do edycji', onOk: onCancel }) : onCancel();
  const field = (key: string, label: string, className = '', type = 'text') => <label className={className}>{label}<Input aria-label={label} type={type} value={String(draft[key] ?? '')} maxLength={key === 'name' ? 80 : undefined} onChange={event => update(key, type === 'number' ? event.target.value === '' ? '' : Number(event.target.value) : event.target.value)} /></label>;
  const select = (key: string, label: string, options: [string, string][], disabled = false) => <label>{label}<select aria-label={label} value={String(draft[key] ?? '')} disabled={disabled} onChange={event => update(key, event.target.value)}>{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>;
  const unavailable = (key: string, label: string) => select(key, label, [['', 'Niedostępne']], true);
  function validate() {
    const errors = [!draft.name.trim() || draft.name.length > 80 ? 'Tytuł: wpisz od 1 do 80 znaków.' : '', !Number.isFinite(draft.price) || draft.price <= 0 ? 'Cena: podaj wartość większą od zera.' : '', !Number.isInteger(draft.quantity) || draft.quantity < 0 ? 'Ilość: podaj nieujemną liczbę całkowitą.' : ''].filter(Boolean);
    setFeedback(errors.join(' ') || 'Podstawowe dane są poprawne. Wymagania kategorii eBay wymagają osobnego sprawdzenia.');
    if (errors.length) setExpanded(true);
    return !errors.length;
  }
  function save(publish = false) {
    if (saving || (publish && !demo) || !validate()) return;
    if (publish && draft.quantity < 1) { setFeedback('Do symulacji publikacji potrzebna jest ilość większa od zera.'); return; }
    onSave({ ...draft, status: publish ? 'active' : draft.status });
  }
  return <section data-editor aria-label="Formularz wystawiania eBay">
    {contextHolder}
    <div className="al-editor-heading m-[26px_0_18px]"><div><button type="button" className="al-link" onClick={cancel}>← Wróć do produktów</button><h2>Wystawianie <span>eBay{demo ? ' · demo' : ''}</span></h2></div><span className="al-count [display:inline-block] p-[3px_8px] ml-[6px]">Oferty: 1</span></div>
    <div className="al-offer-columns max-w-[1500px] m-[0_auto_8px] p-[0_56px] grid grid-cols-[1fr_285px_240px] gap-[18px] [@media(max-width:1500px)]:grid-cols-[1fr_240px_185px] [@media(max-width:700px)]:hidden" aria-hidden="true"><span>Produkt</span><span>Ilość / Cena</span><span>Opcje</span></div>
    {bulk && <div className="al-card al-bulk grid grid-cols-[repeat(3,minmax(0,1fr))] p-[18px] gap-[14px] [align-items:end] [@media(max-width:1200px)]:grid-cols-[1fr_1fr]"><div><strong>Operacje na szkicu w formularzu</strong><p>Zmiany dotyczą obecnie edytowanej oferty.</p></div>{field('category', 'ID kategorii eBay')}{field('quantity', 'Ilość', '', 'number')}{field('price', 'Cena stała', '', 'number')}<Button className="al-button" onClick={() => setBulk(false)}>Gotowe</Button></div>}
    <div className="al-offer-list grid gap-3" data-offer-cards role="list" aria-label="Edytowane oferty">
      <article className="al-card al-offer" role="listitem">
        <div className="al-offer-heading">
          <div className="al-product"><span className="al-thumb">◇</span><div><span className="al-product-title">{offer.name}</span><small>SKU: {offer.sku || '—'} · ID: {offer.id}</small></div></div>
          <div className="al-form-grid">{field('quantity', 'Ilość', 'al-heading-field', 'number')}{field('price', 'Cena (PLN)', 'al-heading-field', 'number')}</div>
          <span className="al-match-badge">{draft.ean ? 'Powiązanie przez EAN / GTIN' : 'Brak EAN / GTIN'}</span>
          <div className="al-strip-options"><button type="button" className="al-strip-option" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Zwiń ofertę' : 'Edytuj ofertę'}</button></div>
          <button type="button" className="al-link" onClick={cancel}>Usuń</button>
        </div>
        <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary><span className="al-offer-summary-text grid gap-[3px]"><strong>Parametry i dane oferty</strong><small>Tytuł, kategoria, EAN, opis i warunki sprzedaży</small></span><span className="al-offer-chevron grid w-7 h-7 [flex:0_0_auto]" aria-hidden="true">⌄</span></summary>
          <div className="al-offer-fields">
            {field('manufacturer', 'Producent')}{field('manufacturerCode', 'Kod producenta')}{field('name', 'Tytuł oferty', 'al-wide')}{field('category', 'ID kategorii eBay')}{field('ean', 'EAN / GTIN')}
            {select('condition', 'Stan produktu', [['', 'Wybierz stan'], ['new', 'Nowy'], ['used', 'Używany'], ['refurbished', 'Odnowiony']])}
            <div className="al-full"><p>Parametry kategorii eBay nie są jeszcze pobierane.</p></div>
            {field('sku', 'SKU')}{unavailable('shippingRatesId', 'Cennik wysyłki')}
            {select('offerTemplate', 'Szablon oferty', [['', 'Opis i zdjęcia produktu']], true)}
            {unavailable('returnPolicyId', 'Warunki zwrotów')}{unavailable('warrantyId', 'Warunki reklamacji')}
            {select('handlingDays', 'Wysyłka w ciągu', [['1', '24 godziny'], ['2', '2 dni'], ['3', '3 dni'], ['7', '7 dni']])}{field('responsibleProducerName', 'Producent odpowiedzialny (GPSR)')}
          </div>
        </details>
        <p className="al-offer-feedback" role="status">{feedback}</p>
      </article>
    </div>
    <details className="al-card al-common p-5" open><summary><span>Ustawienia wspólne aukcji</span><span className="al-section-chevron w-[30px] h-[30px] grid" aria-hidden="true">⌄</span></summary><div className="al-common-body p-[36px_22px_46px] [@media(max-width:700px)]:p-[18px_12px_26px]">
      <div className="al-settings-load flex items-center justify-between gap-3 min-h-[42px] m-[-8px_0_18px] p-[10px_12px]"><span>Demo eBay — ustawienia konta nie są pobierane. Zmiany zapisują się tylko w tej przeglądarce.</span></div>
      <div className="al-form-grid">
        {select('unit', 'Jednostka', [['', 'Sztuk']], true)}{select('duration', 'Czas trwania', [['', 'Do wyczerpania']], true)}
        <fieldset className="al-start-date grid gap-[10px] m-0 p-0"><legend>Data rozpoczęcia</legend><label><input type="radio" checked readOnly />Wystaw teraz</label><label><input type="radio" disabled />Rozpocznij w określonym momencie</label></fieldset>
        {select('interval', 'Odstęp czasowy', [['', 'Wystaw jednocześnie']], true)}{select('handlingDays', 'Wysyłka w ciągu', [['1', '24 godziny'], ['2', '2 dni'], ['3', '3 dni'], ['7', '7 dni']])}
        {unavailable('paymentPolicy', 'Płatność')}{unavailable('shippingRatesId', 'Cennik wysyłki')}{unavailable('warrantyId', 'Warunki reklamacji')}{unavailable('guarantee', 'Informacje o gwarancji')}{unavailable('returnPolicyId', 'Warunki zwrotów')}{unavailable('extras', 'Usługi dodatkowe')}
        {field('responsibleProducerName', 'Producent odpowiedzialny (GPSR)', 'al-full')}
        <label className="al-full">Informacje o bezpieczeństwie<Input.TextArea rows={6} maxLength={5000} value={String(draft.safetyInformation || '')} onChange={event => update('safetyInformation', event.target.value)} /></label>
        {unavailable('sync', 'Synchronizacja stanu')}
      </div>
      <label className="al-common-check items-center m-[24px_0_8px] pt-[22px]"><input type="checkbox" disabled />Wznawiaj ofertę automatycznie po zakończeniu (niedostępne)</label>
      <Button className="al-button" onClick={() => setFeedback('Ustawienia są zastosowane do jednej edytowanej oferty. Zapisz szkic, aby je zachować.')}>Zastosuj ustawienia do wszystkich ofert</Button>
    </div></details>
    <div className="al-editor-footer [position:sticky] bottom-3 p-[15px_20px] flex items-center justify-between gap-[15px] [z-index:2] flex-wrap [@media(max-width:600px)]:[position:static] [@media(max-width:600px)]:p-[15px]"><div className="al-footer-progress flex flex-col gap-1"><strong>{dirty ? 'Niezapisane zmiany' : 'Szkic oferty'}</strong><span>Oferty: 1 · {demo ? 'Demo eBay' : 'Szkic eBay'}</span></div><div className="al-actions flex gap-[9px] flex-wrap [@media(max-width:600px)]:w-full"><Button className="al-button" onClick={() => setBulk(!bulk)}>Wypełnij parametry w ofertach</Button><Button className="al-button" onClick={validate}>Pokaż błędne</Button><Button className="al-button" loading={saving} onClick={() => save()}>Zapisz szkice</Button><Button className="al-button al-primary" disabled={!demo || saving} title={demo ? undefined : 'Publikacja eBay nie jest jeszcze dostępna'} onClick={() => modal.confirm({ title: 'Symulacja publikacji eBay', content: 'Oferta zmieni status wyłącznie w tej przeglądarce. Nic nie zostanie wysłane do eBay.', okText: 'Symuluj publikację', cancelText: 'Anuluj', onOk: () => save(true) })}>Wystaw oferty</Button></div></div>
  </section>;
}
