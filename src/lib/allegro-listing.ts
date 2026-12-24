import { authenticatedFetch, isLocalPreview } from './auth';
import { readTablePreference, writeTablePreference } from './table-preferences';
import type { WordpressStore } from './wordpress';
import { normalizeDraft, draftIssues, publicationIssues, parameterIssues, parameterField, type AllegroDraft } from './allegro-drafts';
import type { AllegroParameterDefinition } from './allegro-parameters';
import { combineProductDescription, normalizeAllegroText } from './allegro-description';

import { templateForProduct, type AllegroTemplate } from './allegro-templates';
import { listingDefaults, type Binding } from './allegro-bindings';

type Product = Record<string, any> & { __storeId?: string };
type AllegroStore = WordpressStore & { provider?: 'woocommerce' | 'prestashop' | 'csv' | 'subiekt' };
type AllegroSetting = { id: string; name: string };
type AllegroSettings = { shippingRates: AllegroSetting[]; returnPolicies: AllegroSetting[]; impliedWarranties: AllegroSetting[]; responsiblePersons: AllegroSetting[]; responsibleProducers: AllegroSetting[] };
export function initAllegroListing(feedback: (message: string, status?: 'error' | 'publication') => void) {
  const root = document.querySelector<HTMLElement>('[data-allegro-listing]');
  if (!root) return;
  const get = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-${name}]`)!;
  let confirming = false;
  const confirmListing = (message: string) => {
    if (confirming) return Promise.resolve(false);
    confirming = true;
    return new Promise<boolean>(resolve => window.dispatchEvent(new CustomEvent('allegro:confirm', { detail: { message, resolve: (value: boolean) => { confirming = false; resolve(value); } } })));
  };
  const listingQuery = new URLSearchParams(window.location.search);
  const pendingProductId = listingQuery.get('productId')?.trim() || '';
  const pendingStoreId = listingQuery.get('storeId')?.trim() || '';
  const currentTab = document.createElement('span'); currentTab.className = 'ao-current-tab'; currentTab.setAttribute('aria-label', 'Aktualna strona'); currentTab.textContent = '1'; get('prev').after(currentTab);
  const field = (name: string) => root.querySelector<HTMLInputElement | HTMLSelectElement>(name === 'search' ? '[data-products-filters] input' : `[data-${name === 'stock' ? 'products-stock-native' : name === 'status' ? 'products-status-native' : name}]`)!;
  window.addEventListener('allegro:table-ready', () => render());
  window.addEventListener('allegro:table-page', event => { page = Math.max(1, (event as CustomEvent<{ page: number }>).detail.page); render(); });
  window.addEventListener('allegro:table-selection', event => { selected = new Set((event as CustomEvent<{ ids: string[] }>).detail.ids); updateSelection(); });
  window.addEventListener('allegro:table-open', event => openListingSettings([(event as CustomEvent<{ id: string }>).detail.id]));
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
  let offerTemplates: AllegroTemplate[] = [], templateLoadError = '';
  let rules: Binding[] = [];
  let producerRequest: Promise<AllegroSetting[]> | undefined;
  const loadProducers = () => producerRequest ??= authenticatedFetch('/v1/admin/allegro/responsible-producers')
    .then(async r => r.ok ? (await r.json()).items.map(({id,name}: AllegroSetting) => ({id,name})) : [])
    .catch(() => []);
  let producers: AllegroSetting[] = [];
  async function loadBindings() {
    const response = await authenticatedFetch('/v1/admin/allegro/bindings');
    if (response.ok) rules = (await response.json()).rules || [];
    if (rules.some(r => r.producer)) producers = await loadProducers();
  }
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
    if (assigned) dirty = true;
    renderEditor();
  }
  const text = (tag: string, value: string, className = '') => { const element = document.createElement(tag); element.textContent = value; element.className = className; return element; };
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
  function setBusy(value: boolean) { busy = value; window.dispatchEvent(new CustomEvent('allegro:editor-busy', { detail: value })); }
  function markDirty() { dirty = true; get('save-state').textContent = 'Niezapisane zmiany'; }
  function renderSettingSelects() {
    root!.querySelectorAll<HTMLSelectElement>('select[data-setting]').forEach(select => {
      const key = select.dataset.setting as keyof AllegroSettings;
      const draft = select.dataset.productId ? editing.find(item => item.productId === select.dataset.productId) : undefined;
      const draftKey = (select.dataset.common || select.dataset.field) as keyof AllegroDraft | undefined;
      const shared = select.dataset.common && draftKey && editing.length && editing.every(item => item[draftKey] === editing[0][draftKey])
        ? String(editing[0][draftKey] || '') : '';
      const current = draft && draftKey ? String(draft[draftKey] || '') : shared || select.value;
      const label = key === 'shippingRates' ? 'cennik wysyłki' : key === 'responsiblePersons' ? 'osobę odpowiedzialną' : 'warunki';
      select.replaceChildren(new Option(allegroSettings ? `Wybierz ${label}` : 'Ustawienia niedostępne', ''));
      for (const item of allegroSettings?.[key] || []) select.add(new Option(item.name, item.id));
      if (current && !Array.from(select.options).some(option => option.value === current)) select.add(new Option(`Zapisane ustawienie (${current})`, current));
      select.value = current;
      select.disabled = !allegroSettings || !allegroSettings[key].length;
    });
    window.dispatchEvent(new CustomEvent('allegro:settings-updated'));
    renderEditor();
  }
  async function loadSettings() {
    if (settingsBusy) return;
    settingsBusy = true; get<HTMLButtonElement>('load-settings').hidden = true; get('settings-feedback').textContent = 'Pobieranie cenników i warunków z Allegro…';
    try {
      const [response, persons, responsibleProducers] = await Promise.all([
        authenticatedFetch('/v1/admin/allegro/settings'),
        authenticatedFetch('/v1/admin/allegro/responsible-persons').then(r => r.ok ? r.json() : null).catch(() => null),
        loadProducers(),
      ]);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.shippingRates) || !Array.isArray(data.returnPolicies) || !Array.isArray(data.impliedWarranties)) throw new Error(data?.error || 'Allegro zwróciło nieprawidłowe ustawienia sprzedaży.');
      allegroSettings = { ...data, responsiblePersons: persons?.items || [], responsibleProducers }; renderSettingSelects();
      const count = data.shippingRates.length + data.returnPolicies.length + data.impliedWarranties.length;
      get('settings-feedback').textContent = isLocalPreview() ? 'Przykładowe ustawienia demonstracyjne.' : !persons ? 'Nie udało się pobrać osób odpowiedzialnych.' : count ? 'Ustawienia sprzedaży pobrane z połączonego konta Allegro.' : 'Na koncie Allegro nie znaleziono cenników ani warunków sprzedaży.';
    } catch (error) {
      allegroSettings = null; renderSettingSelects(); get('settings-feedback').textContent = error instanceof Error ? error.message : 'Nie udało się pobrać ustawień Allegro.'; get<HTMLButtonElement>('load-settings').hidden = false;
    } finally { settingsBusy = false; }
  }
  function isAllegroListed(product: Product) {
    if (listedProductIds.has(String(product.id))) return true;
    if (product.allegro_offer_id || product.allegroOfferId || product.allegro_listed === true || product.is_allegro_listed === true) return true;
    const offers = Array.isArray(product.allegro_offers) ? product.allegro_offers : Array.isArray(product.allegroOffers) ? product.allegroOffers : [];
    return offers.some((offer: Product) => offer?.id && !['draft', 'ended', 'inactive'].includes(String(offer.status || '').toLowerCase()));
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
    get('empty-title').textContent = loadFailed ? 'Nie udało się wczytać magazynu' : !stores.length ? 'Brak magazynów produktów' : !products.length ? (store ? 'Ten magazyn jest pusty' : 'Brak produktów w magazynach') : 'Nie znaleziono produktów';
    get('empty-description').textContent = loadFailed ? 'Sprawdź komunikat powyżej i kliknij „Odśwież”. Błąd odczytu nie oznacza braku zaimportowanych produktów.' : !stores.length ? 'Dodaj magazyn w Integracjach, aby przygotowywać oferty.' : !products.length ? (stores.length > 1 ? 'Wybierz inne połączenie w polu „Magazyn”. Produkty mogą być zapisane pod innym połączeniem tego samego sklepu.' : 'Zaimportuj produkty ze sklepu, a następnie wróć do wystawiania.') : 'Zmień filtry lub przygotuj nowy szkic z listy produktów.';
    get<HTMLAnchorElement>('empty-import').hidden = loadFailed || products.length > 0;
    updateSelection();
    return;
    }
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
    } catch (error) { feedback((error as Error).message, 'error'); }
    finally { for (const product of productsToCheck) checkingSignatures.delete(String(product.sku)); }
  }
  async function loadCatalog() {
    if (busy) return;
    get('data-skeleton').hidden = false;
    setBusy(true); if (storePicker) storePicker.disabled = true; window.dispatchEvent(new CustomEvent('allegro:filters-lock', { detail: { locked: true } }));
    products = []; drafts.clear(); selected.clear(); listedProductIds.clear(); activatingProductIds.clear(); draftProductIds.clear(); checkedSignatures.clear(); checkingSignatures.clear(); page = 1; loadFailed = false; render(); feedback('');
    retryBatch = null; get('batch-report').hidden = true;
    try {
      const selectedStoreId = storePicker?.value;
      const selectedStore = selectedStoreId !== undefined ? stores.find(item => item.id === selectedStoreId) : store;
      store = selectedStore;
      if (!stores.length) { feedback('Dodaj magazyn w zakładce Integracje.'); return; }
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
    } catch (error) { loadFailed = true; feedback(error instanceof Error ? error.message : 'Nie udało się wczytać danych.', 'error'); }
    finally { get('data-skeleton').hidden = true; setBusy(false); if (storePicker) storePicker.disabled = !stores.length; window.dispatchEvent(new CustomEvent('allegro:filters-lock', { detail: { locked: false } })); render(); }
  }
  function fromProduct(product: Product): AllegroDraft {
    const { categoryId, shippingRatesId, responsiblePersonId, responsibleProducerId, templateId } = listingDefaults(rules, sourceForProduct(product)?.external_id || '', product);
    return { productId: String(product.id), sku: String(product.sku || ''), title: String(product.name || ''), price: String(product.price ?? ''), quantity: product.stock_quantity == null ? null : Number(product.stock_quantity),
      categoryId, ean: String(product.ean || product.global_unique_id || ''), description: combineProductDescription(product.short_description, product.description),
      images: (product.images || []).map((image: Product) => image.url).filter((url: unknown) => typeof url === 'string' && /^https:\/\//i.test(url)).slice(0, 16),
      condition: '', shippingRatesId, responsiblePersonId, returnPolicyId: '', warrantyId: '', handlingTime: '',
      responsibleProducerName: producers.find(item => item.id === responsibleProducerId)?.name,
      offerTemplate: offerTemplates.find(t => t.id === templateId) };
  }
  async function runBatch(action: string, ids: string[]) {
    if (busy || !ids.length) return;
    if (action === 'edit') { openEditor(ids); return; }
    if (!['save', 'delete', 'check'].includes(action)) return;
    const existing = ids.filter(id => drafts.has(id)).length;
    if (action === 'delete' && existing && !await confirmListing(`Usunąć zapisane szkice (${existing}) z Sellio? Produkty w magazynie pozostaną bez zmian.`)) return;
    setBusy(true); retryBatch = null; feedback('');
    const controls = Array.from(get('catalog').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button,select')).filter(control => !control.disabled);
    controls.forEach(control => control.disabled = true);
    get('catalog').setAttribute('aria-busy', 'true');
    get('batch-report').hidden = false; get('retry-batch').hidden = true; get('batch-errors').replaceChildren();
    document.getElementById('al-batch-title')!.focus();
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
      setBusy(false); controls.forEach(control => control.disabled = false); get('catalog').removeAttribute('aria-busy'); render();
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
    window.dispatchEvent(new CustomEvent('allegro:editor-reset')); feedback(''); renderSettingSelects(); get('back').focus();
  }

  function openListingSettings(ids: string[]) {
    if (busy || !ids.length) return;
    pendingEditorIds = ids;
    window.dispatchEvent(new CustomEvent('allegro:listing-settings-open'));
  }
  const categories = new Map<string, { category: string; definitions: AllegroParameterDefinition[] }>();
  function renderEditor() {
    get('editing-count').textContent = `Oferty: ${editing.length}`;
    get('editing-count-footer').textContent = `Postęp: 0% (0/${editing.length})`;
    window.dispatchEvent(new CustomEvent('allegro:editor-update', { detail: {
      drafts: editing, products, categories, templates: offerTemplates, templateError: templateLoadError, settings: allegroSettings,
      change: () => markDirty(),
    } }));
  }
  async function backToCatalog() {
    if (dirty && !await confirmListing('Wrócić do listy bez zapisania zmian? Zapisane wcześniej szkice pozostaną dostępne.')) return;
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
    if (value.startsWith('kategoria') || value.startsWith('id kategorii')) return 'categoryId';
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
  function validateOffers(indices = editing.map((_, index) => index), showSuccess = false) {
    const payloads: AllegroDraft[] = [];
    let first = -1;
    for (const index of indices) {
      const draft = editing[index];
      let checked = draft;
      const issues: string[] = [];
      try { checked = normalizeDraft(draft); payloads.push(checked); }
      catch (error) { issues.push((error as Error).message); }
      issues.push(...publicationIssues(checked));
      if (!checked.offerTemplate && checked.description) {
        try { normalizeAllegroText(checked.description); }
        catch (error) { issues.push((error as Error).message); }
      }
      const fields: string[] = issues.map(fieldForIssue).filter(Boolean);
      const metadata = categories.get(draft.productId);
      if (checked.categoryId && metadata?.category !== checked.categoryId) {
        issues.push('Poczekaj na parametry kategorii lub kliknij „Pobierz parametry”');
        fields.push('parameters');
      } else if (checked.categoryId && metadata) {
        for (const { parameter, reason } of parameterIssues(checked, metadata.definitions)) {
          fields.push(parameterField(parameter));
          issues.push(`${parameter.name} — ${reason}`);
        }
      }
      window.dispatchEvent(new CustomEvent('allegro:editor-issues', { detail: { id: draft.productId, fields } }));
      if (issues.length) {
        if (first < 0) first = index;
        cardFeedback(index, `Popraw przed publikacją: ${issues.map(displayIssue).join(' · ')}`, true);
      } else if (showSuccess) cardFeedback(index, 'Wymagane dane uzupełnione.');
    }
    if (first >= 0) {
      feedback('Uzupełnij wskazane pola przed wystawieniem ofert.', 'error');
      requestAnimationFrame(() => {
        const card = get('offer-cards').children[first];
        const target = card?.querySelector('.ant-form-item-has-error') || card?.querySelector('[data-offer-feedback]');
        target?.scrollIntoView({ block: 'center' });
        target?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
      });
      return null;
    }
    feedback('');
    return payloads;
  }
  function cardFeedback(index: number, message: string, error = false, run?: () => void) {
    window.dispatchEvent(new CustomEvent('allegro:offer-feedback', { detail: { id: editing[index].productId, message, error, run } }));
  }
  function revealError(index: number) {
    requestAnimationFrame(() => get('offer-cards').children[index]?.querySelector('[data-offer-feedback]')?.scrollIntoView({ block: 'center' }));
  }
  function showPreviousOffer(index: number, result: any) {
    const id = result.publication.offerId;
    if (!result.replacementAvailable) {
      cardFeedback(index, `Oferta już istnieje na Allegro · ID: ${id} · status: ${result.remoteStatus || 'nieznany'}. Zarządzaj nią w zakładce Oferty.`);
      return;
    }
    const previous = result.previousOffer;
    const message = previous.status === 'ENDED'
      ? `Poprzednia oferta ${id} jest zakończona, ale nadal istnieje. Możesz utworzyć nową ofertę z nowym numerem.`
      : `Poprzednia oferta ${id} jest niedostępna w API Allegro (usunięta lub zarchiwizowana). Sprawdź, czy konto ${previous.login} jest właściwe.`;
    const productId = editing[index].productId;
    cardFeedback(index, message, false, async () => {
      index = editing.findIndex(draft => draft.productId === productId);
      if (index < 0) return;
      if (busy) return;
      if (dirty) { feedback('Najpierw zapisz zmiany w szkicach.', 'error'); return; }
      if (!validateOffers([index])) return;
      if (!await confirmListing(`Utworzyć NOWĄ ofertę „${editing[index].title}” zamiast ${id} na koncie ${previous.login}? Potwierdź, że to właściwe konto Allegro. Nowa oferta otrzyma nowy numer i może wiązać się z opłatami. Poprzedniej oferty nie usuniemy.`)) return;
      setBusy(true);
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
      } catch (error) { cardFeedback(index, `Nie potwierdzono publikacji: ${(error as Error).message}`, true); revealError(index); }
      finally { setBusy(false); controls.forEach(control => control.disabled = false); }
    });
  }
  get('check').addEventListener('click', () => {
    if (!busy) validateOffers(undefined, true);
  });
  get('toggle-bulk').addEventListener('click', () => { const bulk = get<HTMLFormElement>('bulk'); bulk.hidden = !bulk.hidden; if (!bulk.hidden) bulk.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  get('save').addEventListener('click', async () => {
    if (busy) return;
    let payloads: AllegroDraft[];
    try { payloads = editing.map(draft => normalizeDraft(draft)); }
    catch (error) { feedback((error as Error).message, 'error'); get<HTMLButtonElement>('check').click(); return; }
    setBusy(true);
    // Freeze the form while saving so a completed response cannot mark newer edits as saved.
    const controls = Array.from(get('editor').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input,button,select,textarea')).filter(control => !control.disabled);
    controls.forEach(control => control.disabled = true); get('save-state').textContent = 'Zapisywanie szkiców…';
    let saved = 0;
    try {
      for (const [index, draft] of payloads.entries()) {
        try { const source = sourceForProduct(products.find(item => String(item.id) === draft.productId)); const result = await api(`${base(source)}/${encodeURIComponent(draft.productId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }, source); drafts.set(draft.productId, result.draft); Object.assign(editing[index], result.draft); saved++; cardFeedback(index, 'Szkic zapisany.'); }
        catch (error) { cardFeedback(index, `Nie zapisano: ${(error as Error).message}`, true); }
      }
      dirty = saved !== payloads.length;
      get('save-state').textContent = dirty ? `Zapisano ${saved} z ${payloads.length} szkiców. Ponów zapis pozostałych zmian.` : isLocalPreview() ? 'Zapisano w lokalnym podglądzie' : 'Wszystkie szkice zapisane na koncie';
      feedback(dirty ? 'Nie wszystkie szkice zostały zapisane. Szczegóły znajdują się przy produktach.' : 'Zapisano szkice. Możesz wrócić do nich po odświeżeniu strony.', dirty ? 'error' : undefined);
    } finally { setBusy(false); controls.forEach(control => control.disabled = false); }
  });
  get('publish').addEventListener('click', async () => {
    if (busy) return;
    const payloads = validateOffers();
    if (!payloads?.length) return;
    if (!allegroConnected) { feedback('Połącz konto Allegro w zakładce Integracje.', 'error'); return; }
    if (!await confirmListing(`Opublikować ${editing.length} ${editing.length === 1 ? 'ofertę' : 'oferty'} na połączonym koncie Allegro? Ta operacja może naliczyć opłaty zgodnie z cennikiem Allegro.`)) return;
    setBusy(true);
    const controls = Array.from(get('editor').querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input,button,select,textarea')).filter(control => !control.disabled);
    controls.forEach(control => control.disabled = true); get('save-state').textContent = 'Zapisywanie szkiców przed publikacją…';
    let published = 0, existingOffers = 0, awaitingConfirmation = 0;
    const failures: number[] = [];
    try {
      for (const [index, draft] of payloads.entries()) {
        try {
          const source = sourceForProduct(products.find(item => String(item.id) === draft.productId));
          const saved = await api(`${base(source)}/${encodeURIComponent(draft.productId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }, source);
          drafts.set(draft.productId, saved.draft); Object.assign(editing[index], saved.draft);
        } catch (error) {
          const reason = (error as Error).message;
          cardFeedback(index, `Nie zapisano szkicu przed publikacją: ${reason}`, true);
          revealError(index);
          dirty = true; get('save-state').textContent = 'Nie zapisano wszystkich szkiców';
          feedback(`Publikacja wstrzymana. Nie zapisano szkicu „${draft.title}”. ${reason}`, 'error');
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
          if (result.job?.status === 'failed' || result.job?.status === 'unknown') {
            const status = result.job.status === 'failed' ? 'Zadanie zakończyło się błędem.' : 'Wynik publikacji jest niepewny.';
            throw new Error(`${status} Sprawdź zadanie ${result.job.id} w Centrum zadań przed ponowieniem.`);
          }
          if (result.job?.id) {
            published++; cardFeedback(index, `Zlecono publikację · ID zadania: ${result.job.id}`); continue;
          }
          const id = result.publication?.offerId;
          if (!id) throw new Error('Brak identyfikatora oferty w odpowiedzi. Przed ponowieniem sprawdź Centrum zadań i konto Allegro.');
          published++; cardFeedback(index, `${result.alreadyPublished ? 'Oferta była już utworzona' : 'Przekazano do publikacji'} · Allegro ID: ${id}.`);
        } catch (error) {
          const reason = error instanceof TypeError
            ? 'Nie udało się potwierdzić wyniku. Przed ponowieniem sprawdź Centrum zadań i konto Allegro.'
            : (error as Error).message;
          const message = `„${draft.title}” — ${reason}`;
          failures.push(index);
          cardFeedback(index, message, true);
        }
      }
      get('save-state').textContent = `Nowe publikacje: ${published} · Istniejące oferty: ${existingOffers} · Do potwierdzenia: ${awaitingConfirmation}`;
      if (failures.length) {
        get('save-state').textContent += ` · Błędy: ${failures.length}`;
        feedback(`Nie potwierdzono publikacji (${failures.length} z ${editing.length}). Sprawdź wyróżnione oferty.`, 'error');
        revealError(failures[0]);
      } else {
        if (awaitingConfirmation) feedback('Sprawdź poprzednie oferty i potwierdź utworzenie nowych przy wybranych produktach.');
        else if (published) feedback(published === 1 ? 'Zlecono publikację oferty' : 'Zlecono publikację ofert', 'publication');
        else feedback(existingOffers === 1 ? 'Oferta już istnieje na Allegro.' : 'Oferty już istnieją na Allegro.');
      }
    } finally { setBusy(false); controls.forEach(control => control.disabled = false); }
  });
  get<HTMLFormElement>('bulk').addEventListener('submit', event => {
    event.preventDefault(); const data = new FormData(get<HTMLFormElement>('bulk'));
    const category = String(data.get('category') || ''), quantity = String(data.get('quantity') || ''), percent = String(data.get('percent') || ''), price = String(data.get('price') || ''), condition = String(data.get('condition') || '');
    if (!category && !quantity && !percent && !price && !condition) return;
    if (price && percent) { feedback('Wpisz cenę stałą albo zmianę procentową - wybierz jedno pole.', 'error'); return; }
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
    } catch (error) { feedback((error as Error).message, 'error'); return; }
    markDirty(); renderEditor(); feedback('Zastosowano zmiany w formularzu. Zapisz szkice, aby je zachować.');
  });
  for (const key of ['safetyInformation', 'responsibleProducerName'] as const) {
    const input = root!.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-common="${key}"]`)!;
    input.addEventListener('input', () => {
      for (const draft of editing) draft[key] = input.value;
      get('offer-cards').querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${key}"]`).forEach(field => { field.value = input.value; clearFieldIssue(field); });
      markDirty(); renderEditor();
    });
  }
  get('apply-common').addEventListener('click', () => {
    root!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-common]').forEach(input => { if (input.value.trim()) for (const draft of editing) (draft as any)[input.dataset.common!] = input.value.trim(); });
    markDirty(); renderEditor(); feedback('Wspólne ustawienia zastosowane. Zapisz szkice, aby je zachować.');
  });
  get('load-settings').addEventListener('click', () => void loadSettings());
  get('back').addEventListener('click', () => backToCatalog());
  get('open-selected').addEventListener('click', () => openListingSettings([...selected]));
  window.addEventListener('allegro:listing-settings-submit', () => {
    const ids = [...pendingEditorIds];
    pendingEditorIds = [];
    if (ids.length) openEditor(ids);
  });
  window.addEventListener('allegro:listing-settings-cancel', () => { pendingEditorIds = []; });
  get('run-batch').addEventListener('click', () => void runBatch(field('batch-action').value, [...selected]));
  get('retry-batch').addEventListener('click', () => { if (retryBatch) void runBatch(retryBatch.action, [...retryBatch.ids]); });
  get('select-filtered').addEventListener('click', () => { for (const product of filtered()) selected.add(String(product.id)); render(); });
  get('clear-selection').addEventListener('click', () => { selected.clear(); render(); });
  let productStoreId = '';
  function syncStorePicker() {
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
          const source = entry.id === productStoreId && stores.length > 1 ? ' · katalog z zakładki Produkty' : '';
          select.add(new Option(entry.provider === 'csv' ? 'Produkty bez sklepu' : `${provider} · ${entry.name}${details}${source}`, entry.id));
        }
        select.value = store?.id || '';
        window.dispatchEvent(new CustomEvent('allegro:filters-stores', { detail: { selected: store?.id || '', stores: [...select.options].slice(1).map(option => ({ value: option.value, label: option.textContent || option.value })) } }));
      }
  }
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
    syncStorePicker();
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
      productStoreId = productStore?.id || '';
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
      store = requestedStore;
      syncStorePicker();
      await loadCatalog();
      if (pendingProductId) {
        const pendingProduct = products.find(item => String(item.id) === pendingProductId && (!pendingStoreId || item.__storeId === requestedStore?.id || item.__storeId === pendingStoreId));
        window.history.replaceState({}, '', window.location.pathname);
        if (pendingProduct) {
          selected = new Set([pendingProductId]);
          openEditor([pendingProductId]);
        } else {
          feedback('Nie znaleziono produktu wskazanego z katalogu Sellnexo.', 'error');
        }
      }
    } catch (error) { loadFailed = true; feedback((error as Error).message, 'error'); storePicker?.replaceChildren(new Option('Nie udało się pobrać magazynów', '')); render(); }
    finally { get('data-skeleton').hidden = true; render(); }
  }
  void Promise.allSettled([loadOfferTemplates(), loadBindings()]).then(initialize);
  void authenticatedFetch('/v1/admin/allegro/status').then(async response => {
    if (!response.ok) throw new Error('Status unavailable');
    const status = await response.json();
    allegroConnected = Boolean(status.connected && !status.reconnect);
    render();
    if (allegroConnected || isLocalPreview()) await loadSettings();
  }).catch(() => { /* Keep the disconnected state when status is unavailable. */ });
}
