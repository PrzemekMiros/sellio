import { authenticatedFetch, isLocalPreview } from './auth';
import { readTablePreference, writeTablePreference } from './table-preferences';
import type { WordpressStore } from './wordpress';
import { normalizeDraft, draftIssues, publicationIssues, type AllegroDraft } from './allegro-drafts';
import { combineProductDescription } from './allegro-description';
import type { AllegroParameter, AllegroParameterDefinition } from './allegro-parameters';
import { templateForProduct, type AllegroTemplate } from './allegro-templates';

type Product = Record<string, any> & { __storeId?: string };
type AllegroStore = WordpressStore & { provider?: 'woocommerce' | 'prestashop' | 'csv' | 'subiekt' };
type AllegroSetting = { id: string; name: string };
type AllegroSettings = { shippingRates: AllegroSetting[]; returnPolicies: AllegroSetting[]; impliedWarranties: AllegroSetting[] };
export function initAllegroListing() {
  const root = document.querySelector<HTMLElement>('[data-allegro-listing]');
  if (!root) return;
  const get = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-${name}]`)!;
  const listingQuery = new URLSearchParams(window.location.search);
  const pendingProductId = listingQuery.get('productId')?.trim() || '';
  const pendingStoreId = listingQuery.get('storeId')?.trim() || '';
  const currentTab = document.createElement('span'); currentTab.className = 'ao-current-tab'; currentTab.setAttribute('aria-label', 'Aktualna strona'); currentTab.textContent = '1'; get('prev').after(currentTab);
  const field = (name: string) => root.querySelector<HTMLInputElement | HTMLSelectElement>(name === 'search' ? '[data-products-filters] input' : `[data-${name === 'stock' ? 'products-stock-native' : name === 'status' ? 'products-status-native' : name}]`)!;
  window.addEventListener('allegro:table-ready', () => render());
  window.addEventListener('allegro:table-page', event => { page = Math.max(1, (event as CustomEvent<{ page: number }>).detail.page); render(); });
  window.addEventListener('allegro:table-selection', event => { selected = new Set((event as CustomEvent<{ ids: string[] }>).detail.ids); updateSelection(); });
  window.addEventListener('allegro:table-open', event => openEditor([(event as CustomEvent<{ id: string }>).detail.id]));
  // The shared products toolbar owns the catalog selection and filtering controls.
  let storePicker = root.querySelector<HTMLSelectElement>('[data-products-store-native]');
  let stores: AllegroStore[] = [], store: AllegroStore | undefined;
  let products: Product[] = [], drafts = new Map<string, AllegroDraft>();
  const listedProductIds = new Set<string>(), activatingProductIds = new Set<string>(), draftProductIds = new Set<string>(), checkedSignatures = new Set<string>(), checkingSignatures = new Set<string>();
  let selected = new Set<string>(), editing: AllegroDraft[] = [];
  let pendingEditorIds: string[] = [];
  let allegroSettings: AllegroSettings | null = null, settingsBusy = false;
  let page = 1, busy = false, dirty = false, loadFailed = false, allegroConnected = false;
  let retryBatch: { action: string; ids: string[] } | null = null;
  const parameterRequests = new Map<string, Promise<AllegroParameterDefinition[]>>();
  let offerTemplates: AllegroTemplate[] = [], templateLoadError = '';
  async function loadOfferTemplates() {
    try {
      const response = await authenticatedFetch('/v1/admin/allegro/templates');
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.templates)) throw new Error('Nie udało się pobrać szablonów oferty.');
      offerTemplates = data.templates.filter((item: AllegroTemplate) => item.status === 'active'); templateLoadError = '';
    } catch (error) { templateLoadError = (error as Error).message; }
    let assigned = false;
    for (const draft of editing) {
      if (draft.offerTemplate) continue;
      const product = products.find(item => String(item.id) === draft.productId);
      const template = templateForProduct(offerTemplates, product, sourceForProduct(product)?.id);
      if (template) { draft.offerTemplate = structuredClone(template); assigned = true; }
    }
    if (assigned) { dirty = true; renderEditor(); }
    root!.querySelectorAll<HTMLSelectElement>('[data-offer-template]').forEach(select => {
      const draft = editing.find(item => item.productId === select.dataset.offerTemplate);
      if (draft) fillTemplateSelect(select, draft);
    });
  }
  function fillTemplateSelect(select: HTMLSelectElement, draft: AllegroDraft) {
    select.replaceChildren(new Option('Bez szablonu - opis z produktu', ''));
    for (const template of offerTemplates) select.add(new Option(template.name, template.id));
    if (draft.offerTemplate && !offerTemplates.some(item => item.id === draft.offerTemplate!.id)) select.add(new Option(`${draft.offerTemplate.name} (zapisany w szkicu)`, draft.offerTemplate.id));
    select.value = draft.offerTemplate?.id || '';
    select.parentElement?.querySelector('small')?.remove();
    select.parentElement?.append(text('small', templateLoadError || (!offerTemplates.length ? 'Brak aktywnych szablonów. Dodaj je w zakładce Szablony ofert.' : '')));
  }
  function templateField(draft: AllegroDraft) {
    const wrapper = text('label', 'Szablon oferty'); const select = document.createElement('select');
    select.dataset.offerTemplate = draft.productId; select.dataset.field = 'offerTemplate';
    select.setAttribute('aria-label', 'Szablon oferty'); wrapper.append(select); fillTemplateSelect(select, draft);
    select.addEventListener('change', () => {
      draft.offerTemplate = structuredClone(offerTemplates.find(item => item.id === select.value) || (select.value ? draft.offerTemplate : null));
      if (select.value || draft.description.trim()) clearFieldIssue(select);
      markDirty();
    });
    return wrapper;
  }
  const feedback = (message: string, error = false) => { get('feedback').textContent = message; get('feedback').dataset.error = String(error); };
  const text = (tag: string, value: string, className = '') => { const element = document.createElement(tag); element.textContent = value; element.className = className; return element; };
  const button = (label: string, action: () => void, className = 'al-button') => { const element = document.createElement('button'); element.type = 'button'; element.className = className; element.textContent = label; element.addEventListener('click', action); return element; };
  const base = (source = store) => `/v1/admin/allegro/stores/${encodeURIComponent(source!.external_id)}/drafts`;
  const endpoint = (path: string, source = store) => `${source!.credentials.backend_url.replace(/\/$/, '')}${path}`;
  const sourceForProduct = (product: Product | undefined) => product?.__storeId ? stores.find(item => item.id === product.__storeId) : store;
  async function api(path: string, init?: RequestInit, source = store) {
    const method = String(init?.method || 'GET').toUpperCase();
    const retryDelays = method === 'GET' ? [0, 300, 900] : [0];
    let lastStatus = 0, lastResult: any = null;
    for (const delay of retryDelays) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const response = await authenticatedFetch(endpoint(path, source), init);
      const result = await response.json().catch(() => null);
      if (response.ok && result) return result;
      lastStatus = response.status; lastResult = result;
      if (![502, 503, 504].includes(response.status)) break;
    }
    throw new Error(lastResult?.error || `Nie udało się pobrać danych (HTTP ${lastStatus}).`);
  }
  function markDirty() { dirty = true; get('save-state').textContent = 'Niezapisane zmiany'; }
  function renderSettingSelects() {
    root!.querySelectorAll<HTMLSelectElement>('select[data-setting]').forEach(select => {
      const key = select.dataset.setting as keyof AllegroSettings;
      const draft = select.dataset.productId ? editing.find(item => item.productId === select.dataset.productId) : undefined;
      const draftKey = (select.dataset.common || select.dataset.field) as keyof AllegroDraft | undefined;
      const shared = select.dataset.common && draftKey && editing.length && editing.every(item => item[draftKey] === editing[0][draftKey])
        ? String(editing[0][draftKey] || '') : '';
      const current = draft && draftKey ? String(draft[draftKey] || '') : shared || select.value;
      select.replaceChildren(new Option(allegroSettings ? `Wybierz ${key === 'shippingRates' ? 'cennik wysyłki' : 'warunki'}` : 'Ustawienia niedostępne', ''));
      for (const item of allegroSettings?.[key] || []) select.add(new Option(item.name, item.id));
      if (current && !Array.from(select.options).some(option => option.value === current)) select.add(new Option(`Zapisane ustawienie (${current})`, current));
      select.value = current;
      select.disabled = !allegroSettings || !allegroSettings[key].length;
    });
  }
  async function loadSettings() {
    if (settingsBusy || isLocalPreview()) return;
    settingsBusy = true; get<HTMLButtonElement>('load-settings').hidden = true; get('settings-feedback').textContent = 'Pobieranie cenników i warunków z Allegro…';
    try {
      const response = await authenticatedFetch('/v1/admin/allegro/settings');
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.shippingRates) || !Array.isArray(data.returnPolicies) || !Array.isArray(data.impliedWarranties)) throw new Error(data?.error || 'Allegro zwróciło nieprawidłowe ustawienia sprzedaży.');
      allegroSettings = data; renderSettingSelects();
      const count = data.shippingRates.length + data.returnPolicies.length + data.impliedWarranties.length;
      get('settings-feedback').textContent = count ? 'Ustawienia sprzedaży pobrane z połączonego konta Allegro.' : 'Na koncie Allegro nie znaleziono cenników ani warunków sprzedaży.';
    } catch (error) {
      allegroSettings = null; renderSettingSelects(); get('settings-feedback').textContent = error instanceof Error ? error.message : 'Nie udało się pobrać ustawień Allegro.'; get<HTMLButtonElement>('load-settings').hidden = false;
    } finally { settingsBusy = false; }
  }
  function thumbnail(product: Product) {
    const url = product.images?.[0]?.url;
    if (typeof url === 'string' && /^https:\/\//i.test(url)) { const image = document.createElement('img'); image.className = 'al-thumb'; image.src = url; image.alt = ''; image.loading = 'lazy'; return image; }
    return text('span', '◇', 'al-thumb');
  }
  function identity(product: Product) {
    const wrapper = text('div', '', 'al-product'); const details = document.createElement('div');
    details.append(text('span', product.name || 'Bez nazwy', 'al-product-title'), text('small', `SKU: ${product.sku || '-'} · ID: ${product.id}`));
    wrapper.append(thumbnail(product), details); return wrapper;
  }
  function isAllegroListed(product: Product) {
    if (listedProductIds.has(String(product.id))) return true;
    if (product.allegro_offer_id || product.allegroOfferId || product.allegro_listed === true || product.is_allegro_listed === true) return true;
    const offers = Array.isArray(product.allegro_offers) ? product.allegro_offers : Array.isArray(product.allegroOffers) ? product.allegroOffers : [];
    return offers.some((offer: Product) => offer?.id && !['draft', 'ended', 'inactive'].includes(String(offer.status || '').toLowerCase()));
  }
  function catalogIdentity(product: Product, isListed: boolean) {
    const wrapper = text('div', '', 'al-catalog-product');
    const title = text('span', product.name || 'Bez nazwy', 'al-product-title');
    if (isListed) title.prepend(text('span', '1', 'al-draft-mark'));
    const identifiers = [product.ean || product.global_unique_id ? `EAN ${product.ean || product.global_unique_id}` : '', product.sku ? `SKU ${product.sku}` : ''].filter(Boolean);
    wrapper.append(title);
    if (identifiers.length) wrapper.append(text('small', identifiers.map(value => `[${value}]`).join(' ')));
    return wrapper;
  }
  const stockKind = (product: Product) => product.stock_status === 'outofstock' || product.stock_quantity === 0 ? 'empty' : Number(product.stock_quantity) > 0 || product.stock_status === 'instock' ? 'available' : 'unknown';
  function listingStatus(product: Product) {
    const id = String(product.id), signature = String(product.sku || '');
    return isAllegroListed(product) ? 'listed' : activatingProductIds.has(id) ? 'activating' : draftProductIds.has(id) ? 'draft' : !allegroConnected ? 'disconnected' : !signature ? 'no-sku' : checkedSignatures.has(signature) ? 'missing' : 'checking';
  }
  function filtered() {
    const query = field('search').value.trim().toLocaleLowerCase('pl');
    const stock = field('stock').value;
    const status = field('status')?.value || '';
    const result = products.filter(product => (!query || [product.name, product.sku, product.ean, product.global_unique_id, product.id].join(' ').toLocaleLowerCase('pl').includes(query)) && (!stock || stockKind(product) === stock) && (!status || listingStatus(product) === status));
    return result;
  }
  function visibleProducts() { const size = Number(field('page-size').value); return filtered().slice((page - 1) * size, page * size); }
  function updateSelection() {
    get('selected-top').textContent = `${selected.size} zaznaczonych`;
    get('selected').textContent = `Zaznaczono: ${selected.size}`;
    const openSelected = get<HTMLButtonElement>('open-selected');
    openSelected.hidden = !selected.size;
    openSelected.setAttribute('aria-hidden', String(!selected.size));
    openSelected.disabled = !selected.size || busy;
    get<HTMLButtonElement>('run-batch').disabled = !selected.size || busy;
    get<HTMLButtonElement>('clear-selection').disabled = !selected.size || busy;
    get<HTMLButtonElement>('select-filtered').disabled = !filtered().length || busy;
    get('select-filtered').textContent = `Zaznacz wszystkie wyniki (${filtered().length})`;
    const matching = filtered().filter(product => selected.has(String(product.id))).length;
    const saved = [...selected].filter(id => drafts.has(id)).length;
    get('selection-note').textContent = selected.size ? `Zapisane szkice: ${saved}. Poza bieżącymi filtrami: ${selected.size - matching}. Akcja obejmie wszystkie zaznaczone produkty.` : 'Zaznacz produkty na stronie lub wszystkie wyniki wyszukiwania.';
  }
  function render() {
    if (!root!.querySelector('[data-products-filters] input') || !root!.querySelector('[data-products-stock-native]')) return;
    const items = filtered(), size = Number(field('page-size').value), pages = Math.max(1, Math.ceil(items.length / size));
    page = Math.min(page, pages);
    if (root!.querySelector('[data-allegro-react-table="true"]')) {
    const tableRows = visibleProducts().map(product => {
      const id = String(product.id), listed = isAllegroListed(product), signature = String(product.sku || '');
      const isActivating = !listed && activatingProductIds.has(id), isDraft = !listed && !isActivating && draftProductIds.has(id);
      const status = listed ? '✓ Wystawiony' : isActivating ? '◷ W kolejce' : isDraft ? '◷ Szkic' : !allegroConnected ? 'Połącz konto' : !signature ? 'Brak indeksu' : checkedSignatures.has(signature) ? 'Brak oferty' : 'Sprawdzanie…';
      const price = product.price != null && product.price !== '' && Number.isFinite(Number(product.price)) ? `${Number(product.price).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${product.currency || 'PLN'}` : '-';
      return { id, name: String(product.name || 'Bez nazwy'), sku: String(product.sku || ''), identifier: [product.ean || product.global_unique_id ? `EAN ${product.ean || product.global_unique_id}` : '', product.sku ? `SKU ${product.sku}` : ''].filter(Boolean).map(value => `[${value}]`).join(' '), image: typeof product.images?.[0]?.url === 'string' ? product.images[0].url : undefined, status, statusKind: listed ? 'listed' : isActivating ? 'activating' : isDraft ? 'draft' : 'neutral', stock: product.stock_quantity == null ? (stockKind(product) === 'available' ? 'Dostępny' : '-') : `${product.stock_quantity} szt.`, price };
    });
    window.dispatchEvent(new CustomEvent('allegro:table-update', { detail: { rows: tableRows, selected: [...selected], loading: !get('data-skeleton').hidden, busy, page, pageSize: size, total: items.length } }));
    void refreshListedStatus();
    get('total').textContent = String(products.length);
    get('results').textContent = !get('data-skeleton').hidden ? '' : `${items.length} produktów`;
    currentTab.textContent = String(page);
    get<HTMLButtonElement>('prev').disabled = busy || page <= 1; get<HTMLButtonElement>('next').disabled = busy || page >= pages;
    get('empty').hidden = !get('data-skeleton').hidden || busy || items.length > 0;
    get('empty-title').textContent = loadFailed ? 'Nie udało się wczytać magazynu' : !store ? 'Wybierz magazyn produktów' : !products.length ? 'Ten magazyn jest pusty' : 'Nie znaleziono produktów';
    get('empty-description').textContent = loadFailed ? 'Sprawdź komunikat powyżej i kliknij „Odśwież”. Błąd odczytu nie oznacza braku zaimportowanych produktów.' : !store ? 'Dodaj połączenie WooCommerce w Integracjach, aby przygotowywać oferty.' : !products.length ? (stores.length > 1 ? 'Wybierz inne połączenie w polu „Magazyn”. Produkty mogą być zapisane pod innym połączeniem tego samego sklepu.' : 'Zaimportuj produkty ze sklepu, a następnie wróć do wystawiania.') : 'Zmień filtry lub przygotuj nowy szkic z listy produktów.';
    get<HTMLAnchorElement>('empty-import').hidden = loadFailed || products.length > 0;
    updateSelection();
    return;
    }
    get('products').replaceChildren();
    for (const product of visibleProducts()) {
      const id = String(product.id), row = document.createElement('tr'), checkCell = document.createElement('td'), check = document.createElement('input');
      check.type = 'checkbox'; check.disabled = busy; check.checked = selected.has(id); check.setAttribute('aria-label', `Zaznacz ${product.name}`); row.classList.toggle('is-selected', check.checked);
      check.addEventListener('change', () => { if (check.checked) selected.add(id); else selected.delete(id); row.classList.toggle('is-selected', check.checked); updateSelection(); }); checkCell.append(check);
      const nameCell = document.createElement('td'); nameCell.append(catalogIdentity(product, false));
      const listed = isAllegroListed(product), listingCell = document.createElement('td');
      const signature = String(product.sku || '');
      const isActivating = !listed && activatingProductIds.has(id);
      const isDraft = !listed && !isActivating && draftProductIds.has(id);
      const statusLabel = listed ? '✓ Wystawiony' : isActivating ? '◷ W kolejce' : isDraft ? '◷ Szkic' : !allegroConnected ? 'Połącz konto' : !signature ? 'Brak indeksu' : checkedSignatures.has(signature) ? 'Brak oferty' : 'Sprawdzanie…';
      const statusBadge = text('span', statusLabel, `al-listing-status${listed ? ' is-listed' : isActivating ? ' is-activating' : isDraft ? ' is-draft' : ''}`);
      statusBadge.setAttribute('aria-label', listed ? 'Produkt ma aktywną ofertę na Allegro' : isActivating ? 'Oferta produktu jest w kolejce Allegro' : isDraft ? 'Produkt ma szkic oferty na Allegro' : 'Produkt nie ma aktywnej oferty na Allegro'); listingCell.append(statusBadge);
      const price = product.price != null && product.price !== '' && Number.isFinite(Number(product.price)) ? `${Number(product.price).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${product.currency || 'PLN'}` : '-';
      const actionCell = document.createElement('td'), action = button('Formularz wystawiania »', () => openEditor([id]), 'al-button al-row-action');
      action.setAttribute('aria-label', 'Formularz wystawiania'); actionCell.append(action);
      row.append(checkCell, nameCell, listingCell, text('td', product.stock_quantity == null ? (stockKind(product) === 'available' ? 'Dostępny' : '-') : `${product.stock_quantity} szt.`), text('td', price), actionCell);
      get('products').append(row);
    }
    void refreshListedStatus();
    get('total').textContent = String(products.length);
    get('results').textContent = !get('data-skeleton').hidden ? '' : `${items.length} produktów`;
    currentTab.textContent = String(page);
    get<HTMLButtonElement>('prev').disabled = busy || page <= 1; get<HTMLButtonElement>('next').disabled = busy || page >= pages;
    get('empty').hidden = !get('data-skeleton').hidden || busy || items.length > 0;
    get('empty-title').textContent = loadFailed ? 'Nie udało się wczytać magazynu' : !store ? 'Wybierz magazyn produktów' : !products.length ? 'Ten magazyn jest pusty' : 'Nie znaleziono produktów';
    get('empty-description').textContent = loadFailed ? 'Sprawdź komunikat powyżej i kliknij „Odśwież”. Błąd odczytu nie oznacza braku zaimportowanych produktów.' : !store ? 'Dodaj połączenie WooCommerce w Integracjach, aby przygotowywać oferty.' : !products.length ? (stores.length > 1 ? 'Wybierz inne połączenie w polu „Magazyn”. Produkty mogą być zapisane pod innym połączeniem tego samego sklepu.' : 'Zaimportuj produkty ze sklepu, a następnie wróć do wystawiania.') : 'Zmień filtry lub przygotuj nowy szkic z listy produktów.';
    get<HTMLAnchorElement>('empty-import').hidden = loadFailed || products.length > 0;
    updateSelection();
  }
  async function refreshListedStatus() {
    if (!allegroConnected || isLocalPreview()) return;
    // A status filter must not hide products before their status has been checked.
    const visible = field('status')?.value ? products.filter(product => product.sku && !checkedSignatures.has(String(product.sku)) && !checkingSignatures.has(String(product.sku))).slice(0, Number(field('page-size').value)) : visibleProducts();
    const productsToCheck = visible.filter(product => product.sku && !checkedSignatures.has(String(product.sku)) && !checkingSignatures.has(String(product.sku)));
    if (!productsToCheck.length) return;
    for (const product of productsToCheck) checkingSignatures.add(String(product.sku));
    try {
      const offersByStatus = await Promise.all(['ACTIVE', 'ACTIVATING', 'INACTIVE'].map(async status => {
        const params = new URLSearchParams({ status });
        for (const product of productsToCheck) params.append('external.id', String(product.sku));
        const response = await authenticatedFetch(`/v1/admin/allegro/offers?${params}`);
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.offers)) throw new Error('Nie udało się sprawdzić statusu ofert Allegro.');
        return { status, offers: data.offers as Product[] };
      }));
      const matchedActive = new Set(offersByStatus.find(item => item.status === 'ACTIVE')!.offers.map(offer => String(offer.external?.id || offer.externalId || '').trim().toLocaleLowerCase('pl')).filter(Boolean));
      const matchedActivating = new Set(offersByStatus.find(item => item.status === 'ACTIVATING')!.offers.map(offer => String(offer.external?.id || offer.externalId || '').trim().toLocaleLowerCase('pl')).filter(Boolean));
      const matchedDrafts = new Set(offersByStatus.find(item => item.status === 'INACTIVE')!.offers.map(offer => String(offer.external?.id || offer.externalId || '').trim().toLocaleLowerCase('pl')).filter(Boolean));
      for (const product of productsToCheck) {
        const sku = String(product.sku).trim().toLocaleLowerCase('pl');
        checkedSignatures.add(String(product.sku));
        if (matchedActive.has(sku)) listedProductIds.add(String(product.id));
        else if (matchedActivating.has(sku)) activatingProductIds.add(String(product.id));
        else if (matchedDrafts.has(sku)) draftProductIds.add(String(product.id));
      }
      render();
    } catch (error) { feedback((error as Error).message, true); }
    finally { for (const product of productsToCheck) checkingSignatures.delete(String(product.sku)); }
  }
  async function loadCatalog() {
    if (busy) return;
    get('data-skeleton').hidden = false;
    busy = true; if (storePicker) storePicker.disabled = true; window.dispatchEvent(new CustomEvent('allegro:filters-lock', { detail: { locked: true } }));
    products = []; drafts.clear(); selected.clear(); listedProductIds.clear(); activatingProductIds.clear(); draftProductIds.clear(); checkedSignatures.clear(); checkingSignatures.clear(); page = 1; loadFailed = false; render(); feedback('');
    retryBatch = null; get('batch-report').hidden = true;
    try {
      const selectedStore = storePicker?.value ? stores.find(item => item.id === storePicker!.value) : undefined;
      store = selectedStore;
      const sources = selectedStore ? [selectedStore] : stores;
      if (!sources.length) { feedback('Dodaj magazyn w zakładce Integracje.'); return; }
      const collected: Product[] = [], collectedDrafts = new Map<string, AllegroDraft>();
      for (const source of sources) {
        const [sourceProducts, saved] = await Promise.all([(async () => {
        const sourceProducts: Product[] = [];
        let offset = 0, total = 0;
        do {
          const route = source.provider === 'subiekt' ? 'subiekt' as const : source.provider === 'csv' ? 'csv' : source.provider === 'prestashop' ? 'prestashop' : 'wordpress';
          const result = await api(`/v1/admin/${route}/stores/${encodeURIComponent(source.external_id)}/products?limit=2000&offset=${offset}`, undefined, source);
          if (!Array.isArray(result.products)) throw new Error('Magazyn zwrócił nieprawidłową listę produktów.');
          total = Number(result.total) || 0;
          if (!result.products.length && offset < total) throw new Error('Nie udało się wczytać całego katalogu. Odśwież listę.');
          sourceProducts.push(...result.products.map((product: Product) => ({ ...product, __storeId: source.id })));
          offset += result.products.length;
        } while (offset < total);
        return sourceProducts;
        })(), api(base(source), undefined, source)]);
        if (!Array.isArray(saved.drafts)) throw new Error('Nie udało się odczytać zapisanych szkiców.');
        collected.push(...sourceProducts);
        for (const draft of saved.drafts as AllegroDraft[]) collectedDrafts.set(draft.productId, draft);
      }
      products = collected; drafts = collectedDrafts;
      feedback('');
    } catch (error) { loadFailed = true; feedback(error instanceof Error ? error.message : 'Nie udało się wczytać danych.', true); }
    finally { get('data-skeleton').hidden = true; busy = false; if (storePicker) storePicker.disabled = !stores.length; window.dispatchEvent(new CustomEvent('allegro:filters-lock', { detail: { locked: false } })); render(); }
  }
  function fromProduct(product: Product): AllegroDraft {
    return { productId: String(product.id), sku: String(product.sku || ''), title: String(product.name || ''), price: String(product.price ?? ''), quantity: product.stock_quantity == null ? null : Number(product.stock_quantity),
      categoryId: '', ean: String(product.ean || product.global_unique_id || ''), description: combineProductDescription(product.short_description, product.description),
      images: (product.images || []).map((image: Product) => image.url).filter((url: unknown) => typeof url === 'string' && /^https:\/\//i.test(url)).slice(0, 16),
      condition: '', shippingRatesId: '', returnPolicyId: '', warrantyId: '', handlingTime: '' };
  }
  async function runBatch(action: string, ids: string[]) {
    if (busy || !ids.length) return;
    if (action === 'edit') { openEditor(ids); return; }
    if (!['save', 'delete', 'check'].includes(action)) return;
    const existing = ids.filter(id => drafts.has(id)).length;
    if (action === 'delete' && existing && !window.confirm(`Usunąć zapisane szkice (${existing}) z Sellio? Produkty w magazynie pozostaną bez zmian.`)) return;
    busy = true; retryBatch = null; feedback('');
    const controls = Array.from(get('catalog').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button,select')).filter(control => !control.disabled);
    controls.forEach(control => control.disabled = true);
    get('catalog').setAttribute('aria-busy', 'true');
    get('batch-report').hidden = false; get('retry-batch').hidden = true; get('batch-errors').replaceChildren();
    get('batch-report').querySelector<HTMLElement>('h3')!.focus();
    const progress = get<HTMLProgressElement>('batch-progress'); progress.max = ids.length; progress.value = 0;
    let success = 0, skipped = 0;
    const failed: string[] = [];
    const verb = action === 'save' ? 'Zapisano' : action === 'delete' ? 'Usunięto' : 'Poprawne podstawowe dane';
    const summary = () => `${verb}: ${success}. Pominięto: ${skipped}. ${action === 'check' ? 'Do poprawy' : 'Błędy'}: ${failed.length}. Przetworzono ${progress.value} z ${ids.length}.`;
    get('batch-summary').textContent = summary();
    try {
      for (const id of ids) {
        const product = products.find(item => String(item.id) === id);
        try {
          if (!product) throw new Error('Nie znaleziono produktu w magazynie.');
          if ((action === 'save' && drafts.has(id)) || (action === 'delete' && !drafts.has(id))) { skipped++; }
          else if (action === 'delete') {
            const source = sourceForProduct(product); await api(`${base(source)}/${encodeURIComponent(id)}`, { method: 'DELETE' }, source); drafts.delete(id); success++;
          } else {
            const draft = normalizeDraft(drafts.get(id) || fromProduct(product));
            if (action === 'check') {
              const issues = draftIssues(draft);
              if (issues.length) throw new Error(`Do uzupełnienia: ${issues.join(', ')}.`);
            } else {
              const source = sourceForProduct(product); const result = await api(`${base(source)}/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }, source);
              drafts.set(id, result.draft);
            }
            success++;
          }
        } catch (error) {
          failed.push(id);
          get('batch-errors').append(text('li', `${product?.name || id} (ID: ${id}): ${(error as Error).message}`));
        }
        progress.value++; get('batch-summary').textContent = summary();
      }
      const note = action === 'save' ? 'Istniejące szkice zachowano. Nowe szkice są dostępne w zakładce „Zapisane szkice”.' : action === 'delete' ? 'Usunięto wyłącznie szkice w Sellio.' : 'To kontrola podstawowych danych. Nie oznacza akceptacji oferty przez Allegro.';
      get('batch-summary').textContent = `${summary()} ${note}`;
      if (failed.length && action !== 'check') { retryBatch = { action, ids: failed }; get('retry-batch').hidden = false; }
    } finally {
      busy = false; controls.forEach(control => control.disabled = false); get('catalog').removeAttribute('aria-busy'); render();
    }
  }
  function openEditor(ids: string[]) {
    if (busy || !ids.length) return;
    editing = ids.map(id => {
      const product = products.find(item => String(item.id) === id)!;
      const saved = drafts.get(id);
      const draft = structuredClone(saved || fromProduct(product));
      // The product description is the source of truth. A saved listing draft
      // may otherwise keep an older HTML table after the store description was fixed.
      if (saved) draft.description = combineProductDescription(product.short_description, product.description);
      if (!draft.offerTemplate) {
        const template = templateForProduct(offerTemplates, product, sourceForProduct(product)?.id);
        if (template) draft.offerTemplate = structuredClone(template);
      }
      return draft;
    });
    for (const draft of editing) if (draft.sku === undefined) draft.sku = String(products.find(item => String(item.id) === draft.productId)?.sku || '');
    dirty = editing.some(draft => !drafts.has(draft.productId));
    get('save-state').textContent = dirty ? 'Niezapisane zmiany' : 'Wczytano zapisane szkice';
    get('catalog').hidden = true; get('editor').hidden = false;
    root!.querySelector('[data-step="catalog"]')!.removeAttribute('aria-current'); root!.querySelector('[data-step="editor"]')!.setAttribute('aria-current', 'step');
    get<HTMLFormElement>('bulk').reset(); root!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-common]').forEach(input => input.value = '');
    const safety = root!.querySelector<HTMLTextAreaElement>('[data-common="safetyInformation"]')!;
    const sameSafety = editing.every(draft => (draft.safetyInformation || '') === (editing[0].safetyInformation || ''));
    safety.value = sameSafety ? editing[0].safetyInformation || '' : '';
    safety.placeholder = sameSafety ? 'Dodaj informacje wymagane dla produktu' : 'Oferty mają różne informacje. Wpisanie tekstu zastąpi je we wszystkich ofertach.';
    feedback(''); renderEditor(); renderSettingSelects(); document.getElementById('al-editor-title')!.focus();
  }
  function closeListingSettings() {
    get<HTMLDialogElement>('listing-settings').close();
    pendingEditorIds = [];
  }
  function openListingSettings(ids: string[]) {
    if (busy || !ids.length) return;
    pendingEditorIds = ids;
    get<HTMLDialogElement>('listing-settings').showModal();
  }
  function editorField(draft: AllegroDraft, key: keyof AllegroDraft, label: string, type = 'text', className = '') {
    const wrapper = text('label', label, className);
    const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    if (input instanceof HTMLInputElement) { input.type = type; if (type === 'number') { input.min = '0'; input.step = '1'; } }
    else input.rows = key === 'description' ? 6 : 3;
    if (key === 'safetyInformation') input.maxLength = 5000;
    if (key === 'responsibleProducerName') input.maxLength = 50;
    input.dataset.field = key; input.value = key === 'images' ? draft.images.join('\n') : String(draft[key] ?? '');
    input.addEventListener('input', () => {
      if (key === 'images') draft.images = input.value.split('\n').map(value => value.trim()).filter(Boolean);
      else if (key === 'quantity') draft.quantity = input.value === '' ? null : Number(input.value);
      else if (key === 'categoryId') { draft.categoryId = input.value; draft.parameters = []; draft.parameterCategoryId = ''; draft.allegroProductId = ''; }
      else (draft as any)[key] = input.value;
      clearFieldIssue(input);
      markDirty();
    });
    if (key === 'categoryId') input.addEventListener('change', () => {
      const card = input.closest('[data-product-id]');
      const panel = card?.querySelector('[data-category-parameters]');
      panel?.replaceWith(categoryParameters(draft));
    });
    wrapper.append(input); return wrapper;
  }
  function settingField(draft: AllegroDraft, key: 'shippingRatesId' | 'returnPolicyId' | 'warrantyId', label: string, setting: keyof AllegroSettings) {
    const wrapper = text('label', label), select = document.createElement('select');
    select.dataset.field = key; select.dataset.setting = setting; select.dataset.productId = draft.productId;
    select.addEventListener('change', () => { draft[key] = select.value; clearFieldIssue(select); markDirty(); });
    wrapper.append(select); return wrapper;
  }
  function handlingTimeField(draft: AllegroDraft) {
    const wrapper = text('label', 'Czas wysyłki'), select = document.createElement('select'); select.dataset.field = 'handlingTime';
    for (const [value, label] of [['', 'Wybierz czas wysyłki'], ['PT24H', '24 godziny'], ['PT48H', '2 dni'], ['PT72H', '3 dni'], ['P4D', '4 dni'], ['P5D', '5 dni'], ['P7D', '7 dni'], ['P10D', '10 dni'], ['P14D', '14 dni']]) select.add(new Option(label, value));
    if (draft.handlingTime && !Array.from(select.options).some(option => option.value === draft.handlingTime)) select.add(new Option(`Zapisany czas (${draft.handlingTime})`, draft.handlingTime));
    select.value = draft.handlingTime; select.addEventListener('change', () => { draft.handlingTime = select.value; clearFieldIssue(select); markDirty(); });
    wrapper.append(select); return wrapper;
  }
  function productMatching(draft: AllegroDraft) {
    const wrapper = text('div', '', 'al-full al-product-matching');
    const label = text('label', 'Wyszukaj produkt w katalogu Allegro');
    const query = document.createElement('input'); query.value = draft.ean || draft.title;
    label.append(query);
    const mode = document.createElement('select'); mode.setAttribute('aria-label', 'Szukaj według');
    mode.add(new Option('EAN / GTIN', 'GTIN')); mode.add(new Option('Nazwa produktu', ''));
    mode.value = draft.ean ? 'GTIN' : '';
    const status = text('p', draft.allegroProductId ? `Wybrany produkt Allegro: ${draft.allegroProductId}` : 'Wybierz właściwy produkt po porównaniu nazwy i kategorii.');
    status.setAttribute('role', 'status');
    const results = document.createElement('div');
    const search = button('Szukaj w Allegro', () => void (async () => {
      if (busy) return;
      search.disabled = true; results.replaceChildren(); status.textContent = 'Wyszukiwanie…';
      try {
        const params = new URLSearchParams({ phrase: query.value.trim(), mode: mode.value });
        const response = await authenticatedFetch(`/v1/admin/allegro/catalog/products?${params}`);
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.products)) throw new Error(data?.error || 'Nie udało się wyszukać produktów.');
        if (!wrapper.isConnected) return;
        status.textContent = data.products.length ? `Wyniki: ${data.products.length}. Wybierz właściwy produkt.` : 'Brak wyników. Spróbuj wyszukać po nazwie lub innym EAN.';
        for (const product of data.products) results.append(button(`${product.name} · kategoria ${product.categoryId}`, () => {
          if (busy) return;
          if (draft.categoryId !== product.categoryId) { draft.parameters = []; draft.parameterCategoryId = ''; }
          draft.allegroProductId = product.id; draft.categoryId = product.categoryId;
          markDirty(); renderEditor();
        }));
      } catch (error) { status.textContent = (error as Error).message; }
      finally { search.disabled = false; }
    })());
    const controls = text('div', '', 'al-product-matching-controls');
    controls.append(label, mode, search);
    wrapper.append(controls, status, results);
    if (draft.allegroProductId) wrapper.append(button('Usuń dopasowanie', () => {
      if (busy) return;
      draft.allegroProductId = ''; markDirty(); renderEditor();
    }));
    return wrapper;
  }
  function parameterField(draft: AllegroDraft, definition: AllegroParameterDefinition) {
    const saved = draft.parameters?.find(item => item.id === definition.id);
    const label = text('label', `${definition.name}${definition.required || definition.requiredForProduct ? ' *' : ''}${definition.unit ? ` (${definition.unit})` : ''}`);
    const update = (value: Partial<AllegroParameter>) => {
      if (busy) return;
      draft.parameterCategoryId = draft.categoryId;
      draft.parameters = [...(draft.parameters || []).filter(item => item.id !== definition.id),
        { id: definition.id, name: definition.name, product: definition.options?.describesProduct === true, ...value }];
      markDirty();
    };
    if (definition.type === 'dictionary') {
      const select = document.createElement('select'); select.dataset.parameterId = definition.id;
      select.setAttribute('aria-label', label.textContent!);
      select.multiple = definition.restrictions?.multipleChoices === true;
      if (!select.multiple) select.add(new Option('Wybierz wartość', ''));
      for (const item of definition.dictionary || []) {
        const option = new Option(item.value, item.id);
        option.selected = Boolean(saved?.valuesIds?.includes(item.id)); select.add(option);
      }
      if (!saved?.valuesIds?.length && !select.multiple) select.value = '';
      const custom = document.createElement('input'); custom.placeholder = 'Własna wartość'; custom.setAttribute('aria-label', `${definition.name} - własna wartość`);
      custom.value = saved?.values?.[0] || '';
      const change = () => {
        const valuesIds = Array.from(select.selectedOptions).map(option => option.value).filter(Boolean);
        custom.hidden = !(definition.options?.customValuesEnabled && valuesIds.includes(definition.options.ambiguousValueId || ''));
        update({ valuesIds, ...(!custom.hidden && custom.value.trim() ? { values: [custom.value.trim()] } : {}) });
      };
      custom.hidden = !(definition.options?.customValuesEnabled && saved?.valuesIds?.includes(definition.options.ambiguousValueId || ''));
      select.addEventListener('change', change); custom.addEventListener('input', change); label.append(select);
      const wrapper = document.createElement('div'); wrapper.append(label, custom); return wrapper;
    } else if (definition.restrictions?.range) {
      const from = document.createElement('input'), to = document.createElement('input');
      from.setAttribute('aria-label', `${definition.name} - od`); to.setAttribute('aria-label', `${definition.name} - do`);
      from.placeholder = 'Od'; to.placeholder = 'Do'; from.value = saved?.rangeValue?.from || ''; to.value = saved?.rangeValue?.to || '';
      const change = () => update({ rangeValue: { from: from.value.replace(',', '.'), to: to.value.replace(',', '.') } });
      from.addEventListener('input', change); to.addEventListener('input', change); label.append(from, to);
    } else {
      const multiple = (definition.restrictions?.allowedNumberOfValues || 1) > 1;
      const input = document.createElement(multiple ? 'textarea' : 'input'); input.dataset.parameterId = definition.id;
      input.value = saved?.values?.join('\n') || ''; if (multiple) input.placeholder = 'Każda wartość w osobnym wierszu';
      if (!multiple && definition.restrictions?.maxLength) input.maxLength = definition.restrictions.maxLength;
      input.addEventListener('input', () => update({ values: input.value.split('\n').map(value => ['integer', 'float'].includes(definition.type) ? value.trim().replace(',', '.') : value.trim()).filter(Boolean) }));
      label.append(input);
    }
    return label;
  }
  function categoryParameters(draft: AllegroDraft) {
    const wrapper = text('section', '', 'al-full al-category-parameters'); wrapper.dataset.categoryParameters = '';
    const status = text('p', 'Producenta i kod producenta wpisz powyżej. Podaj ID kategorii Allegro, aby pobrać pozostałe parametry.'); status.setAttribute('role', 'status');
    const fields = text('div', '', 'al-form-grid');
    const load = async () => {
      const categoryId = draft.categoryId;
      if (!/^\d+$/.test(categoryId) || busy) return;
      reload.disabled = true; status.textContent = 'Pobieranie parametrów kategorii…';
      try {
        if (!parameterRequests.has(categoryId)) parameterRequests.set(categoryId, (async () => {
          const response = await authenticatedFetch(`/v1/admin/allegro/categories/${categoryId}/parameters`);
          const data = await response.json().catch(() => null);
          if (!response.ok || !Array.isArray(data?.parameters)) throw new Error(data?.error || 'Nie udało się pobrać parametrów.');
          return data.parameters as AllegroParameterDefinition[];
        })().catch(error => { parameterRequests.delete(categoryId); throw error; }));
        const definitions = await parameterRequests.get(categoryId)!;
        if (!wrapper.isConnected || categoryId !== draft.categoryId) return;
        if (busy) { status.textContent = 'Kliknij „Pobierz parametry” po zakończeniu bieżącej operacji.'; return; }
        for (const [key, name] of [['manufacturer', 'Producent'], ['manufacturerCode', 'Kod producenta']] as const) {
          const definition = definitions.find(item => item.name.trim().toLocaleLowerCase('pl') === name.toLocaleLowerCase('pl'));
          const input = wrapper.closest('[data-product-id]')?.querySelector<HTMLInputElement>(`[data-field="${key}"]`);
          if (!input || !definition) continue;
          const saved = draft.parameters?.find(item => item.id === definition.id);
          if (!draft[key] && saved?.valuesIds?.length) input.value = saved.valuesIds.map(id => definition.dictionary?.find(item => item.id === id)?.value || '').filter(Boolean).join(', ');
          if (definition.dictionary?.length) {
            input.parentElement?.querySelector('datalist')?.remove();
            const list = document.createElement('datalist'); list.id = `al-${key}-${draft.productId}`;
            for (const item of definition.dictionary) list.append(new Option(item.value));
            input.setAttribute('list', list.id); input.parentElement?.append(list);
          }
        }
        fields.replaceChildren(...definitions.filter(item => item.id !== '11323' && !['producent', 'kod producenta'].includes(item.name.trim().toLocaleLowerCase('pl'))).map(item => parameterField(draft, item)));
        status.textContent = definitions.length ? '* Wymagane dla oferty lub nowego produktu. Uzupełnij brakujące dane; Allegro sprawdzi też wymagania zależne od wybranych wartości.' : 'Ta kategoria nie udostępnia dodatkowych parametrów.';
      } catch (error) { status.textContent = `${(error as Error).message} Pola Producent i Kod producenta powyżej nadal możesz uzupełnić i zapisać.`; }
      finally { reload.disabled = false; }
    };
    const reload = button('Pobierz parametry', () => void load());
    wrapper.append(text('h3', 'Parametry kategorii Allegro'), status, reload, fields);
    if (draft.categoryId) void load();
    return wrapper;
  }
  function manufacturerField(draft: AllegroDraft, key: 'manufacturer' | 'manufacturerCode', name: string) {
    const wrapper = editorField(draft, key, name);
    const input = wrapper.querySelector('input')!;
    input.setAttribute('aria-label', name);
    const matches = (item: AllegroParameter) => item.name.trim().toLocaleLowerCase('pl') === name.toLocaleLowerCase('pl') || (key === 'manufacturerCode' && item.id === '224017');
    const saved = draft.parameters?.find(matches);
    if (!draft[key]) input.value = saved?.values?.join(', ') || '';
    input.maxLength = 200;
    input.placeholder = saved?.valuesIds?.length ? 'Zapisana wartość Allegro - pobierz jej nazwę lub wpisz nową' : key === 'manufacturer' ? 'Nazwa producenta' : 'Kod nadany przez producenta';
    input.addEventListener('input', () => { draft.parameters = (draft.parameters || []).filter(item => !matches(item)); });
    return wrapper;
  }
  function renderEditor() {
    const cards = get('offer-cards'); cards.replaceChildren(); get('editing-count').textContent = `Oferty: ${editing.length}`; get('editing-count-footer').textContent = `Postęp: 0% (0/${editing.length})`;
    for (const draft of editing) {
      const product = products.find(item => String(item.id) === draft.productId)!;
      const card = text('article', '', 'al-card al-offer'); card.dataset.productId = draft.productId; card.setAttribute('role', 'listitem');
      const heading = text('div', '', 'al-offer-heading');
      const match = text('span', draft.allegroProductId ? 'Wybrano produkt Allegro' : draft.ean ? 'Powiązanie przez EAN / GTIN' : 'Brak EAN / GTIN', 'al-match-badge');
      const pricing = text('div', '', 'al-form-grid');
      const quantityField = editorField(draft, 'quantity', 'Ilość', 'number', 'al-heading-field');
      const priceField = editorField(draft, 'price', 'Cena (PLN)', 'text', 'al-heading-field');
      quantityField.querySelector('input')?.setAttribute('aria-label', 'Ilość');
      priceField.querySelector('input')?.setAttribute('aria-label', 'Cena (PLN)');
      pricing.append(quantityField, priceField);
      const options = text('div', '', 'al-strip-options');
      const editButton = button('Edytuj ofertę', () => { const details = card.querySelector<HTMLDetailsElement>('details'); if (details) details.open = !details.open; }, 'al-strip-option');
      editButton.setAttribute('aria-expanded', 'false'); options.append(editButton);
      heading.append(identity(product), pricing, match, options, button('Usuń', () => {
        if (dirty && !window.confirm('Usunąć ten produkt z formularza? Niezapisane zmiany tego szkicu zostaną utracone.')) return;
        editing = editing.filter(item => item !== draft); renderEditor(); if (!editing.length) backToCatalog(true);
      }, 'al-link'));
      const grid = text('div', '', 'al-form-grid'); grid.append(editorField(draft, 'title', 'Tytuł oferty', 'text', 'al-wide'), editorField(draft, 'categoryId', 'ID kategorii Allegro'), editorField(draft, 'ean', 'EAN / GTIN'));
      const condition = text('label', 'Stan produktu'), select = document.createElement('select'); select.dataset.field = 'condition';
      for (const [value, label] of [['', 'Wybierz stan'], ['new', 'Nowy'], ['used', 'Używany'], ['refurbished', 'Odnowiony']]) select.add(new Option(label, value));
      select.value = draft.condition; select.addEventListener('change', () => { draft.condition = select.value; clearFieldIssue(select); markDirty(); }); condition.append(select); grid.append(condition);
      const manufacturerFields = text('div', '', 'al-form-grid al-manufacturer-fields');
      manufacturerFields.append(manufacturerField(draft, 'manufacturer', 'Producent'), manufacturerField(draft, 'manufacturerCode', 'Kod producenta'));
      const details = document.createElement('details');
      const summary = document.createElement('summary'); const summaryText = text('span', '', 'al-offer-summary-text');
      summaryText.append(text('strong', 'Parametry i dane oferty'), text('small', 'Tytuł, kategoria, EAN, opis i warunki sprzedaży'));
      summary.append(summaryText, text('span', '⌄', 'al-offer-chevron')); details.append(summary);
      details.addEventListener('toggle', () => { editButton.textContent = details.open ? 'Zwiń ofertę' : 'Edytuj ofertę'; editButton.setAttribute('aria-expanded', String(details.open)); });
      const extra = text('div', '', 'al-form-grid');
      extra.append(categoryParameters(draft));
      extra.append(productMatching(draft));
      extra.append(editorField(draft, 'sku', 'SKU'));
      extra.append(
        settingField(draft, 'shippingRatesId', 'Cennik wysyłki', 'shippingRates'),
        templateField(draft),
        settingField(draft, 'returnPolicyId', 'Warunki zwrotów', 'returnPolicies'),
        settingField(draft, 'warrantyId', 'Warunki reklamacji', 'impliedWarranties'),
        handlingTimeField(draft),
        editorField(draft, 'responsibleProducerName', 'Producent odpowiedzialny (GPSR)')
      );
      const fields = text('div', '', 'al-offer-fields');
      fields.append(...Array.from(manufacturerFields.children), ...Array.from(grid.children), ...Array.from(extra.children));
      details.append(fields);
      const status = text('p', '', 'al-offer-feedback'); status.dataset.offerFeedback = ''; status.setAttribute('role', 'status');
      card.append(heading, details, status); cards.append(card);
    }
    renderSettingSelects();
  }
  function backToCatalog(force = false) {
    if (!force && dirty && !window.confirm('Wrócić do listy bez zapisania zmian? Zapisane wcześniej szkice pozostaną dostępne.')) return;
    dirty = false; get('catalog').hidden = false; get('editor').hidden = true; root!.querySelector('[data-step="editor"]')!.removeAttribute('aria-current'); root!.querySelector('[data-step="catalog"]')!.setAttribute('aria-current', 'step'); render(); field('search').focus();
  }
  const clearFieldIssue = (control: HTMLElement) => {
    control.closest('label')?.classList.remove('al-field-missing');
    control.removeAttribute('aria-invalid');
  };
  const fieldForIssue = (issue: string) => {
    const value = issue.toLocaleLowerCase('pl');
    if (value.startsWith('tytuł')) return 'title';
    if (value.startsWith('opis')) return 'offerTemplate';
    if (value.startsWith('cena')) return 'price';
    if (value.startsWith('ilość')) return 'quantity';
    if (value.startsWith('kategoria')) return 'categoryId';
    if (value.startsWith('stan produktu')) return 'condition';
    if (value.startsWith('cennik wysyłki')) return 'shippingRatesId';
    if (value.startsWith('warunki zwrotów')) return 'returnPolicyId';
    if (value.startsWith('warunki reklamacji')) return 'warrantyId';
    if (value.startsWith('czas wysyłki')) return 'handlingTime';
    if (value.startsWith('producent odpowiedzialny')) return 'responsibleProducerName';
    return '';
  };
  const displayIssue = (issue: string) => {
    const cleanIssue = issue.replaceAll('&#x20;', ' ');
    return cleanIssue.toLocaleLowerCase('pl').startsWith('producent odpowiedzialny') ? 'Producent odpowiedzialny (GPSR)' : cleanIssue;
  };
  const highlightPublicationIssues = (index: number, issues: string[]) => {
    const card = get('offer-cards').children[index] as HTMLElement;
    card.querySelectorAll<HTMLElement>('.al-field-missing').forEach(label => label.classList.remove('al-field-missing'));
    card.querySelectorAll<HTMLElement>('[aria-invalid="true"]').forEach(control => control.removeAttribute('aria-invalid'));
    for (const issue of issues) {
      const key = fieldForIssue(issue);
      if (!key) continue;
      const control = card.querySelector<HTMLElement>(`[data-field="${key}"]`);
      control?.closest('label')?.classList.add('al-field-missing');
      control?.setAttribute('aria-invalid', 'true');
    }
  };
  const cardFeedback = (index: number, message: string) => { const target = get('offer-cards').children[index].querySelector<HTMLElement>('[data-offer-feedback]')!; target.classList.remove('al-republication-feedback'); target.textContent = message; };
  function showPreviousOffer(index: number, result: any) {
    const id = result.publication.offerId;
    if (!result.replacementAvailable) {
      cardFeedback(index, `Oferta już istnieje na Allegro · ID: ${id} · status: ${result.remoteStatus || 'nieznany'}. Zarządzaj nią w zakładce Oferty.`);
      return;
    }
    const previous = result.previousOffer;
    cardFeedback(index, previous.status === 'ENDED'
      ? `Poprzednia oferta ${id} jest zakończona, ale nadal istnieje. Możesz utworzyć nową ofertę z nowym numerem.`
      : `Poprzednia oferta ${id} jest niedostępna w API Allegro (usunięta lub zarchiwizowana). Sprawdź, czy konto ${previous.login} jest właściwe.`);
    const target = get('offer-cards').children[index].querySelector<HTMLElement>('[data-offer-feedback]')!;
    target.classList.add('al-republication-feedback');
    target.append(button('Utwórz nową ofertę', () => void (async () => {
      if (busy) return;
      if (dirty) { feedback('Najpierw zapisz zmiany w szkicach.', true); return; }
      if (!window.confirm(`Utworzyć NOWĄ ofertę „${editing[index].title}” zamiast ${id} na koncie ${previous.login}? Potwierdź, że to właściwe konto Allegro. Nowa oferta otrzyma nowy numer i może wiązać się z opłatami. Poprzedniej oferty nie usuniemy.`)) return;
      busy = true;
      const controls = Array.from(get('editor').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input,button,select,textarea')).filter(control => !control.disabled);
      controls.forEach(control => control.disabled = true);
      try {
        const query = new URLSearchParams({ action: 'publish', replaceOfferId: id, confirmSellerId: previous.sellerId });
        const source = sourceForProduct(products.find(item => String(item.id) === editing[index].productId));
        const next = await api(`${base(source)}/${encodeURIComponent(editing[index].productId)}?${query}`, { method: 'POST' }, source);
        if (next.replacementAvailable || next.alreadyPublished) showPreviousOffer(index, next);
        else if (next.job) cardFeedback(index, `Publikacja w Centrum zadań · ${next.job.id}.`);
        else if (next.publication?.offerId) cardFeedback(index, `Nowa oferta przekazana do publikacji · Allegro ID: ${next.publication.offerId}.`);
        else throw new Error('Brak potwierdzenia publikacji. Sprawdź konto Allegro przed ponowieniem.');
      } catch (error) { cardFeedback(index, `Nie potwierdzono publikacji: ${(error as Error).message}`); }
      finally { busy = false; controls.forEach(control => control.disabled = false); }
    })()));
  }
  get('check').addEventListener('click', () => {
    editing.forEach((draft, index) => {
      try { const checked = normalizeDraft(draft), issues = draftIssues(checked); cardFeedback(index, issues.length ? `Do uzupełnienia: ${issues.join(', ')}.` : 'Podstawowe dane uzupełnione. Kategoria, parametry i zgodność oferty wymagają jeszcze weryfikacji w Allegro.'); }
      catch (error) { cardFeedback(index, (error as Error).message); }
    });
  });
  get('toggle-bulk').addEventListener('click', () => { const bulk = get<HTMLFormElement>('bulk'); bulk.hidden = !bulk.hidden; if (!bulk.hidden) bulk.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  get('save').addEventListener('click', async () => {
    if (busy) return;
    let payloads: AllegroDraft[];
    try { payloads = editing.map(draft => normalizeDraft(draft)); }
    catch (error) { feedback((error as Error).message, true); get<HTMLButtonElement>('check').click(); return; }
    busy = true;
    // Freeze the form while saving so a completed response cannot mark newer edits as saved.
    const controls = Array.from(get('editor').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input,button,select,textarea')).filter(control => !control.disabled);
    controls.forEach(control => control.disabled = true); get('save-state').textContent = 'Zapisywanie szkiców…';
    let saved = 0;
    try {
      for (const [index, draft] of payloads.entries()) {
        try { const source = sourceForProduct(products.find(item => String(item.id) === draft.productId)); const result = await api(`${base(source)}/${encodeURIComponent(draft.productId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }, source); drafts.set(draft.productId, result.draft); Object.assign(editing[index], result.draft); saved++; cardFeedback(index, 'Szkic zapisany.'); }
        catch (error) { cardFeedback(index, `Nie zapisano: ${(error as Error).message}`); }
      }
      dirty = saved !== payloads.length;
      get('save-state').textContent = dirty ? `Zapisano ${saved} z ${payloads.length} szkiców. Ponów zapis pozostałych zmian.` : isLocalPreview() ? 'Zapisano w lokalnym podglądzie' : 'Wszystkie szkice zapisane na koncie';
      feedback(dirty ? 'Nie wszystkie szkice zostały zapisane. Szczegóły znajdują się przy produktach.' : 'Zapisano szkice. Możesz wrócić do nich po odświeżeniu strony.', dirty);
    } finally { busy = false; controls.forEach(control => control.disabled = false); }
  });
  get('publish').addEventListener('click', async () => {
    if (busy) return;
    if (!allegroConnected) { feedback('Połącz konto Allegro w zakładce Integracje.', true); return; }
    let payloads: AllegroDraft[];
    try { payloads = editing.map(draft => normalizeDraft(draft)); }
    catch (error) { feedback((error as Error).message, true); get<HTMLButtonElement>('check').click(); return; }
    const invalid = editing.map((draft, index) => ({ index, issues: publicationIssues(draft) }));
    editing.forEach((_, index) => highlightPublicationIssues(index, []));
    const blocking = invalid.filter(item => item.issues.length);
    if (blocking.length) {
      blocking.forEach(item => {
        highlightPublicationIssues(item.index, item.issues);
        cardFeedback(item.index, `Do uzupełnienia przed publikacją: ${item.issues.map(displayIssue).join(', ')}.`);
        get('offer-cards').children[item.index].querySelector<HTMLDetailsElement>('details')!.open = true;
      });
      feedback('Uzupełnij pola wskazane przy ofertach, zapisz szkice i spróbuj ponownie.', true); return;
    }
    if (!window.confirm(`Opublikować ${editing.length} ${editing.length === 1 ? 'ofertę' : 'oferty'} na połączonym koncie Allegro? Ta operacja może naliczyć opłaty zgodnie z cennikiem Allegro.`)) return;
    busy = true;
    const controls = Array.from(get('editor').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input,button,select,textarea')).filter(control => !control.disabled);
    controls.forEach(control => control.disabled = true); get('save-state').textContent = 'Zapisywanie szkiców przed publikacją…';
    let published = 0, existingOffers = 0, awaitingConfirmation = 0;
    try {
      for (const [index, draft] of payloads.entries()) {
        try {
          const source = sourceForProduct(products.find(item => String(item.id) === draft.productId));
          const saved = await api(`${base(source)}/${encodeURIComponent(draft.productId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }, source);
          drafts.set(draft.productId, saved.draft); Object.assign(editing[index], saved.draft);
        } catch (error) {
          cardFeedback(index, `Nie zapisano opisu przed publikacją: ${(error as Error).message}`);
          dirty = true; get('save-state').textContent = 'Nie zapisano wszystkich szkiców';
          feedback('Publikacja wstrzymana, bo nie udało się zapisać aktualnej treści szkicu. Sprawdź błąd przy produkcie.', true);
          return;
        }
      }
      dirty = false;
      get('save-state').textContent = 'Publikowanie ofert…';
      for (const [index, draft] of editing.entries()) {
        try {
          const source = sourceForProduct(products.find(item => String(item.id) === draft.productId));
          const result = await api(`${base(source)}/${encodeURIComponent(draft.productId)}?action=publish`, { method: 'POST' }, source);
          if (result.replacementAvailable || result.alreadyPublished) {
            if (result.replacementAvailable) awaitingConfirmation++; else existingOffers++;
            showPreviousOffer(index, result); continue;
          }
          if (result.job) {
            published++; cardFeedback(index, `Zadanie publikacji. Status i wynik sprawdzisz w Centrum zadań · ${result.job.id}.`); continue;
          }
          const id = result.publication?.offerId;
          if (!id) throw new Error('Brak identyfikatora oferty w odpowiedzi.');
          published++; cardFeedback(index, `${result.alreadyPublished ? 'Oferta była już utworzona' : 'Przekazano do publikacji'} · Allegro ID: ${id}.`);
        } catch (error) { cardFeedback(index, `Nie opublikowano: ${(error as Error).message}`); }
      }
      get('save-state').textContent = `Nowe publikacje: ${published} · Istniejące oferty: ${existingOffers} · Do potwierdzenia: ${awaitingConfirmation}`;
      feedback(awaitingConfirmation ? 'Sprawdź poprzednie oferty i potwierdź utworzenie nowych przy wybranych produktach.' : published + existingOffers === editing.length ? 'Zakończono zlecanie publikacji. Wyniki sprawdzisz w Centrum zadań. Szczegóły znajdują się przy produktach.' : 'Nie wszystkie oferty zostały obsłużone. Sprawdź komunikaty przy produktach.', published + existingOffers + awaitingConfirmation !== editing.length);
    } finally { busy = false; controls.forEach(control => control.disabled = false); }
  });
  get<HTMLFormElement>('bulk').addEventListener('submit', event => {
    event.preventDefault(); const data = new FormData(get<HTMLFormElement>('bulk'));
    const category = String(data.get('category') || ''), quantity = String(data.get('quantity') || ''), percent = String(data.get('percent') || ''), price = String(data.get('price') || ''), condition = String(data.get('condition') || '');
    if (!category && !quantity && !percent && !price && !condition) return;
    if (price && percent) { feedback('Wpisz cenę stałą albo zmianę procentową - wybierz jedno pole.', true); return; }
    try {
      const updated = editing.map(draft => {
        const next = structuredClone(draft);
        if (category && category !== next.categoryId) { next.categoryId = category; next.parameters = []; next.parameterCategoryId = ''; next.allegroProductId = ''; }
        if (quantity) next.quantity = Number(quantity);
        if (condition) next.condition = condition;
        if (price) next.price = Number(price).toFixed(2);
        if (percent) {
          if (!next.price || !Number.isFinite(Number(next.price.replace(',', '.')))) throw new Error('Uzupełnij ceny wszystkich szkiców przed zmianą procentową.');
          next.price = (Number(next.price.replace(',', '.')) * (1 + Number(percent) / 100)).toFixed(2);
        }
        return normalizeDraft(next);
      });
      editing = updated;
    } catch (error) { feedback((error as Error).message, true); return; }
    markDirty(); renderEditor(); feedback('Zastosowano zmiany w formularzu. Zapisz szkice, aby je zachować.');
  });
  for (const key of ['safetyInformation', 'responsibleProducerName'] as const) {
    const input = root!.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-common="${key}"]`)!;
    input.addEventListener('input', () => {
      for (const draft of editing) draft[key] = input.value;
      get('offer-cards').querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${key}"]`).forEach(field => { field.value = input.value; clearFieldIssue(field); });
      markDirty();
    });
  }
  get('apply-common').addEventListener('click', () => {
    root!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-common]').forEach(input => { if (input.value.trim()) for (const draft of editing) (draft as any)[input.dataset.common!] = input.value.trim(); });
    markDirty(); renderEditor(); feedback('Wspólne ustawienia zastosowane. Zapisz szkice, aby je zachować.');
  });
  get('load-settings').addEventListener('click', () => void loadSettings());
  get('back').addEventListener('click', () => backToCatalog());
  get('open-selected').addEventListener('click', () => openListingSettings([...selected]));
  get<HTMLFormElement>('listing-settings-form').addEventListener('submit', event => {
    event.preventDefault();
    const settings = Object.fromEntries(new FormData(event.currentTarget as HTMLFormElement).entries());
    localStorage.setItem('sellio-allegro-listing-settings-v1', JSON.stringify(settings));
    const ids = [...pendingEditorIds];
    get<HTMLDialogElement>('listing-settings').close(); pendingEditorIds = [];
    openEditor(ids);
  });
  for (const name of ['listing-settings-close', 'listing-settings-cancel']) get(name).addEventListener('click', closeListingSettings);
  get<HTMLDialogElement>('listing-settings').addEventListener('cancel', () => { pendingEditorIds = []; });
  try {
    const settings = JSON.parse(localStorage.getItem('sellio-allegro-listing-settings-v1') || '{}');
    for (const [name, value] of Object.entries(settings)) {
      const controls = root.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[data-listing-settings-form] [name="${CSS.escape(name)}"]`);
      for (const control of controls) {
        if (control instanceof HTMLInputElement) control.checked = control.value === value;
        else if (typeof value === 'string') control.value = value;
      }
    }
  } catch {}
  get('run-batch').addEventListener('click', () => void runBatch(field('batch-action').value, [...selected]));
  get('retry-batch').addEventListener('click', () => { if (retryBatch) void runBatch(retryBatch.action, [...retryBatch.ids]); });
  get('select-filtered').addEventListener('click', () => { for (const product of filtered()) selected.add(String(product.id)); render(); });
  get('clear-selection').addEventListener('click', () => { selected.clear(); render(); });
  let filtersBound = false;
  const bindFilters = () => {
  if (filtersBound || !root.querySelector('[data-products-filters] input') || !root.querySelector('[data-products-stock-native]')) return;
    filtersBound = true;
    storePicker = root.querySelector<HTMLSelectElement>('[data-products-store-native]');
    for (const name of ['stock', 'page-size']) {
      const select = field(name) as HTMLSelectElement;
      const saved = readTablePreference(name, select.value);
      if (Array.from(select.options).some(option => option.value === saved)) select.value = saved;
    }
    for (const name of ['search', 'stock', 'status', 'page-size']) field(name).addEventListener(name === 'search' ? 'input' : 'change', () => {
      if (name !== 'search' && name !== 'status') writeTablePreference(name, field(name).value);
      page = 1; render();
    });
    storePicker?.addEventListener('change', () => { writeTablePreference('store', storePicker!.value); store = stores.find(item => item.id === storePicker!.value); void loadCatalog(); });
    render();
  };
  bindFilters();
  window.addEventListener('allegro:filters-ready', bindFilters);
  get('prev').addEventListener('click', () => { page--; render(); }); get('next').addEventListener('click', () => { page++; render(); });
  window.addEventListener('beforeunload', event => { if (dirty || busy) { event.preventDefault(); event.returnValue = ''; } });
  async function initialize() {
    get('data-skeleton').hidden = false;
    try {
      // Use the same connection as Products and Import/Export, not the first name match.
      const response = await authenticatedFetch('/v1/admin/integrations/stores');
      if (!response.ok) throw new Error('Nie udało się potwierdzić aktywnych katalogów. Spróbuj ponownie.');
      const active: AllegroStore[] = await response.json();
      if (!Array.isArray(active)) throw new Error('Nieprawidłowa odpowiedź aktywnych katalogów.');
      const savedStores = active
        .filter(entry => ['woocommerce', 'prestashop', 'csv', 'subiekt'].includes(entry.provider || ''))
        .map(entry => ({ ...entry, credentials: { ...entry.credentials, backend_url: entry.credentials?.backend_url || location.origin } }));
      const productStore = savedStores.find(entry => entry.provider === 'woocommerce');
      const hiddenIds = new Set(['55963a29-fb18-48d6-bc74-6da746d11b92', 'cf2c43f2-b79a-400d-bca4-d8a1d521f786', '53a3eb8c-d092-48e4-bc71-6dd5d70a1bc9', 'e22339cf-5aa3-45c9-80fb-a86e9a086e2f']);
      const catalogs = new Map<string, AllegroStore>();
      for (const entry of savedStores) {
        if (hiddenIds.has(entry.id)) continue;
        const key = `${entry.provider || 'woocommerce'}:${String(entry.site_url || entry.external_id).trim().replace(/\/$/, '').toLocaleLowerCase('pl')}`;
        const current = catalogs.get(key);
        if (!current || entry.id === productStore?.id) catalogs.set(key, entry);
      }
      stores = [...catalogs.values()]; store = undefined;
      const requestedStore = pendingStoreId ? stores.find(item => item.id === pendingStoreId || item.external_id === pendingStoreId) : undefined;
      storePicker = root!.querySelector<HTMLSelectElement>('[data-products-store-native]');
      if (storePicker) {
        const select = storePicker; select.replaceChildren();
        select.add(new Option('Wszystkie magazyny', ''));
        if (!stores.length) select.options[0].textContent = 'Brak połączonych magazynów';
        for (const entry of stores) {
          const provider = entry.provider === 'subiekt' ? 'Subiekt GT' : entry.provider === 'prestashop' ? 'PrestaShop' : 'WooCommerce';
          const duplicateName = stores.filter(other => other.name === entry.name).length > 1;
          const date = entry.created_at ? new Date(entry.created_at) : null;
          const details = duplicateName ? ` · ${entry.site_url}${date && !Number.isNaN(date.getTime()) ? ` · ${date.toLocaleString('pl-PL')}` : ''}` : '';
          const source = entry.id === productStore?.id && stores.length > 1 ? ' · katalog z zakładki Produkty' : '';
          select.add(new Option(entry.provider === 'csv' ? 'Produkty bez sklepu' : `${provider} · ${entry.name}${details}${source}`, entry.id));
        }
        const savedStore = readTablePreference('store', '');
        select.value = requestedStore?.id || (stores.some(item => item.id === savedStore) ? savedStore : '');
        store = stores.find(item => item.id === select.value);
        window.dispatchEvent(new CustomEvent('allegro:filters-stores', { detail: { stores: [...select.options].slice(1).map(option => ({ value: option.value, label: option.textContent || option.value })) } }));
      }
      await loadCatalog();
      if (pendingProductId) {
        const pendingProduct = products.find(item => String(item.id) === pendingProductId && (!pendingStoreId || item.__storeId === requestedStore?.id || item.__storeId === pendingStoreId));
        window.history.replaceState({}, '', window.location.pathname);
        if (pendingProduct) {
          selected = new Set([pendingProductId]);
          openEditor([pendingProductId]);
        } else {
          feedback('Nie znaleziono produktu wskazanego z katalogu Sellnexo.', true);
        }
      }
    } catch (error) { loadFailed = true; feedback((error as Error).message, true); storePicker?.replaceChildren(new Option('Nie udało się pobrać magazynów', '')); render(); }
    finally { get('data-skeleton').hidden = true; render(); }
  }
  void initialize();
  void loadOfferTemplates();
  void authenticatedFetch('/v1/admin/allegro/status').then(async response => {
    if (!response.ok) throw new Error('Status unavailable');
    const status = await response.json();
    allegroConnected = Boolean(status.connected && !status.reconnect);
    render();
    get('editor-account').textContent = status.account?.login ? `(Konto ${status.account.login})` : '';
    if (allegroConnected) await loadSettings();
  }).catch(() => { get('editor-account').textContent = ''; });
}
