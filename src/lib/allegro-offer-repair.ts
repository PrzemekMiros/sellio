export function createOfferRepair(root: HTMLElement, api: (path?: string, init?: RequestInit) => Promise<any>, lock: (busy: boolean) => void, isBusy: () => boolean, onSaved: () => void) {
  const get = <T extends HTMLElement = HTMLElement>(key: string) => root.querySelector<T>(`[data-${key}]`)!;
  const dialog = get<HTMLDialogElement>('repair-popup');
  const form = get<HTMLFormElement>('repair-form');
  let offerId = '', current: any;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
  const producer = (set: any) => set?.responsibleProducer?.name || '';
  const safety = (set: any) => set?.safetyInformation?.description || '';
  function setMessage(message: string) { get('repair-message').textContent = message; }
  get('repair-cancel').onclick = () => dialog.close();
  get('repair-close').onclick = () => dialog.close();
  get('repair-search').onclick = () => void searchProducts();
  async function searchProducts() {
    const phrase = field('productPhrase').value.trim();
    if (!phrase) { setMessage('Wpisz nazwę produktu lub EAN.'); return; }
    const results = get('repair-products'); results.replaceChildren(); setMessage('Szukam produktów w katalogu Allegro…');
    try {
      const data = await api(`/catalog/products?phrase=${encodeURIComponent(phrase)}`);
      if (!data.products?.length) { setMessage('Nie znaleziono produktu. Sprawdź nazwę lub EAN.'); return; }
      for (const product of data.products) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'al-button';
        button.textContent = `${product.name} · ID ${product.id}`;
        button.onclick = () => { field('productId').value = product.id; field('productCategoryId').value = product.categoryId; get('repair-selected').textContent = `Wybrany produkt: ${product.name} (ID ${product.id}).`; setMessage(''); };
        results.append(button);
      }
      setMessage(`Znaleziono ${data.products.length} produktów. Wybierz właściwy produkt.`);
    } catch (error) { setMessage((error as Error).message); }
  }
  async function open(id: string) {
    if (isBusy()) return;
    offerId = id; current = null; lock(true); setMessage('Pobieranie danych szkicu…'); dialog.showModal();
    try {
      current = await api(`/${id}`);
      const set = current.productSet?.[0] || {};
      const product = set.product || {};
      let manufacturerDefinition: any;
      try {
        const categoryId = String(current.category?.id || '');
        if (categoryId) {
          const category = await api('/categories/' + encodeURIComponent(categoryId) + '/parameters');
          manufacturerDefinition = category.parameters?.find((item: any) => item.name?.trim().toLocaleLowerCase('pl') === 'producent cz\u0119\u015bci');
        }
      } catch { /* The editor remains usable if Allegro temporarily withholds category metadata. */ }
      const manufacturer = product.parameters?.find((item: any) =>
        (manufacturerDefinition?.id && item.id === manufacturerDefinition.id) || /producent cz/i.test(item.name || ''));
      const values = manufacturer?.values?.length ? manufacturer.values
        : manufacturer?.valuesIds?.length && manufacturerDefinition?.dictionary
          ? manufacturer.valuesIds.map((id: string) => manufacturerDefinition.dictionary.find((option: any) => option.id === id)?.value || id)
          : manufacturer?.valuesLabels || [];
      field('manufacturerPart').value = Array.isArray(values) ? values.join(', ') : '';
      field('responsibleProducerName').value = producer(set);
      field('safetyInformation').value = safety(set);
      field('productPhrase').value = '';
      field('productId').value = '';
      field('productCategoryId').value = '';
      get('repair-products').replaceChildren();
      get('repair-selected').textContent = product.id ? `Obecnie powiązany produkt: ${product.name || ''} (ID ${product.id}). Wyszukaj i wybierz produkt z katalogu, aby potwierdzić powiązanie z kategorią oferty.` : 'Oferta nie ma powiązanego produktu. Wyszukaj i wybierz właściwy produkt z katalogu Allegro.';
      setMessage('Wybierz produkt z katalogu Allegro w tej samej kategorii. Parametry i informacje GPSR muszą odpowiadać rzeczywistemu produktowi.');
    } catch (error) { setMessage((error as Error).message); }
    finally { lock(false); }
  }
  form.onsubmit = async event => {
    event.preventDefault(); if (isBusy() || !current) return;
    const body = {
      manufacturerPart: field('manufacturerPart').value,
      responsibleProducerName: field('responsibleProducerName').value,
      safetyInformation: field('safetyInformation').value,
      productId: field('productId').value,
      productCategoryId: field('productCategoryId').value,
      version: current.version,
    };
    lock(true); get<HTMLButtonElement>('repair-save').disabled = true; setMessage('Zapisuję poprawki w Allegro…');
    let didSave = false;
    try {
      const saved = await api(`/${offerId}/repair`, { method: 'POST', body: JSON.stringify(body) });
      if (saved.pending && saved.operation) setMessage(`Allegro przetwarza poprawki (operacja ${saved.operation}). Sprawdź status oferty za chwilę.`);
      else setMessage('Zapisano poprawki. Możesz ponownie wystawić szkic.');
      didSave = true;
    } catch (error) { setMessage((error as Error).message); }
    finally { lock(false); get<HTMLButtonElement>('repair-save').disabled = false; if (didSave) onSaved(); }
  };
  return { open };
}
