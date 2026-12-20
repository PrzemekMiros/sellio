import { authenticatedFetch } from './auth';
import { readTablePreference, writeTablePreference } from './table-preferences';
import { readAllegroResponse } from './allegro-response';
import { createContentUpdates } from './allegro-content-updates';
import { createOfferRepair } from './allegro-offer-repair';

export type OffersState = {
  offers: any[]; busy: boolean; loading: boolean; message: string;
  counts: Record<string, number>; total: number | null; page: number; pageSize: number; status: string;
};

export const initialOffersState: OffersState = {
  offers: [], busy: true, loading: true, message: '', counts: {}, total: null, page: 1, pageSize: 50, status: 'ACTIVE',
};

/** Keeps the existing publication, source-update and repair workflows behind the React list. */
export function createOffersController(root: HTMLElement, notify: (state: OffersState) => void) {
  const savedStatus = readTablePreference('status', 'ACTIVE');
  const savedPageSize = readTablePreference('pageSize', 50);
  let state = { ...initialOffersState, busy: false,
    status: ['ACTIVE', 'ENDED', 'ACTIVATING', 'INACTIVE', 'ERROR'].includes(savedStatus) ? savedStatus : 'ACTIVE',
    pageSize: [25, 50, 100].includes(savedPageSize) ? savedPageSize : 50 };
  let phrase = '', countsNeeded = true, disposed = false, pendingSearch = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queueTimer: ReturnType<typeof setTimeout> | undefined;
  let countsRequest: AbortController | undefined;
  let countsGeneration = 0;
  const patch = (value: Partial<OffersState>) => {
    state = { ...state, ...value };
    if (value.status !== undefined) writeTablePreference('status', value.status);
    if (value.pageSize !== undefined) writeTablePreference('pageSize', value.pageSize);
    if (!disposed) notify(state);
  };
  const api = async (path = '', init?: RequestInit) => {
    const endpoint = path.startsWith('/catalog/') || path.startsWith('/categories/') ? `/v1/admin/allegro${path}` : path.startsWith('/stores/') ? `/v1/admin/${path.slice(1)}` : `/v1/admin/allegro/offers${path}`;
    return readAllegroResponse(await authenticatedFetch(endpoint, init), !!init?.method && !['GET', 'HEAD'].includes(init.method.toUpperCase()));
  };
  function lock(busy: boolean) {
    if (busy) {
      countsGeneration++;
      countsRequest?.abort();
      countsRequest = undefined;
    }
    root.setAttribute('aria-busy', String(busy));
    patch({ busy });
    const check = root.querySelector<HTMLButtonElement>('[data-check-updates]');
    if (check) check.disabled = busy;
  }
  const updates = createContentUpdates(root, api, lock, () => state.busy, id => void linkSource(id));
  const repair = createOfferRepair(root, api, lock, () => state.busy, () => { countsNeeded = true; void load(); });

  function scheduleQueueRefresh() {
    clearTimeout(queueTimer);
    if (!disposed && !state.busy && (state.status === 'ACTIVATING' || state.counts.ACTIVATING > 0)) {
      queueTimer = setTimeout(() => { countsNeeded = true; void load(true); }, 5000);
    }
  }

  async function loadCounts() {
    if (!countsNeeded || disposed || state.busy) return;
    const generation = countsGeneration;
    const controller = new AbortController();
    countsRequest = controller;
    try {
      // Counters can inspect inactive offers; they must never block the visible page.
      const data = await api('?counts=true&status=ACTIVE&limit=1', { signal: controller.signal });
      if (disposed || generation !== countsGeneration || controller.signal.aborted) return;
      if (data.statusCounts) {
        patch({ counts: data.statusCounts });
        countsNeeded = false;
        scheduleQueueRefresh();
      }
    } catch { /* Keep the list usable; retry counters on the next list refresh. */ }
    finally { if (countsRequest === controller) countsRequest = undefined; }
  }

  async function load(quiet = false) {
    if (disposed || state.busy) return;
    clearTimeout(queueTimer);
    lock(true); if (!quiet) patch({ loading: true, offers: [], message: '' });
    const query = new URLSearchParams({ phrase, status: state.status, offset: String((state.page - 1) * state.pageSize), limit: String(state.pageSize) });
    let loaded = false;
    try {
      const data = await api(`?${query}`);
      if (!Array.isArray(data.offers)) throw new Error('Nieprawidłowa lista ofert.');
      patch({ offers: data.offers, total: typeof data.totalCount === 'number' ? data.totalCount : null,
        counts: data.statusCounts || state.counts, message: data.offers.length ? `Wczytano ${data.offers.length} ofert.` : 'Brak ofert spełniających filtry.' });
      if (data.statusCounts) countsNeeded = false;
      loaded = true;
    } catch (error) { patch({ total: null, message: (error as Error).message }); }
    finally {
      patch({ loading: false }); lock(false);
      if (pendingSearch && !disposed) { pendingSearch = false; void load(); }
      else { scheduleQueueRefresh(); if (loaded) void loadCounts(); }
    }
  }
  async function linkSource(id: string) {
    if (state.busy) return;
    lock(true);
    try {
      const current = await api(`/${id}`);
      const { promptOfferSource } = await import('../components/allegro/OfferActionDialogs');
      const sku = await promptOfferSource(current.external?.id || '');
      if (sku == null || !sku.trim() || disposed) { lock(false); return; }
      await api(`/${id}/source-link`, { method: 'POST', body: JSON.stringify({ sku: sku.trim() }) });
      lock(false); await updates.update([id]);
    } catch (error) { lock(false); patch({ message: (error as Error).message }); }
  }
  async function activate(ids: string[]) {
    if (state.busy || !ids.length) return;
    lock(true); updates.startProgress('Wystawianie szkiców', ids.length);
    let activated = 0;
    const failures: string[] = [];
    try {
      for (const id of ids) {
        patch({ message: `Wystawianie szkiców… ${activated + failures.length + 1} z ${ids.length}` });
        try {
          const name = state.offers.find(row => String(row.id) === id)?.name;
          const result = await api(`/${id}/activate`, { method: 'POST' });
          activated++; updates.updateProgress(activated + failures.length, ids.length, { id, name, state: result.job || result.pending ? 'pending' : 'done', message: result.job ? 'Zlecono zadanie. Wynik sprawdzisz w Centrum zadań.' : result.pending ? 'Przekazano do publikacji. Oferta jest w zakładce „W kolejce”.' : 'Wystawiono szkic.' });
        } catch (error) {
          failures.push(`${id}: ${(error as Error).message}`);
          updates.updateProgress(activated + failures.length, ids.length, { id, state: 'error', message: (error as Error).message });
        }
      }
      countsNeeded = true; lock(false); await load();
      patch({ message: `Wysłano do publikacji: ${activated}. Błędy: ${failures.length}${failures.length ? ` — ${failures.slice(0, 3).join('; ')}` : ''}` });
    } finally { updates.finishProgress(`Wysłano do publikacji: ${activated}. Błędy: ${failures.length}.`); lock(false); }
  }
  async function relist(ids: string[]) {
    if (state.busy || !ids.length) return;
    lock(true); updates.startProgress('Wystawianie ofert ponownie', ids.length);
    let completed = 0;
    try {
      for (const id of ids) {
        const row = state.offers.find(item => String(item.id) === id);
        try {
          const result = await api(`/${id}/relist`, { method: 'POST' });
          updates.updateProgress(++completed, ids.length, { id, name: row?.name, state: result.job || result.pending ? 'pending' : 'done', message: result.job ? 'Zlecono zadanie. Wynik sprawdzisz w Centrum zadań.' : result.pending ? 'Allegro przetwarza ponowne wystawienie.' : 'Oferta wystawiona ponownie.' });
        } catch (error) {
          updates.updateProgress(++completed, ids.length, { id, name: row?.name, state: 'error', message: (error as Error).message });
        }
      }
      countsNeeded = true; lock(false); await load();
    } finally { updates.finishProgress('Zakończono ponowne wystawianie.'); lock(false); }
  }
  const beforeUnload = (event: BeforeUnloadEvent) => { if (state.busy) event.preventDefault(); };
  async function remove(ids: string[], action: 'end' | 'delete-draft' | 'hide-ended') {
    if (state.busy || !ids.length) return;
    const rows = state.offers.filter(row => ids.includes(String(row.id)));
    lock(true);
    updates.startProgress(action === 'end' ? 'Kończenie ofert' : action === 'hide-ended' ? 'Usuwanie ofert z listy Sellnexo' : 'Usuwanie szkiców', rows.length);
    let completed = 0;
    try {
      for (const row of rows) {
        const id = String(row.id);
        try {
          const result = await api(`/${id}/${action}`, { method: 'POST' });
          updates.updateProgress(++completed, rows.length, { id, name: row.name, state: result.job || result.pending ? 'pending' : 'done', message: result.job ? 'Zlecono zadanie. Wynik sprawdzisz w Centrum zadań.' : result.pending ? 'Allegro przetwarza operację. Odśwież listę, aby sprawdzić status.' : action === 'end' ? 'Oferta zakończona.' : action === 'hide-ended' ? 'Oferta usunięta z listy Sellnexo. Pozostaje na Allegro.' : 'Szkic usunięty.' });
        } catch (error) {
          updates.updateProgress(++completed, rows.length, { id, name: row.name, state: 'error', message: `${(error as Error).message} Sprawdź status na Allegro przed ponowieniem.` });
        }
      }
      countsNeeded = true; lock(false); await load();
      if (!state.offers.length && state.page > 1) { patch({ page: state.page - 1 }); await load(); }
    } finally { updates.finishProgress('Zakończono przetwarzanie. Sprawdź wyniki każdej oferty.'); lock(false); }
  }
  window.addEventListener('beforeunload', beforeUnload);
  void load();
  return {
    search(value: string) {
      phrase = value; clearTimeout(timer);
      timer = setTimeout(() => {
        patch({ page: 1 });
        if (state.busy) pendingSearch = true; else void load();
      }, 300);
    },
    refresh() { clearTimeout(timer); countsNeeded = true; patch({ page: 1 }); void load(); },
    status(value: string) { if (!state.busy) { patch({ status: value, page: 1 }); void load(); } },
    page(page: number, pageSize: number) { if (!state.busy) { patch({ page: pageSize !== state.pageSize ? 1 : page, pageSize }); void load(); } },
    update(ids: string[], operations?: { content: boolean; nameFromSource?: boolean; priceFromSource?: boolean; patch: Record<string, unknown> }) { if (!state.busy && ids.length) void updates.update(ids, id => state.offers.find(row => String(row.id) === id)?.name, operations); },
    activate, relist, remove, repair: (id: string) => { if (!state.busy) void repair.open(id); },
    dispose() { disposed = true; countsRequest?.abort(); clearTimeout(timer); clearTimeout(queueTimer); window.removeEventListener('beforeunload', beforeUnload); },
  };
}
