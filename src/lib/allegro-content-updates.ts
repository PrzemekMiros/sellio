type Result = { id: string; message: string; state: 'sending' | 'done' | 'error' | 'pending' | 'unknown'; operation?: string };
export function createContentUpdates(root: HTMLElement, api: (path?: string, init?: RequestInit) => Promise<any>, lock: (busy: boolean) => void, isBusy: () => boolean, onLinkSource: (id: string) => void) {
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  const key = 'allegro-content-updates-v1';
  const popup = get<HTMLDialogElement>('update-popup');
  let returnFocus: HTMLElement | null = null;
  get('update-dismiss').onclick = () => popup.close();
  popup.addEventListener('close', () => returnFocus?.focus({ preventScroll: true }));
  get('update-details').onclick = () => {
    returnFocus = get('results-panel'); popup.close();
    get('results-panel').scrollIntoView({ block: 'start' });
  };
  function showSummary(ids: string[]) {
    const batch = results.filter(result => ids.includes(result.id));
    const count = (state: Result['state']) => batch.filter(result => result.state === state).length;
    const done = count('done'), pending = count('pending'), failed = count('error'), unknown = count('unknown') + count('sending');
    get('update-title').textContent = done === ids.length ? 'Aktualizacja zakończona' : 'Sprawdź wyniki aktualizacji';
    get('update-summary').textContent = [
      done ? `Zaktualizowano opis i zdjęcia. Liczba ofert: ${done}.` : '',
      failed ? `Nie udało się zaktualizować: ${failed}.` : '',
      pending ? `Oczekują na potwierdzenie Allegro: ${pending}.` : '',
      unknown ? `Niepewny wynik: ${unknown}. Sprawdź oferty w Sales Center przed ponownym zapisem.` : '',
    ].filter(Boolean).join(' ');
    popup.showModal();
  }
  let results: Result[] = [];
  try { const saved = JSON.parse(sessionStorage.getItem(key) || '[]'); if (Array.isArray(saved)) results = saved; } catch {}
  results.forEach(result => { if (result.state === 'sending') { result.state = 'unknown'; result.message = 'Przerwano oczekiwanie. Sprawdź ofertę w Sales Center przed kolejną aktualizacją.'; } });
  function render() {
    get('results-panel').hidden = !results.length;
    get('update-results').replaceChildren();
    for (const result of results) {
      const row = document.createElement('li'); row.textContent = `Allegro ID: ${result.id} — ${result.message}`;
      row.dataset.state = result.state; get('update-results').append(row);
      if (result.state === 'error' && /Brak jednoznacznego powiązania oferty z produktem Sellnexo/i.test(result.message)) {
        const link = document.createElement('button'); link.type = 'button'; link.className = 'al-button'; link.textContent = 'Powiąż z produktem Sellnexo'; link.onclick = () => onLinkSource(result.id); row.append(' ', link);
      }
    }
    get('check-updates').hidden = !results.some(result => result.state === 'pending');
    sessionStorage.setItem(key, JSON.stringify(results));
  }
  async function update(ids: string[]) {
    if (isBusy() || !confirm(`Zaktualizować opis i zdjęcia w ${ids.length} ofertach na Allegro danymi produktów Sellnexo? Obecna treść zostanie zastąpiona. Cena i ilość nie zmienią się.`)) return;
    returnFocus = get('update-selected');
    lock(true);
    let completed = 0;
    try {
      for (const id of ids) {
        const previous = results.find(item => item.id === id);
        if (previous && ['pending', 'unknown', 'sending'].includes(previous.state)) { completed++; continue; }
        results = results.filter(item => item.id !== id);
        const result: Result = { id, state: 'sending', message: 'Pobieranie produktu i oferty…' };
        results.push(result); render();
        let writeStarted = false;
        try {
          const content = await api(`/${id}/source`);
          const current = await api(`/${id}`);
          result.message = 'Wysyłanie aktualizacji…'; render(); writeStarted = true;
          const saved = await api(`/${id}`, { method: 'PATCH', body: JSON.stringify({ ...content, version: current.version }) });
          if (saved.pending) { result.state = 'pending'; result.operation = saved.operation; result.message = 'Przyjęto aktualizację. Oczekuje na potwierdzenie Allegro.'; }
          else { result.state = 'done'; result.message = 'Zaktualizowano opis i zdjęcia.'; }
        } catch (error) {
          result.state = writeStarted && ![400, 403, 404, 409, 422].includes((error as any).status) ? 'unknown' : 'error';
          result.message = (error as Error).message + (result.state === 'unknown' ? ' Wynik niepewny — sprawdź ofertę w Sales Center. Nie ponawiamy zapisu.' : '');
        }
        completed++; get('update-progress').textContent = `Przetworzono ${completed} z ${ids.length} ofert.`; render();
      }
      get('update-progress').textContent = `Zakończono przetwarzanie. Liczba ofert: ${ids.length}. Oferty oczekujące lub z niepewnym wynikiem nie są wysyłane ponownie.`;
    } finally { lock(false); }
    showSummary(ids);
  }
  get('check-updates').onclick = async () => {
    if (isBusy()) return; lock(true);
    returnFocus = get('update-selected');
    const checkedIds = results.filter(item => item.state === 'pending' && item.operation).map(item => item.id);
    try {
      for (const result of results.filter(item => item.state === 'pending' && item.operation)) {
        try {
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
  return { update };
}
