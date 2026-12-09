/** Local fixtures only. No shop/API state is read or written by the catalog. */
const products = [
  { id: 1, name: 'Plecak miejski', sku: 'SNX-001', stock: 24, price: 129.9, store: 'WooCommerce' },
  { id: 2, name: 'Kurtka outdoor', sku: 'SNX-002', stock: 8, price: 249.9, store: 'PrestaShop' },
  { id: 3, name: 'Bidon termiczny', sku: 'SNX-003', stock: 0, price: 49, store: 'WooCommerce' },
  { id: 4, name: 'Buty trekkingowe', sku: 'SNX-004', stock: 15, price: 319, store: 'PrestaShop' },
  { id: 5, name: 'Torba podróżna', sku: 'SNX-005', stock: 10, price: 179, store: 'WooCommerce' },
  { id: 6, name: 'Czapka zimowa', sku: 'SNX-006', stock: 32, price: 39.9, store: 'PrestaShop' },
];

export function initCatalogTable(root: HTMLElement, notify: (message: string) => void) {
  const table = root.querySelector<HTMLElement>('[data-ds-table]')!;
  const get = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-ds-${name}]`)!;
  const search = get<HTMLInputElement>('search');
  const store = get<HTMLSelectElement>('store');
  const sort = get<HTMLSelectElement>('sort');
  const perPage = get<HTMLSelectElement>('per-page');
  const selectPage = get<HTMLInputElement>('select-page');
  const bulk = get<HTMLButtonElement>('bulk');
  const dialog = root.querySelector<HTMLDialogElement>('#ds-batch-dialog')!;
  let page = 1;
  let selected = new Set<number>();
  let snapshot: number[] = [];
  let failed: number[] = [];
  let completed: number[] = [];
  const filtered = () => products.filter(product =>
    `${product.name} ${product.sku}`.toLocaleLowerCase('pl').includes(search.value.trim().toLocaleLowerCase('pl')) &&
    (!store.value || store.value === product.store)
  ).sort((a,b) => sort.value === 'price' ? b.price-a.price : sort.value === 'stock' ? b.stock-a.stock : a.name.localeCompare(b.name,'pl'));
  const visible = () => filtered().slice((page-1)*Number(perPage.value), page*Number(perPage.value));

  function render() {
    const all = filtered();
    const pages = Math.max(1,Math.ceil(all.length/Number(perPage.value)));
    page = Math.min(page,pages);
    const rows = visible();
    // Interpolations below are fixed fixtures or numeric IDs, never user-provided HTML.
    get('rows').innerHTML = rows.map(product => `<tr data-selected="${selected.has(product.id)}">
      <td><input type="checkbox" data-ds-select="${product.id}" aria-label="Zaznacz ${product.name}" ${selected.has(product.id) ? 'checked' : ''}></td>
      <td><span class="ds-thumbnail" aria-label="Brak zdjęcia">—</span></td>
      <td><strong>${product.name}</strong><small>${product.sku} · ID ${product.id}</small></td>
      <td>${product.stock} szt.${product.stock === 0 ? '<small>Brak w magazynie</small>' : ''}</td>
      <td class="ds-number">${product.price.toLocaleString('pl-PL',{style:'currency',currency:'PLN'})}</td>
      <td><span class="ds-badge">${product.store}</span></td>
      <td><button type="button" data-ds-inspect="${product.id}" aria-label="Szczegóły: ${product.name}">Otwórz</button></td>
    </tr>`).join('') || '<tr><td colspan="7">Brak wyników. Zmień wyszukiwanie lub magazyn.</td></tr>';
    const count = rows.filter(product => selected.has(product.id)).length;
    selectPage.checked = !!rows.length && count === rows.length;
    selectPage.indeterminate = count > 0 && count < rows.length;
    selectPage.disabled = !rows.length;
    bulk.disabled = !selected.size;
    get('selected').textContent = `${selected.size} zaznaczonych`;
    get('count').textContent = `${all.length} produktów`;
    get('page').textContent = `${page} / ${pages}`;
    get<HTMLButtonElement>('prev').disabled = page === 1;
    get<HTMLButtonElement>('next').disabled = page === pages;
    get<HTMLButtonElement>('select-filtered').disabled = !all.length;
  }
  [search,store].forEach(input => input.addEventListener('input', () => { page=1; selected.clear(); render(); }));
  [sort,perPage].forEach(input => input.addEventListener('change', () => { page=1; render(); }));
  selectPage.addEventListener('change', () => { visible().forEach(p => selectPage.checked ? selected.add(p.id) : selected.delete(p.id)); render(); });
  get('select-filtered').addEventListener('click', () => { selected=new Set(filtered().map(p => p.id)); render(); });
  get('prev').addEventListener('click', () => { page--; render(); });
  get('next').addEventListener('click', () => { page++; render(); });
  table.addEventListener('change', event => {
    const target = event.target as HTMLInputElement;
    if (!target.matches('[data-ds-select]')) return;
    target.checked ? selected.add(Number(target.dataset.dsSelect)) : selected.delete(Number(target.dataset.dsSelect));
    // Update in place to preserve keyboard focus on the checkbox.
    target.closest('tr')!.setAttribute('data-selected', String(target.checked));
    const count = visible().filter(p => selected.has(p.id)).length;
    selectPage.checked = count === visible().length;
    selectPage.indeterminate = count > 0 && !selectPage.checked;
    get('selected').textContent = `${selected.size} zaznaczonych`;
    bulk.disabled = !selected.size;
  });
  table.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLElement>('[data-ds-inspect]');
    if (!button) return;
    const product = products.find(p => p.id === Number(button.dataset.dsInspect))!;
    notify(`${product.name} · ${product.sku} · ${product.stock} szt. · ${product.store}. Przykładowy rekord.`);
  });
  bulk.addEventListener('click', () => {
    snapshot = [...selected];
    get('batch-confirm').textContent = `Wybrano ${snapshot.length} produktów ze wszystkich zaznaczonych stron.`;
    dialog.returnValue = '';
    dialog.showModal();
  });
  function showResult() {
    get('batch-result').hidden = false;
    get('batch-summary').textContent = `Zakończono: ${completed.length} z ${snapshot.length}. Błędy: ${failed.length}.`;
    get('batch-items').replaceChildren(...snapshot.map(id => {
      const item=document.createElement('li');
      item.textContent=`${products.find(p => p.id===id)!.name}: ${failed.includes(id) ? 'błąd połączenia (symulacja)' : 'zapisano (symulacja)'}`;
      return item;
    }));
    get<HTMLButtonElement>('retry').disabled = !failed.length;
  }
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'apply') return;
    failed = snapshot.slice(-1);
    completed = snapshot.filter(id => !failed.includes(id));
    showResult();
    notify('Operacja demonstracyjna zakończona. Wynik znajduje się pod tabelą.');
  });
  get('retry').addEventListener('click', () => {
    const retried=failed.length;
    completed.push(...failed); failed=[]; showResult();
    notify(`Ponowiono wyłącznie ${retried} błędnych pozycji. Wszystkie zapisane w symulacji.`);
  });
  render();
}
