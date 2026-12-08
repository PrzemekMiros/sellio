import { authenticatedFetch } from './auth';
import { normalizeAllegroDescription } from './allegro-description';
import { createOfferTable } from './allegro-offer-table';

export function initOfferManager() {
  const root = document.querySelector<HTMLElement>('[data-offer-manager]');
  if (!root) return;
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  const dialog = get<HTMLDialogElement>('editor'), fields = get<HTMLFieldSetElement>('fields');
  const filters = get<HTMLFormElement>('filters');
  let offset = 0, busy = false, dirty = false, offer: any, operation = '', uncertain = false;
  let countsNeeded = true;
  const table = createOfferTable(root, id => { if (!busy) void open(id); });
  const el = (tag: string, value = '') => { const node = document.createElement(tag); node.textContent = value; return node; };
  const button = (name: string, action: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'al-button'; b.textContent = name; b.onclick = action; return b; };
  async function api(path = '', init?: RequestInit) {
    const response = await authenticatedFetch(`/v1/admin/allegro/offers${path}`, init);
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || 'Nie udało się pobrać danych Allegro.'), { status: response.status });
    return data;
  }
  function lock(value: boolean) { busy = value; fields.disabled = value || !!operation || uncertain; get<HTMLButtonElement>('save').disabled = value || !!operation || uncertain; get<HTMLButtonElement>('operation').disabled = value; }
  function preview() {
    const target = get('preview'); target.replaceChildren();
    let normalized;
    try { normalized = normalizeAllegroDescription(offer.description); }
    catch (error) { target.textContent = (error as Error).message; return; }
    for (const section of normalized.sections) {
      const row = el('section');
      for (const item of section.items) {
        if (item.type === 'IMAGE') { const img = document.createElement('img'); img.src = item.url; img.alt = 'Zdjęcie w opisie'; row.append(img); }
        else {
          const part = el('div'), parsed = new DOMParser().parseFromString(item.content, 'text/html');
          const copy = (node: Node, parent: Node) => {
            if (node.nodeType === Node.TEXT_NODE) { parent.appendChild(document.createTextNode(node.textContent || '')); return; }
            if (!(node instanceof Element)) return;
            if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(node.tagName)) return;
            const next = ['H1', 'H2', 'P', 'B', 'UL', 'OL', 'LI'].includes(node.tagName) ? document.createElement(node.tagName.toLowerCase()) : document.createElement('span');
            node.childNodes.forEach(child => copy(child, next)); parent.appendChild(next);
          };
          parsed.body.childNodes.forEach(node => copy(node, part)); row.append(part);
        }
      }
      target.append(row);
    }
  }
  function changed() { dirty = true; get('editor-message').textContent = 'Niezapisane zmiany'; preview(); }
  function renderEditor() {
    get('gallery').replaceChildren(); get('sections').replaceChildren();
    offer.images.forEach((url: string, index: number) => {
      const card = el('div'); card.className = 'ao-photo';
      const img = document.createElement('img'); img.src = url; img.alt = `Zdjęcie ${index + 1}`;
      const remove = button(`Usuń zdjęcie ${index + 1}`, () => {
        if (offer.description.sections.some((s: any) => s.items.some((i: any) => i.type === 'IMAGE' && i.url === url))) { get('editor-message').textContent = 'To zdjęcie jest użyte w opisie. Usuń najpierw jego sekcję lub wybierz inne zdjęcie.'; return; }
        offer.images.splice(index, 1); changed(); renderEditor();
      });
      const up = button(`Przesuń zdjęcie ${index + 1} w lewo`, () => { [offer.images[index - 1], offer.images[index]] = [url, offer.images[index - 1]]; changed(); renderEditor(); }); up.disabled = index === 0;
      card.append(img, el('small', index === 0 ? 'Główne zdjęcie' : `Zdjęcie ${index + 1}`), up, remove); get('gallery').append(card);
    });
    offer.description.sections.forEach((section: any, index: number) => {
      const card = el('div'); card.className = 'ao-section'; card.append(el('h3', `Sekcja ${index + 1}`));
      section.items.forEach((item: any, itemIndex: number) => {
        const label = el('label', item.type === 'TEXT' ? `Treść opisu (tekst lub HTML) · sekcja ${index + 1}, blok ${itemIndex + 1}` : `Zdjęcie · sekcja ${index + 1}`);
        if (item.type === 'TEXT') {
          const input = document.createElement('textarea'); input.value = item.content; input.maxLength = 40000; input.oninput = () => { item.content = input.value; changed(); }; label.append(input);
        } else {
          const select = document.createElement('select'); offer.images.forEach((url: string, i: number) => select.add(new Option(`Zdjęcie ${i + 1}`, url))); select.value = item.url; select.onchange = () => { item.url = select.value; changed(); }; label.append(select);
        }
        card.append(label);
      });
      card.append(button(`Usuń sekcję ${index + 1}`, () => { if (!confirm('Usunąć tę sekcję z przygotowywanego opisu?')) return; offer.description.sections.splice(index, 1); changed(); renderEditor(); }));
      get('sections').append(card);
    });
    preview();
  }
  async function open(id: string) {
    if (busy) return;
    lock(true); get('list-message').textContent = 'Pobieranie treści oferty…';
    try {
      offer = await api(`/${id}`); offer.description ||= { sections: [] }; offer.images ||= [];
      dirty = false; uncertain = false; operation = sessionStorage.getItem(`allegro-operation:${id}`) || '';
      get('operation').hidden = !operation;
      get('offer-name').textContent = `${offer.name} · ${offer.id}`;
      get('editor-message').textContent = operation ? 'Poprzedni zapis oczekuje na potwierdzenie. Sprawdź jego wynik.' : '';
      renderEditor(); dialog.showModal(); get('list-message').textContent = '';
    } catch (error) { get('list-message').textContent = (error as Error).message; }
    finally { lock(false); }
  }
  async function load() {
    if (busy) return;
    lock(true); table.render([]); get('page').textContent = ''; get('list-message').textContent = 'Pobieranie ofert z Allegro…';
    root!.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(button => button.disabled = true);
    get<HTMLButtonElement>('prev').disabled = true; get<HTMLButtonElement>('next').disabled = true;
    try {
      const query = new URLSearchParams(new FormData(filters) as any); query.set('offset', String(offset));
      if (countsNeeded) query.set('counts', 'true');
      const data = await api(`?${query}`);
      if (!Array.isArray(data.offers)) throw new Error('Nieprawidłowa lista ofert.');
      table.render(data.offers);
      if (data.statusCounts) { root!.querySelectorAll<HTMLElement>('[data-count]').forEach(badge => badge.textContent = data.statusCounts[badge.dataset.count!] == null ? '—' : String(data.statusCounts[badge.dataset.count!])); countsNeeded = false; }
      get('list-message').textContent = data.offers.length ? `Wczytano ${data.offers.length} ofert.` : 'Brak ofert spełniających filtry.';
      const total = typeof data.totalCount === 'number' ? data.totalCount : null;
      get('page').textContent = `${data.offers.length ? offset + 1 : 0}–${offset + data.offers.length}${total == null ? '' : ` z ${total}`} · Strona ${offset / 50 + 1}${total == null ? '' : ` z ${Math.max(1, Math.ceil(total / 50))}`}`;
      get<HTMLButtonElement>('prev').disabled = offset === 0;
      get<HTMLButtonElement>('next').disabled = total == null ? data.offers.length < 50 : offset + data.offers.length >= total;
    } catch (error) { get('list-message').textContent = (error as Error).message; }
    finally { lock(false); root!.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(button => button.disabled = false); }
  }
  async function checkOperation() {
    if (busy || !operation) return;
    lock(true);
    try {
      const result = await api(`/${offer.id}/operations/${operation}`);
      if (result.pending) { get('editor-message').textContent = 'Allegro nadal weryfikuje zmianę. Sprawdź wynik za kilka sekund.'; return; }
      sessionStorage.removeItem(`allegro-operation:${offer.id}`); operation = ''; get('operation').hidden = true;
      offer = await api(`/${offer.id}`); dirty = false; renderEditor(); get('editor-message').textContent = 'Allegro zakończyło zapis. Wczytano aktualną treść oferty.';
    } catch (error) {
      if ([400, 422].includes((error as any).status)) { sessionStorage.removeItem(`allegro-operation:${offer.id}`); operation = ''; get('operation').hidden = true; }
      get('editor-message').textContent = (error as Error).message;
    }
    finally { lock(false); }
  }
  get('save').onclick = async () => {
    if (busy || operation || uncertain || !dirty) return;
    let description;
    try { description = normalizeAllegroDescription(offer.description); }
    catch (error) { get('editor-message').textContent = `${(error as Error).message} Twoje zmiany pozostają w edytorze.`; return; }
    if (!confirm('Zapisać opis i zdjęcia w tej ofercie na Allegro?')) return;
    lock(true); get('editor-message').textContent = 'Wysyłanie zmian…';
    try {
      const result = await api(`/${offer.id}`, { method: 'PATCH', body: JSON.stringify({ images: offer.images, description, version: offer.version }) });
      if (result.pending) { operation = result.operation; sessionStorage.setItem(`allegro-operation:${offer.id}`, operation); get('operation').hidden = false; get('editor-message').textContent = 'Zmiana przyjęta do weryfikacji. Sprawdź wynik zapisu.'; }
      else { offer = await api(`/${offer.id}`); dirty = false; renderEditor(); get('editor-message').textContent = 'Zapisano na Allegro i wczytano aktualną treść.'; }
    } catch (error) { uncertain = ![400, 422].includes((error as any).status); get('editor-message').textContent = `${(error as Error).message} Twoje zmiany pozostają w edytorze.${uncertain ? ' Przed kolejnym zapisem zamknij edytor i odczytaj aktualną ofertę.' : ''}`; }
    finally { lock(false); }
  };
  get('operation').onclick = () => void checkOperation();
  get('add-image').onclick = () => {
    const input = get<HTMLInputElement>('image-url'), url = input.value.trim();
    try { if (new URL(url).protocol !== 'https:' || offer.images.includes(url) || offer.images.length >= 16) throw new Error(); }
    catch { get('editor-message').textContent = 'Podaj nowy adres HTTPS. Limit: 16 zdjęć.'; return; }
    offer.images.push(url); input.value = ''; changed(); renderEditor();
  };
  get('add-text').onclick = () => { offer.description.sections.push({ items: [{ type: 'TEXT', content: '<p>Nowa treść</p>' }] }); changed(); renderEditor(); get('sections').querySelectorAll('textarea').item(get('sections').querySelectorAll('textarea').length - 1)?.focus(); };
  get('add-photo-section').onclick = () => { if (!offer.images.length) { get('editor-message').textContent = 'Najpierw dodaj zdjęcie do galerii.'; return; } offer.description.sections.push({ items: [{ type: 'IMAGE', url: offer.images[0] }] }); changed(); renderEditor(); };
  function close() { if (busy || (dirty && !operation && !confirm('Zamknąć bez zapisania zmian?'))) return; dirty = false; dialog.close(); }
  get('close').onclick = close; dialog.oncancel = event => { event.preventDefault(); close(); };
  window.addEventListener('beforeunload', event => { if (dirty || busy) event.preventDefault(); });
  filters.onsubmit = event => { event.preventDefault(); if (!busy) { offset = 0; countsNeeded = true; void load(); } };
  root.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(tab => tab.onclick = () => {
    if (busy) return;
    filters.querySelector<HTMLInputElement>('[name=status]')!.value = tab.dataset.status || '';
    root.querySelectorAll<HTMLButtonElement>('[data-status]').forEach(other => other.setAttribute('aria-pressed', String(other === tab)));
    offset = 0; void load();
  });
  get('prev').onclick = () => { if (!busy) { offset = Math.max(0, offset - 50); void load(); } };
  get('next').onclick = () => { if (!busy) { offset += 50; void load(); } };
  void load();
}
