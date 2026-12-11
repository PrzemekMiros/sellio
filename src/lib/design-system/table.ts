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
  const search = get<HTMLInputElement>('search'), store = get<HTMLSelectElement>('store'), sort = get<HTMLSelectElement>('sort'), perPage = get<HTMLSelectElement>('per-page');
  const selectPage = get<HTMLInputElement>('select-page'), bulk = get<HTMLButtonElement>('bulk'), dialog = root.querySelector<HTMLDialogElement>('#ds-batch-dialog')!;
  let page = 1, selected = new Set<number>(), snapshot: number[] = [], failed: number[] = [], completed: number[] = [];
  const filtered = () => products.filter(p => `${p.name} ${p.sku}`.toLocaleLowerCase('pl').includes(search.value.trim().toLocaleLowerCase('pl')) && (!store.value || store.value === p.store)).sort((a,b) => sort.value === 'price' ? b.price-a.price : sort.value === 'stock' ? b.stock-a.stock : a.name.localeCompare(b.name,'pl'));
  const visible = () => filtered().slice((page-1)*Number(perPage.value), page*Number(perPage.value));
  function render() {
    const all = filtered(), pages = Math.max(1, Math.ceil(all.length / Number(perPage.value))); page = Math.min(page, pages); const rows = visible();
    get('rows').innerHTML = rows.map(p => `<tr class="border-b border-[var(--border)] align-middle"><td class="p-3"><input type="checkbox" data-ds-select="${p.id}" aria-label="Zaznacz ${p.name}" ${selected.has(p.id) ? 'checked' : ''}></td><td class="p-3"><span class="grid size-9 place-items-center rounded border border-dashed border-[var(--border)] text-[var(--muted)]">—</span></td><td class="p-3"><strong class="block">${p.name}</strong><small class="text-[var(--muted)]">${p.sku} · ID ${p.id}</small></td><td class="p-3">${p.stock} szt.${p.stock === 0 ? '<small class="block text-[var(--danger)]">Brak w magazynie</small>' : ''}</td><td class="p-3 text-right tabular-nums">${p.price.toLocaleString('pl-PL',{style:'currency',currency:'PLN'})}</td><td class="p-3"><span class="rounded-full border border-[var(--border)] px-2 py-1 text-[.7rem]">${p.store}</span></td><td class="p-3"><button class="rounded border border-[var(--border)] px-2 py-1 text-[.75rem] font-semibold hover:border-[var(--accent)]" type="button" data-ds-inspect="${p.id}">Otwórz</button></td></tr>`).join('') || '<tr><td class="p-4" colspan="7">Brak wyników. Zmień wyszukiwanie lub magazyn.</td></tr>';
    const count = rows.filter(p => selected.has(p.id)).length; selectPage.checked = !!rows.length && count === rows.length; selectPage.indeterminate = count > 0 && count < rows.length; selectPage.disabled = !rows.length; bulk.disabled = !selected.size; get('selected').textContent = `${selected.size} zaznaczonych`; get('count').textContent = `${all.length} produktów`; get('page').textContent = `${page} / ${pages}`; get<HTMLButtonElement>('prev').disabled = page === 1; get<HTMLButtonElement>('next').disabled = page === pages; get<HTMLButtonElement>('select-filtered').disabled = !all.length;
  }
  [search, store].forEach(input => input.addEventListener('input', () => { page=1; selected.clear(); render(); })); [sort, perPage].forEach(input => input.addEventListener('change', () => { page=1; render(); }));
  selectPage.addEventListener('change', () => { visible().forEach(p => selectPage.checked ? selected.add(p.id) : selected.delete(p.id)); render(); }); get('select-filtered').addEventListener('click', () => { selected = new Set(filtered().map(p => p.id)); render(); }); get('prev').addEventListener('click', () => { page--; render(); }); get('next').addEventListener('click', () => { page++; render(); });
  table.addEventListener('change', e => { const input = e.target as HTMLInputElement; if (!input.matches('[data-ds-select]')) return; input.checked ? selected.add(Number(input.dataset.dsSelect)) : selected.delete(Number(input.dataset.dsSelect)); render(); });
  table.addEventListener('click', e => { const button = (e.target as Element).closest<HTMLElement>('[data-ds-inspect]'); if (!button) return; const product = products.find(p => p.id === Number(button.dataset.dsInspect))!; notify(`${product.name} · ${product.sku} · ${product.stock} szt. · ${product.store}. Przykładowy rekord.`); });
  bulk.addEventListener('click', () => { snapshot = [...selected]; get('batch-confirm').textContent = `Wybrano ${snapshot.length} produktów.`; dialog.returnValue=''; dialog.showModal(); });
  function showResult() { get('batch-result').hidden=false; get('batch-summary').textContent=`Zakończono: ${completed.length} z ${snapshot.length}. Błędy: ${failed.length}.`; get('batch-items').replaceChildren(...snapshot.map(id => { const item=document.createElement('li'); item.textContent=`${products.find(p=>p.id===id)!.name}: ${failed.includes(id) ? 'błąd połączenia (symulacja)' : 'zapisano (symulacja)'}`; return item; })); get<HTMLButtonElement>('retry').disabled=!failed.length; }
  dialog.addEventListener('close', () => { if (dialog.returnValue !== 'apply') return; failed=snapshot.slice(-1); completed=snapshot.filter(id=>!failed.includes(id)); showResult(); notify('Operacja demonstracyjna zakończona.'); }); get('retry').addEventListener('click', () => { completed.push(...failed); failed=[]; showResult(); notify('Ponowiono błędne pozycje.'); }); render();
}
