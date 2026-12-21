import { authenticatedFetch } from './auth';
type Result = { id: string; name?: string; message: string; state: 'sending' | 'done' | 'error' | 'pending' | 'unknown'; operation?: string; jobId?: string };
export function createContentUpdates(root: HTMLElement, api: (path?: string, init?: RequestInit) => Promise<any>, lock: (busy: boolean) => void, isBusy: () => boolean, onLinkSource: (id: string) => void) {
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  const key = 'allegro-content-updates-v1';
  const popup = get<HTMLElement>('update-popup');
  const openPopup = () => { popup.dataset.open = 'true'; window.dispatchEvent(new Event('offer-update:open')); };
  const closePopup = () => { popup.dataset.open = 'false'; window.dispatchEvent(new Event('offer-update:close')); returnFocus?.focus({ preventScroll: true }); };
  const liveProgress = get<HTMLElement>('update-live-progress');
  const popupResults = get<HTMLUListElement>('update-popup-results');
  let liveResults: Result[] = [];
  let returnFocus: HTMLElement | null = null;
  get('update-dismiss').onclick = closePopup;
  get('update-details').onclick = () => {
    returnFocus = get('results-panel'); closePopup();
    get('results-panel').scrollIntoView({ block: 'start' });
  };
  function showSummary(ids: string[]) {
    const batch = results.filter(result => ids.includes(result.id));
    const count = (state: Result['state']) => batch.filter(result => result.state === state).length;
    const done = count('done'), pending = count('pending'), failed = count('error'), unknown = count('unknown') + count('sending');
    get('update-title').textContent = done === ids.length ? 'Aktualizacja zakończona' : 'Sprawdź wyniki aktualizacji';
    get('update-summary').textContent = [
      done ? `Zakończono aktualizację. Liczba ofert: ${done}.` : '',
      failed ? `Nie udało się zaktualizować: ${failed}.` : '',
      pending ? `Oczekują na potwierdzenie Allegro: ${pending}.` : '',
      unknown ? `Niepewny wynik: ${unknown}. Sprawdź oferty w Sales Center przed ponownym zapisem.` : '',
    ].filter(Boolean).join(' ');
    openPopup();
  }
  function renderPopupResults(items: Result[]) {
    popupResults.replaceChildren();
    for (const result of items) {
      const row = document.createElement('li');
      row.dataset.state = result.state;
      row.dataset.offerName = result.name || `Oferta ${result.id}`;
      row.dataset.offerId = result.id;
      row.dataset.message = result.message;
      if (result.jobId) row.dataset.jobId = result.jobId;
      row.textContent = `${result.name || `Oferta ${result.id}`} · Allegro ID: ${result.id} — ${result.message}`;
      popupResults.append(row);
    }
    popupResults.hidden = !items.length;
  }
  function startProgress(title: string, total: number) {
    liveResults = [];
    get('update-title').textContent = title;
    get('update-summary').textContent = 'Przygotowywanie operacji…';
    liveProgress.hidden = false; liveProgress.textContent = `Przetworzono 0 z ${total}.`;
    popupResults.hidden = false; openPopup();
  }
  function updateProgress(completed: number, total: number, result: Result) {
    const index = liveResults.findIndex(item => item.id === result.id);
    if (index >= 0) liveResults[index] = result; else liveResults.push(result);
    liveProgress.textContent = `Przetworzono ${completed} z ${total}. Aktualnie: ${result.name || `Oferta ${result.id}`}`;
    renderPopupResults(liveResults);
  }
  let results: Result[] = [];
  try { const saved = JSON.parse(sessionStorage.getItem(key) || '[]'); if (Array.isArray(saved)) results = saved; } catch {}
  results.forEach(result => { if (result.state === 'sending') { result.state = 'unknown'; result.message = 'Przerwano oczekiwanie. Sprawdź ofertę w Sales Center przed kolejną aktualizacją.'; } });
  function render() {
    get('results-panel').hidden = !results.length;
    get('update-results').replaceChildren();
    for (const result of results) {
      const row = document.createElement('li'); row.textContent = `${result.name || `Oferta ${result.id}`} · Allegro ID: ${result.id} — ${result.message}`;
      row.dataset.state = result.state; get('update-results').append(row);
      if (result.state === 'error' && /Brak jednoznacznego powiązania oferty z produktem Sellnexo|Powiązany produkt został usunięty z Sellnexo/i.test(result.message)) {
        const link = document.createElement('button'); link.type = 'button'; link.className = 'al-button'; link.textContent = 'Powiąż z produktem Sellnexo'; link.onclick = () => onLinkSource(result.id); row.append(' ', link);
      }
    }
    get('check-updates').hidden = !results.some(result => result.state === 'pending' || result.state === 'unknown' && result.jobId);
    sessionStorage.setItem(key, JSON.stringify(results));
  }
  async function update(ids: string[], nameForId: (id: string) => string | undefined = () => undefined, operations?: { content: boolean; nameFromSource?: boolean; priceFromSource?: boolean; patch: Record<string, unknown> }) {
    if (isBusy() || !ids.length) return;
    if (!operations) {
      lock(true);
      try {
        const { confirmOfferUpdate } = await import('../components/allegro/OfferActionDialogs');
        if (!await confirmOfferUpdate(ids.length)) return;
      } finally { lock(false); }
    }
    returnFocus = get('update-selected');
    lock(true);
    startProgress('Aktualizacja ofert', ids.length);
    let completed = 0;
    try {
      for (const id of ids) {
        const previous = results.find(item => item.id === id);
        if (previous && ['pending', 'unknown', 'sending'].includes(previous.state)) { completed++; continue; }
        results = results.filter(item => item.id !== id);
        const result: Result = { id, name: nameForId(id), state: 'sending', message: 'Pobieranie produktu i oferty…' };
        results.push(result); render();
        let writeStarted = false;
        try {
          const content = !operations || operations.content || operations.nameFromSource || operations.priceFromSource ? await api(`/${id}/source`) : {};
          const { productName, productPrice, ...offerContent } = content;
          result.name = productName || undefined;
          const current = await api(`/${id}`);
          result.message = 'Wysyłanie aktualizacji…'; render(); writeStarted = true;
          const operationPatch = operations ? { ...(operations.content ? offerContent : {}), ...(operations.nameFromSource ? { name: String(productName || '').trim() } : {}), ...(operations.priceFromSource ? { sellingMode: { price: { amount: String(productPrice || '').trim(), currency: 'PLN' } } } : {}), ...operations.patch } : undefined;
          const saved = await api(`/${id}`, { method: 'PATCH', body: JSON.stringify(operations ? { operationPatch, version: current.version } : { ...offerContent, version: current.version }) });
          if (saved.job) { result.state = saved.job.status === 'succeeded' ? 'done' : saved.job.status === 'unknown' ? 'unknown' : saved.job.status === 'failed' ? 'error' : 'pending'; result.jobId = saved.job.id; result.message = 'Zadanie aktualizacji. Postęp, wynik i dostępne działania w Centrum zadań.'; }
          else if (saved.pending) { result.state = 'pending'; result.operation = saved.operation; result.message = 'Przyjęto aktualizację. Oczekuje na potwierdzenie Allegro.'; }
          else { result.state = 'done'; result.message = 'Wykonano wybrane operacje.'; }
        } catch (error) {
          result.state = writeStarted && ![400, 403, 404, 409, 422].includes((error as any).status) ? 'unknown' : 'error';
          result.message = (error as Error).message + (result.state === 'unknown' ? ' Wynik niepewny — sprawdź ofertę w Sales Center. Nie ponawiamy zapisu.' : '');
        }
        completed++; get('update-progress').textContent = `Przetworzono ${completed} z ${ids.length} ofert.`; updateProgress(completed, ids.length, result); render();
      }
      get('update-progress').textContent = `Zakończono przetwarzanie. Liczba ofert: ${ids.length}. Oferty oczekujące lub z niepewnym wynikiem nie są wysyłane ponownie.`;
    } finally { lock(false); }
    liveProgress.hidden = true; showSummary(ids); renderPopupResults(results.filter(result => ids.includes(result.id)));
  }
  get('check-updates').onclick = async () => {
    if (isBusy()) return; lock(true);
    returnFocus = get('update-selected');
    const toCheck = results.filter(item => (item.state === 'pending' || item.state === 'unknown' && item.jobId) && (item.operation || item.jobId));
    const checkedIds = toCheck.map(item => item.id);
    try {
      for (const result of toCheck) {
        try {
          if (result.jobId) {
            const response = await authenticatedFetch(`/v1/admin/jobs/${result.jobId}`);
            if (!response.ok) throw new Error('Nie udało się sprawdzić zadania.');
            const data = await response.json(); const job = data.jobs?.[0];
            if (!job) throw new Error('Zadanie jest niedostępne.');
            if (job.status === 'succeeded') { result.state = 'done'; result.message = 'Potwierdzono aktualizację oferty.'; }
            else if (job.status === 'failed' || job.status === 'unknown') { result.state = job.status === 'failed' ? 'error' : 'unknown'; result.message = 'Sprawdź szczegóły i dostępne działania w Centrum zadań.'; }
            continue;
          }
          const response = await api(`/${result.id}/operations/${result.operation}`);
          if (!response.pending) { result.state = 'done'; result.message = 'Allegro potwierdziło zakończenie aktualizacji.'; }
        } catch (error) {
          if ([400, 422].includes((error as any).status)) result.state = 'error';
          result.message = (error as Error).message;
        }
      }
      render();
    } finally { lock(false); }
    if (checkedIds.length) showSummary(checkedIds);
  };
  render();
  return { update, startProgress, updateProgress, finishProgress: (summary?: string) => { liveProgress.hidden = true; if (summary) get('update-summary').textContent = summary; } };
}
