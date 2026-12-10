export function createOfferTable(root: HTMLElement, onUpdate: (ids: string[]) => void, onActivate: (ids: string[]) => void, onRepair: (id: string) => void) {
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  let locked = false;
  let rows: any[] = [], selected = new Set<string>();
  const node = (tag: string, value = '', className = '') => { const result = document.createElement(tag); result.textContent = value; result.className = className; return result; };
  function selection() {
    get('selected-count').textContent = `Wybrano: ${selected.size}`;
    get<HTMLButtonElement>('update-selected').disabled = locked || selected.size === 0;
    get<HTMLButtonElement>('activate-selected').disabled = locked || !rows.some(row => selected.has(row.id) && row.publication?.status === 'INACTIVE');
    get<HTMLButtonElement>('export').disabled = !rows.length;
    const all = get<HTMLInputElement>('select-all'); all.disabled = locked || !rows.length; all.checked = !!rows.length && selected.size === rows.length; all.indeterminate = selected.size > 0 && selected.size < rows.length;
    root.querySelectorAll<HTMLInputElement>('[data-select-offer]').forEach(input => { input.disabled = locked; input.checked = selected.has(input.value); input.closest('tr')?.classList.toggle('is-selected', input.checked); });
  }
  get('update-selected').onclick = () => { if (!locked && selected.size) onUpdate([...selected]); };
  get('activate-selected').onclick = () => { if (!locked && selected.size) onActivate(rows.filter(row => selected.has(row.id) && row.publication?.status === 'INACTIVE').map(row => row.id)); };
  get<HTMLInputElement>('select-all').onchange = event => { selected = new Set((event.target as HTMLInputElement).checked ? rows.map(row => row.id) : []); selection(); };
  get('export').onclick = () => {
    const values = rows.filter(row => !selected.size || selected.has(row.id));
    const cell = (value: unknown) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const csv = [['ID oferty', 'Nazwa', 'Sygnatura', 'Ilość', 'Cena', 'Waluta', 'Status'], ...values.map(row => [row.id, row.name, row.external?.id, row.stock?.available, row.sellingMode?.price?.amount, row.sellingMode?.price?.currency, row.publication?.status])].map(row => row.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'oferty-allegro.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const date = (value: string) => { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); };
  function render(offers: any[]) {
    rows = offers; selected.clear(); get('offers').replaceChildren();
    for (const offer of rows) {
      const tr = node('tr');
      const cell = (content?: Node) => { const td = node('td'); if (content) td.append(content); tr.append(td); return td; };
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = offer.id; checkbox.dataset.selectOffer = ''; checkbox.setAttribute('aria-label', `Zaznacz ofertę ${offer.name}`);
      checkbox.onchange = () => { if (checkbox.checked) selected.add(offer.id); else selected.delete(offer.id); selection(); }; cell(checkbox);
      const imageCell = cell();
      if (offer.primaryImage?.url) { const image = document.createElement('img'); image.src = offer.primaryImage.url; image.alt = ''; image.loading = 'lazy'; imageCell.append(image); } else imageCell.append(node('span', '—', 'ao-no-image'));
      const title = node('a', offer.name, 'ao-offer-title') as HTMLAnchorElement;
      title.href = `https://allegro.pl/oferta/${encodeURIComponent(String(offer.id))}`;
      title.target = '_blank'; title.rel = 'noopener noreferrer';
      const titleCell = cell(title); titleCell.className = 'ao-title-cell'; titleCell.append(node('small', `Allegro ID: ${offer.id}${offer.external?.id ? ` · Sygnatura: ${offer.external.id}` : ''}`));
      const stock = cell(node('span', offer.stock?.available == null ? '—' : `${offer.stock.available} szt.`));
      if (offer.stock?.sold != null) stock.append(node('small', `${offer.stock.sold} sprzedanych`));
      const price = offer.sellingMode?.price;
      cell(node('span', price?.amount == null ? '—' : `${Number(price.amount).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${price.currency || ''}`, 'ao-price'));
      const status = offer.publication?.status;
      const statusCell = cell(node('span', ({ ACTIVE: 'Trwająca', ENDED: 'Zakończona', INACTIVE: 'Szkic', ACTIVATING: 'W kolejce' } as Record<string, string>)[status] || 'Nieznany', 'ao-status'));
      statusCell.querySelector<HTMLElement>('.ao-status')!.dataset.state = status;
      if (status === 'INACTIVE') { const repair = node('button', 'Popraw szkic', 'al-button') as HTMLButtonElement; repair.type = 'button'; repair.onclick = () => onRepair(String(offer.id)); statusCell.append(repair); }
      const duration = cell(node('span', offer.publication?.startedAt ? `Od ${date(offer.publication.startedAt)}` : 'Nie rozpoczęto'));
      duration.append(node('small', offer.publication?.endedAt ? `Do ${date(offer.publication.endedAt)}` : 'Brak daty zakończenia'));
      get('offers').append(tr);
    }
    selection();
  }
  return { render, getRow(id: string) { return rows.find(row => String(row.id) === id); }, lock(value: boolean) { locked = value; selection(); } };
}
