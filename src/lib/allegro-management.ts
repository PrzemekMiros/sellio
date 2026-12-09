import { authenticatedFetch } from './auth';
import { createOfferTable } from './allegro-offer-table';
import { createContentUpdates } from './allegro-content-updates';
import { createOfferRepair } from './allegro-offer-repair';

export function initOfferManager() {
  const root = document.querySelector<HTMLElement>('[data-offer-manager]');
  if (!root) return;
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  const filters = get<HTMLFormElement>('filters');
  const phraseInput = get<HTMLInputElement>('offers-search');
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let offset = 0, pageSize = 50, busy = false, countsNeeded = true;
  const pageSizeSelect = get<HTMLSelectElement>('offers-page-size');
  const repair = createOfferRepair(root, api, lock, () => busy, () => { countsNeeded = true; void load(); });
  const table = createOfferTable(root, ids => void updates.update(ids), ids => void activate(ids), id => void repair.open(id));
  const updates = createContentUpdates(root, api, lock, () => busy, id => void linkSource(id));
  async function api(path = '', init?: RequestInit) {
    const endpoint = path.startsWith('/catalog/') || path.startsWith('/categories/') ? `/v1/admin/allegro${path}` : path.startsWith('/stores/') ? `/v1/admin/${path.slice(1)}` : `/v1/admin/allegro/offers${path}`;
    const response = await authenticatedFetch(`${endpoint}`, init);
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || 'Nie udało się pobrać danych Allegro.'), { status: response.status });
    return data;
  }

  async function linkSource(id: string) {
    if (busy) return;
    try {
      const current = await api(`/${id}`);
      const sku = window.prompt('Wpisz dokładne SKU produktu Sellnexo, który odpowiada tej ofercie. Powiązanie zostanie zapisane tylko wtedy, gdy SKU wskazuje jeden produkt.', current.external?.id || '');
      if (sku == null || !sku.trim()) return;
      lock(true);
      await api(`/${id}/source-link`, { method: 'POST', body: JSON.stringify({ sku: sku.trim() }) });
      lock(false);
      await updates.update([id]);
    } catch (error) {
      lock(false);
      get('list-message').textContent = (error as Error).message;
    }
  }

  function lock(value: boolean) {
    busy = value; table.lock(value); root!.setAttribute('aria-busy', String(value));
    filters.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button').forEach(node => node.disabled = value);
    get<HTMLButtonElement>('check-updates').disabled = value;
    pageSizeSelect.disabled = value;
  }
  async function load() {
    if (busy) return;
    get('data-skeleton').hidden = false;
    const query = new URLSearchParams(new FormData(filters) as any); query.set('offset', String(offset)); query.set('limit', String(pageSize));
    lock(true); table.render([]); get('list-message').textContent = '';
    root!.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(button => button.disabled = true);
    get<HTMLButtonElement>('prev').disabled = true; get<HTMLButtonElement>('next').disabled = true;
    try {
      if (countsNeeded) query.set('counts', 'true');
      const data = await api(`?${query}`);
      if (!Array.isArray(data.offers)) throw new Error('Nieprawidłowa lista ofert.');
      table.render(data.offers);
      if (data.statusCounts) { root!.querySelectorAll<HTMLElement>('[data-count]').forEach(badge => badge.textContent = data.statusCounts[badge.dataset.count!] == null ? '—' : String(data.statusCounts[badge.dataset.count!])); countsNeeded = false; }
      get('list-message').textContent = data.offers.length ? `Wczytano ${data.offers.length} ofert.` : 'Brak ofert spełniających filtry.';
      const total = typeof data.totalCount === 'number' ? data.totalCount : null;
      get('offers-total').textContent = `${total == null ? data.offers.length : total} ofert`;
      get<HTMLButtonElement>('prev').disabled = offset === 0;
      get<HTMLButtonElement>('next').disabled = total == null ? data.offers.length < pageSize : offset + data.offers.length >= total;
    } catch (error) { get('list-message').textContent = (error as Error).message; }
    finally { get('data-skeleton').hidden = true; lock(false); root!.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(button => button.disabled = false); }
  }

  async function activate(ids: string[]) {
    if (busy || !ids.length) return;
    lock(true);
    const message = get('list-message');
    let activated = 0;
    const failures: string[] = [];
    try {
      for (const id of ids) {
        message.textContent = `Wystawianie szkiców… ${activated + failures.length + 1} z ${ids.length}`;
        try {
          const result = await api(`/${id}/activate`, { method: 'POST' });
          if (result.pending && result.operation) {
            for (let attempt = 0; attempt < 8; attempt++) {
              await new Promise(resolve => setTimeout(resolve, 1000));
              const status = await api(`/${id}/operations/${result.operation}`);
              if (!status.pending) break;
            }
          }
          activated++;
        } catch (error) { failures.push(`${id}: ${(error as Error).message}`); }
      }
      countsNeeded = true;
      lock(false);
      await load();
      message.replaceChildren(document.createTextNode(`Wysłano do publikacji: ${activated}. Błędy: ${failures.length}${failures.length ? ` — ${failures.slice(0, 3).join('; ')}` : ''}`));
      if (failures.some(error => /Warunk.{0,30}Ochrony Marek|ochron.{0,20}marek|mark.{0,20}chronion/i.test(error))) {
        const note = document.createElement('span');
        note.textContent = ' Ta blokada wynika z ustawień konta Allegro. ';
        const help = document.createElement('a');
        help.href = 'https://help.allegro.com/pl/sell/a/jak-dbamy-o-ochrone-marek-na-allegro-LR0OEab6vU9';
        help.target = '_blank'; help.rel = 'noopener noreferrer';
        help.textContent = 'Sprawdź, jak potwierdzić Warunki Ochrony Marek.';
        message.append(note, help);
      }
    } finally { lock(false); }
  }

  window.addEventListener('beforeunload', event => { if (busy) event.preventDefault(); });
  phraseInput.addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { if (!busy) { offset = 0; countsNeeded = true; void load(); } }, 300);
  });
  filters.onsubmit = event => { event.preventDefault(); if (!busy) { offset = 0; countsNeeded = true; void load(); } };
  pageSizeSelect.addEventListener('change', () => {
    if (busy) return;
    pageSize = Number(pageSizeSelect.value) || 50;
    offset = 0;
    void load();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(tab => tab.onclick = () => {
    if (busy) return;
    filters.querySelector<HTMLInputElement>('[name=status]')!.value = tab.dataset.status || '';
    root.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(other => other.setAttribute('aria-pressed', String(other === tab)));
    offset = 0; void load();
  });
  get('prev').onclick = () => { if (!busy) { offset = Math.max(0, offset - pageSize); void load(); } };
  get('next').onclick = () => { if (!busy) { offset += pageSize; void load(); } };
  void load();
}
