/** Local fixtures: never forwards requests to a backend. */
import { productTemplatePrice, formatTemplatePrice } from './template-price';
import { isLocalAIEnvironment } from './local-ai';
const key = /^\/demo(?:\/|$)/.test(location.pathname) ? 'sellnexo-public-demo-v2' : 'sellio-local-preview-v2';
const gardenImageNames = ['lawn-mower', 'grill', 'furniture', 'hammock', 'planter', 'hose', 'gazebo', 'composter'];
const gardenImage = (index: number) => ({ url: new URL(`/images/demo-products/${gardenImageNames[index % gardenImageNames.length]}.png`, location.origin).href });
const catalogThumbnails = new Map(gardenImageNames.map((name, index) =>
  [gardenImage(index).url, `/images/demo-products/thumbs/${name}.webp`] as const));
const demoProducts = Array.from({ length: 24 }, (_, index) => {
  const number = index + 1;
  const gardenNames = ['Kosiarka akumulatorowa GardenPro 40V', 'Grill gazowy stalowy PatioChef', 'Zestaw mebli ogrodowych Verona', 'Hamak ogrodowy z moskitiera', 'Donica tarasowa z wlokna szklanego', 'Waz ogrodowy FlexGarden 30 m', 'Pawilon ogrodowy z moskitiera', 'Kompostownik ogrodowy EcoBox'];
  const name = `${gardenNames[index % gardenNames.length]} ${number}`;
  const price = (349 + (index * 217) % 7600).toFixed(2);
  return {
    id: `demo-product-${number}`, name, sku: `DEMO-${String(number).padStart(3, '0')}`, type: 'simple', status: number % 5 === 0 ? 'draft' : 'publish',
    regular_price: price, sale_price: number % 4 === 0 ? (Number(price) * .9).toFixed(2) : null, price, currency: 'PLN',
    stock_quantity: number % 7 === 0 ? 0 : 3 + (number * 4) % 28, stock_status: number % 7 === 0 ? 'outofstock' : 'instock', manage_stock: true,
    short_description: 'Przykładowy produkt demonstracyjny Sellnexo.', description: 'Dane produktu demonstracyjnego do podglądu panelu.',
    images: [gardenImage(index)], categories: [{ id: 'demo-category', name: number % 2 ? 'Akcesoria 4x4' : 'Zawieszenie' }], attributes: [], parent_id: null, fixture: true,
  };
});
demoProducts.forEach(product => {
  product.short_description = 'Przykladowy produkt ogrodowy do demonstracji panelu.';
  product.description = 'Dane testowe produktu z kategorii Ogród.';
  product.categories = [{ id: 'demo-garden-category', name: 'Ogród' }];
});
const demoOffers = demoProducts.slice(0, 16).map((product, index) => ({
  id: String(9001 + index), name: product.name, sku: product.sku, sourceProductId: product.id, version: '1',
  external: { id: `DEMO-OFFER-${9001 + index}` }, publication: { status: index % 6 === 0 ? 'INACTIVE' : index % 5 === 0 ? 'ENDED' : 'ACTIVE' },
  stock: { available: product.stock_quantity, sold: index * 2 }, sellingMode: { price: { amount: product.price, currency: 'PLN' } },
  validation: { errors: [] }, productSet: [], fixture: true,
}));
const initial = () => ({
  orderOffice: {} as Record<string,import('./order-office').Snapshot>,
  productSettings: undefined as import('./product-settings').Snapshot | undefined,
  warehouse: undefined as Pick<import('./warehouse').Snapshot,'book'|'version'> | undefined,
  productValues: {} as Record<string,Pick<import('./product-settings').Snapshot,'itemVersion'|'values'>>,
  aiSettings: {
    model: 'gpt-5-mini',
    prompt: 'Napisz opis produktu po polsku na podstawie podanych danych. Nie wymyślaj parametrów produktu.',
    prompts: [] as Array<{ id: string; name: string; prompt: string }>,
  },
  csvConnected: false,
  csvProducts: [] as Record<string, any>[],
  productLinks: [] as Record<string, any>[],
  store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep testowy', site_url: 'https://example.invalid', credentials: { backend_url: location.origin } },
  products: [{
    id: 'local-product', name: 'Zestaw mebli ogrodowych Verona', sku: 'OGROD-DEMO-001', type: 'simple',
    status: 'draft', regular_price: '249.00', sale_price: null, price: '249.00', currency: 'PLN',
    stock_quantity: 10, stock_status: 'instock', manage_stock: true,
    short_description: 'Przykładowy produkt do lokalnego podglądu panelu.',
    description: 'Dane testowe. Zmiany zapisują się tylko w tej przeglądarce i nie trafiają do sklepu.',
    images: [gardenImage(2)], categories: [{ id: 'local-garden-category', name: 'Ogród' }], attributes: [], parent_id: null, fixture: true,
  }, ...demoProducts] as Record<string, any>[],
  allegroDrafts: [] as Record<string, any>[],
  allegroPublicationPreview: null as null | { offerId: string; status: string },
  csvAllegroDrafts: [] as Record<string, any>[],
  allegroCategoryErrors: {} as Record<string, string>,
  allegroCategoryParameters: {} as Record<string, import('./allegro-parameters').AllegroParameterDefinition[]>,
  allegroProducts: [] as Array<{ id: string; name: string; categoryId: string; ean?: string }>,
  allegroTemplates: [] as Record<string, any>[],
  allegroBindings: { version: '', rules: [] as import('./allegro-bindings').Binding[] },
  activity: [] as Record<string, any>[],
  activityDemoVersion: 0,
  managedAllegroOffers: demoOffers as Record<string, any>[],
  hiddenEndedOfferIds: [] as string[],
  orders: Array.from({ length: 14 }, (_, index) => 101 + index).map(id => ({
    id: String(id), number: `TEST-${id}`, status: id % 6 === 0 ? 'completed' : id % 5 === 0 ? 'on-hold' : id % 3 === 0 ? 'pending' : 'processing',
    created_at: new Date(Date.now() - (id - 101) * 86400000).toISOString(), modified_at: new Date(Date.now() - (id - 101) * 86400000).toISOString(),
    currency: 'PLN', total: (264 + (id - 101) * 137.5).toFixed(2), total_tax: '49.37', discount_total: '0.00', shipping_total: '12.20',
    payment_method: 'Przelew bankowy', shipping_method: 'Kurier', date_paid: null,
    email: 'klient@example.invalid', phone: null,
    billing: { first_name: 'Klient', last_name: 'Testowy', address_1: 'Testowa 1', city: 'Warszawa', postcode: '00-001', country: 'PL' },
    shipping: { first_name: 'Klient', last_name: 'Testowy', address_1: 'Testowa 1', city: 'Warszawa', postcode: '00-001', country: 'PL' },
    items: [{ id: '1', name: demoProducts[(id - 101) % demoProducts.length].name, sku: demoProducts[(id - 101) % demoProducts.length].sku, quantity: 1 + ((id - 101) % 3), total: '202.43', total_tax: '46.57', variation_attributes: {} }], fixture: true,
  })) as Record<string, any>[],
});
function read(): ReturnType<typeof initial> {
  const defaults = initial();
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.store?.external_id === 'wp_local' && Array.isArray(saved.products)) {
      const merge = (base: Record<string, any>[], current: unknown) => [...base, ...(Array.isArray(current) ? current : [])].reduce((map, item) => map.set(String(item.id), item), new Map<string, Record<string, any>>());
      const defaultImages = new Map(defaults.products.map(product => [String(product.id), product.images]));
      const products = [...merge(defaults.products, saved.products).values()].map(product => ({ ...product,
        images: product.images?.length ? product.images : defaultImages.get(String(product.id)) || [],
      }));
      return { ...defaults, ...saved, products, orders: [...merge(defaults.orders, saved.orders).values()], managedAllegroOffers: [...merge(defaults.managedAllegroOffers, saved.managedAllegroOffers).values()] };
    }
  } catch {}
  return defaults;
}
function save(data: ReturnType<typeof initial>) { localStorage.setItem(key, JSON.stringify(data)); }
const blocked = () => Response.json({ error: key === 'sellnexo-public-demo-v2' ? 'To wersja demo. Połączenia ze sklepami i usługi zewnętrzne są wyłączone.' : 'To podgląd lokalny. Połączenia z prawdziwym sklepem są tutaj wyłączone.' }, { status: 403 });

export async function previewDatabase(path: string, init: RequestInit = {}) {
  const url = new URL(path, 'https://preview.invalid/');
  const data = read(); const method = init.method?.toUpperCase() || 'GET';
  if (url.pathname !== '/stores') return blocked();
  if (method === 'GET') return Response.json([{ ...data.store, provider: 'woocommerce' }]);
  if (method === 'PATCH' && url.searchParams.get('id') === 'eq.local-store') {
    const input = JSON.parse(String(init.body || '{}'));
    data.store.credentials = { ...data.store.credentials, inventory_sync: input.credentials?.inventory_sync } as typeof data.store.credentials;
    save(data); return Response.json([data.store]);
  }
  return blocked();
}

function localTemplateContent(template: any, product: Record<string, any>) {
  const images = (product.images || []).map((image: any) => typeof image === 'string' ? image : image?.src || image?.url).filter((value: unknown): value is string => typeof value === 'string' && /^https:\/\//i.test(value));
  const values: Record<string, string> = { name: String(product.name || ''), price: formatTemplatePrice(productTemplatePrice(product)), sku: String(product.sku || ''), manufacturer: '', parameters: '' };
  const tags: Record<string, string> = { nazwa: values.name, nazwa_oferty: values.name, opis: String(product.description || ''), opis_dodatkowy_1: String(product.description_additional_1 || ''), opis_dodatkowy_2: String(product.description_additional_2 || ''), opis_dodatkowy_3: String(product.description_additional_3 || ''), opis_dodatkowy_4: String(product.description_additional_4 || ''), cena: values.price, producent: '', cechy_lista: '', ean: String(product.ean || product.global_unique_id || ''), sku: values.sku };
  tags.opis_krotki = String(product.short_description || '');
  const substitute = (value: string) => value.replace(/\[([a-z_0-9]+)\]/g, (_match, key) => tags[key] ?? _match);
  const sections: any[] = [];
  for (const section of template.sections || []) {
    if (section.type === 'image') {
      const imageIndex = section.imageSource?.startsWith('image_') ? Number(section.imageSource.slice(6)) - 1 : 0;
      const sourceImages = section.imageSource === 'url' ? [section.imageUrl] : section.imageSource === 'gallery' ? images : images.slice(imageIndex, imageIndex + 1);
      for (const url of sourceImages.filter(Boolean)) sections.push({ type: 'IMAGE', url });
    } else {
      const content = section.type === 'product' ? (section.fields || []).filter((field: string) => values[field]).map((field: string) => `${field}: ${values[field]}`).join('\n') : section.content || '';
      const text = substitute([section.heading, content].filter(Boolean).join('\n')).split(/\n+/).map(value => value.trim()).filter(Boolean).map(value => `<p>${value}</p>`).join('');
      if (text) sections.push({ type: 'TEXT', content: text });
    }
  }
  return { images: [...new Set([...images, ...sections.filter(item => item.type === 'IMAGE').map(item => item.url)])], description: { sections: sections.length ? sections.map(item => ({ items: [item] })) : [{ items: [{ type: 'TEXT', content: '<p></p>' }] }] } };
}

export async function previewRequest(input: string, init: RequestInit = {}) {
  const url = new URL(input, location.origin);
  // Never forward a preview request to an actual backend, even if a form contains its URL.
  if (url.origin !== location.origin) return blocked();
  if (isLocalAIEnvironment() && ['/v1/admin/ai/message-settings', '/v1/admin/ai/message-replies'].includes(url.pathname)) {
    return fetch(url.pathname.replace('/v1/admin/', '/__local/'), init);
  }
  const data = read(); const method = init.method?.toUpperCase() || 'GET';
  if(url.pathname==='/v1/admin/order-office'){
    const {changeOffice,commandSections,sections,emptyOffice,normalize}=await import('./order-office');
    const state=read();
    const view=url.searchParams.get('view');
    const section=view==='labels'?'statusy':view;
    if(!section||!Object.hasOwn(sections,section))return blocked();
    const current=state.orderOffice[section]??{...emptyOffice(),version:'',canManage:true};
    if(method==='GET')return Response.json(view==='labels'?{statusy:current.statusy,assigned:current.assigned,tags:current.tools?.tags,pageSize:current.tools?.prefs.pageSize,scanner:current.tools?.prefs.scanner}:current);
    if(method!=='POST')return blocked();
    try{
      const {command,version}:{command:import('./order-office').Command;version:string}=JSON.parse(String(init.body));
      if(commandSections[command.action]!==section)return blocked();
      if(version!==current.version)return Response.json({error:'Odśwież widok przed zapisem.'},{status:409});
      const orders=state.orders.map(o=>normalize(o as import('./order-office').SourceOrder,'woocommerce',state.store.external_id));
      state.orderOffice[section]={...changeOffice(current,command,orders,'demo'),version:crypto.randomUUID(),canManage:true};
      save(state);return Response.json(state.orderOffice[section])
    }catch(e){return Response.json({error:(e as Error).message},{status:400})}
  }
  if(url.pathname==='/v1/admin/catalog/warehouse'){
    const {initialSettings}=await import('./product-settings');
    const {emptyBook,updateBook}=await import('./warehouse');
    const state=read();
    const sites=(state.productSettings?.settings??initialSettings).entries.filter(e=>e.kind==='warehouse');
    const snapshot={book:emptyBook(),version:'',canManage:true,sites,...state.warehouse};
    if(method==='GET') return Response.json(snapshot);
    if(method!=='POST') return blocked();
    try {
      const input=JSON.parse(String(init.body));
      if(input.version!==snapshot.version) return Response.json({error:'Dane zmieniły się. Odśwież widok.'},{status:409});
      state.warehouse={book:updateBook(snapshot.book,input.change,sites,'demo'),version:crypto.randomUUID()};
      save(state);
      return Response.json({...snapshot,...state.warehouse});
    } catch(e){return Response.json({error:(e as Error).message},{status:400});}
  }
  if(url.pathname==='/v1/admin/catalog/settings'){
    const {initialSettings,updateSnapshot}=await import('./product-settings');
    const product=url.searchParams.get('product');
    const id=JSON.stringify([url.searchParams.get('store'),product]);
    const snapshot={settings:initialSettings,version:'',canManage:true,...data.productSettings,
      ...(product ? {itemVersion:'',...data.productValues?.[id]} : {})};
    if(method==='GET')return Response.json(snapshot);
    if(method!=='PUT')return blocked();
    try{
      const next=updateSnapshot(snapshot,JSON.parse(String(init.body)),!!product);
      if(product){
        next.itemVersion=crypto.randomUUID();
        data.productValues={...data.productValues,[id]:{itemVersion:next.itemVersion,values:next.values}};
      }else{
        next.version=crypto.randomUUID();
        data.productSettings=next;
      }
      save(data);
      return Response.json(next);
    }catch(error){return Response.json({error:(error as Error).message},{status:400});}
  }
  if (url.pathname.startsWith('/v1/admin/allegro/')) {
    const seller = { id: 'preview-seller', name: 'Konto demonstracyjne' };
    const shippingRates = [{ id: 'standard', name: 'Dostawa standardowa' }, { id: 'parcel', name: 'Automaty paczkowe' }, { id: 'large', name: 'Przesyłki wielkogabarytowe' }];
    if (url.pathname === '/v1/admin/allegro/bindings') {
      const current = data.allegroBindings || { version: '', rules: [] };
      if (method === 'PUT') {
        const { parseRules } = await import('./allegro-bindings');
        const input = JSON.parse(String(init.body));
        if (input.version !== current.version || input.sellerId !== seller.id) return Response.json({ error: 'Odśwież powiązania.' }, { status: 409 });
        data.allegroBindings = { version: crypto.randomUUID(), rules: parseRules(input.rules) };
        save(data);
      }
      return Response.json({ seller, ...(data.allegroBindings || current) });
    }
    if (method === 'GET' && url.pathname === '/v1/admin/allegro/shipping-rates') {
      const id = url.searchParams.get('id');
      const names = id === 'large' ? ['Transport paletowy'] : id === 'parcel' ? ['Automat paczkowy'] : ['Kurier', 'Punkt odbioru'];
      return Response.json(id ? { seller, rates: names.map((name, i) => ({ name, cost: { amount: id === 'large' ? '99.00' : i ? '9.99' : '14.99', currency: 'PLN' }, quantity: id === 'large' ? 1 : 5 })) } : { seller, items: shippingRates });
    }
    if (method === 'GET' && url.pathname === '/v1/admin/allegro/responsible-producers') {
      return Response.json({ seller, items: ['Meble ogrodowe', 'Oświetlenie', 'Narzędzia'].map((name, i) => ({
        id: 'producer-' + i, name, producerData: { tradeName: ['Ogród Demo', 'Światło Demo', 'Warsztat Demo'][i],
          address: { countryCode: 'PL', city: ['Poznań','Warszawa','Kraków'][i], postalCode: ['60-001','00-001','30-001'][i], street: 'Przykładowa ' + (i + 1) },
          contact: { email: 'producent' + (i + 1) + '@example.invalid' } }
      })) });
    }
    if (method === 'GET' && url.pathname === '/v1/admin/allegro/responsible-persons') {
      return Response.json({ seller, items: ['Dom i ogród', 'Akcesoria'].map((name, i) => ({
        id: 'person-' + i, name, personalData: { name: 'Dystrybutor demo ' + (i + 1), address: { countryCode: 'PL', city: i ? 'Poznań' : 'Warszawa', postalCode: i ? '60-001' : '00-001', street: 'Przykładowa 1' }, contact: { email: 'gpsr' + i + '@example.invalid' } }
      })) });
    }
    if (method === 'GET' && url.pathname === '/v1/admin/allegro/settings') return Response.json({ shippingRates, returnPolicies: [], impliedWarranties: [] });
  }
  if (url.pathname === '/v1/admin/ai/settings') {
    if (method === 'PUT') {
      try {
        const input = JSON.parse(String(init.body || '{}'));
        const model = typeof input.model === 'string' ? input.model.trim() : '';
        const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
        if (!/^[a-zA-Z0-9._:-]{2,100}$/.test(model)) throw new Error('Podaj prawidłową nazwę modelu.');
        if (!prompt || prompt.length > 20000) throw new Error('Prompt jest wymagany i może mieć maksymalnie 20000 znaków.');
        const items = input.prompts ?? data.aiSettings.prompts;
        if (!Array.isArray(items) || items.length > 20) throw new Error('Możesz zapisać maksymalnie 20 promptów.');
        const prompts = items.map((item, index) => {
          const name = typeof item?.name === 'string' ? item.name.trim() : '';
          const content = typeof item?.prompt === 'string' ? item.prompt.trim() : '';
          if (!name || name.length > 100) throw new Error(`Nazwa promptu nr ${index + 1} jest wymagana i może mieć maksymalnie 100 znaków.`);
          if (!content || content.length > 20000) throw new Error(`Prompt nr ${index + 1} jest wymagany i może mieć maksymalnie 20000 znaków.`);
          return { id: typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(item.id) ? item.id : crypto.randomUUID(), name, prompt: content };
        });
        // Only non-secret preferences belong in browser storage. Never persist apiKey.
        data.aiSettings = { model, prompt, prompts };
        save(data);
      } catch (error) { return Response.json({ error: (error as Error).message }, { status: 422 }); }
    }
    if (method === 'GET' || method === 'PUT') return Response.json({ ...data.aiSettings, preview: true, serverReady: true, configured: false, keyHint: '' });
    return Response.json({ error: 'Niedozwolona metoda.' }, { status: 405 });
  }
  if (url.pathname === '/v1/admin/jobs' && method === 'GET') return Response.json({ jobs: [] });
  if (url.pathname === '/v1/admin/ai/message-settings') {
    if (method === 'GET') return Response.json({ configured: false, keyHint: '', model: '', prompt: '', history: '', fileName: '', updatedAt: null });
    // Demo never persists API credentials or calls the AI provider.
    if (method === 'PUT') { const input = JSON.parse(String(init.body || '{}')); return Response.json({ configured: true, keyHint: '••••demo', model: String(input.model || ''), prompt: String(input.prompt || ''), history: String(input.history || ''), fileName: String(input.fileName || ''), updatedAt: new Date().toISOString() }); }
  }
  if (url.pathname === '/v1/admin/activity') {
    if (method === 'GET') {
      if (data.activityDemoVersion !== 1) {
        const examples = [
          ['anna@example.invalid', 'Zamówienia', 'Zmieniono status zamówienia', 'Zamówienie TEST-101: w realizacji.', 'user', 'OK'],
          ['michal@example.invalid', 'Wiadomości eBay', 'Odpowiedziano kupującemu', 'Rozmowa garden_fan_uk.', 'user', 'OK'],
          ['przemek@example.invalid', 'Produkty', 'Zaktualizowano produkt', 'Zmieniono cenę i stan magazynowy.', 'user', 'OK'],
          ['anna@example.invalid', 'Wiadomości Allegro', 'Odpowiedziano kupującemu', 'Rozmowa anna_kowalska.', 'user', 'OK'],
          ['michal@example.invalid', 'Integracje', 'Zakończono synchronizację', 'Zaktualizowano 12 ofert.', 'sync', 'OK'],
          ['przemek@example.invalid', 'Import', 'Nie udało się zaimportować produktu', 'Brak wymaganego kodu SKU w pliku.', 'error', 'error'],
        ].map(([user_email, module, action, details, type, status], index) => ({
          id: `demo-team-activity-${index}`, created_at: new Date(Date.now() - (index + 1) * 3600000).toISOString(),
          user_email, module, action, details, type, status,
        }));
        data.activity = [...(data.activity || []), ...examples];
        data.activityDemoVersion = 1;
        save(data);
      }
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const requestedLimit = Number(url.searchParams.get('limit')) || 250;
      const limit = Math.min(250, Math.max(1, Math.floor(requestedLimit)));
      const events = [...(data.activity || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map(event => ({ user_email: 'Podgląd lokalny', ...event })).slice(offset, offset + limit);
      return Response.json({ events, nextOffset: events.length === limit ? offset + events.length : null, retentionDays: 7 });
    }
    if (method === 'DELETE') { data.activity = []; data.activityDemoVersion = 1; save(data); return Response.json({ deleted: true }); }
    return blocked();
  }
  const sourceMatch = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/source$/);
  if (method === 'GET' && ['/v1/admin/catalog/products', '/v1/admin/catalog/quality'].includes(url.pathname)) {
    const { productQuality, matchesProductFilters, filterValues, productFilterValue } = await import('./product-filters');
    const ids: string[] = JSON.parse(url.searchParams.get('stores') || '[]');
    const all = [...data.products.map(p => ({ ...p, store_id: 'wp_local' })),
      ...(data.csvConnected ? data.csvProducts.map(p => ({ ...p, store_id: 'csv_local' })) : [])]
      .filter(p => ids.includes(p.store_id));
    if (url.pathname === '/v1/admin/catalog/quality') return Response.json(productQuality(all));
    const search = (url.searchParams.get('search') || '').trim().toLocaleLowerCase('pl');
    const status = url.searchParams.get('status'), stock = url.searchParams.get('stock');
    const filters = JSON.parse(url.searchParams.get('filters') || '{}');
    const sort = url.searchParams.get('sort') || 'name', direction = url.searchParams.get('direction') === 'desc' ? -1 : 1;
    const products = all.filter((p: Record<string, any>) => (!search || `${p.name} ${p.sku} ${p.id}`.toLocaleLowerCase('pl').includes(search))
      && (!status || p.status === status) && matchesProductFilters(p, filters)
      && (!stock || (stock === 'unknown' ? p.stock_quantity == null : p.stock_quantity != null && (stock === 'available' ? Number(p.stock_quantity) > 0 : Number(p.stock_quantity) <= 0))))
      .sort((a: Record<string, any>, b: Record<string, any>) => {
        if (['price', 'stock_quantity'].includes(sort)) {
          const x = productFilterValue(a, sort), y = productFilterValue(b, sort);
          const missingX = x == null || x === '' || !Number.isFinite(Number(x));
          const missingY = y == null || y === '' || !Number.isFinite(Number(y));
          if (missingX || missingY) return Number(missingX) - Number(missingY);
          const delta = (Number(x) - Number(y)) * direction; if (delta) return delta;
        }
        return String(a.name).localeCompare(String(b.name), 'pl') || String(a.id).localeCompare(String(b.id));
      });
    const offset = Number(url.searchParams.get('offset')) || 0, limit = Math.min(50, Number(url.searchParams.get('limit')) || 50);
    return Response.json({ total: products.length, facets: Object.fromEntries(['categories','manufacturer','supplier'].map(k => [k,
      [...new Set(all.flatMap(p => filterValues(productFilterValue(p,k))))].sort()])),
      products: products.slice(offset,offset+limit).map((p: Record<string, any>) => Object.fromEntries([
        ...['id','name','sku','price','regular_price','stock_quantity','status','currency','store_id'].map(k => [k,p[k]]),
        ['images',p.images?.[0] ? [{url:p.images[0].url, thumbnailUrl:catalogThumbnails.get(p.images[0].url)}] : []],
      ])) });
  }
  const mediaUpload = url.pathname.match(/^\/v1\/admin\/(wordpress|csv)\/stores\/([^/]+)\/products\/([^/]+)\/media$/);
  if (method === 'POST' && mediaUpload) {
    const product = (mediaUpload[1] === 'csv' ? data.csvProducts : data.products).find(p => String(p.id) === decodeURIComponent(mediaUpload[3]));
    if (!product) return Response.json({ error: 'Nie znaleziono produktu.' }, { status: 404 });
    const file = init.body instanceof FormData ? init.body.get('file') : null;
    if (!(file instanceof File) || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      return Response.json({ error: 'Wybierz JPG, PNG, WebP lub GIF do 5 MB.' }, { status: 400 });
    }
    const imageUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file);
    });
    return Response.json({ id: crypto.randomUUID(), url: imageUrl, alt: file.name, uploaded: true }, { status: 201 });
  }
  const details = url.pathname.match(/^\/v1\/admin\/(wordpress|csv)\/stores\/([^/]+)\/products\/([^/]+)$/);
  if (method === 'GET' && details) {
    const product = (details[1] === 'csv' ? data.csvProducts : data.products).find(p => String(p.id) === decodeURIComponent(details[3]));
    return product ? Response.json({ product }) : Response.json({error:'Nie znaleziono produktu.'},{status:404});
  }
  if (sourceMatch && method === 'GET') {
    const offer = data.managedAllegroOffers?.find(item => item.id === sourceMatch[1]);
    const product = data.products.find(item => String(item.id) === offer?.sourceProductId);
    if (!product) return Response.json({ error: 'Brak powiązania oferty z produktem Sellnexo.' }, { status: 409 });
    const { combineProductDescription, normalizeAllegroDescription } = await import('./allegro-description');
    const { templateForProduct } = await import('./allegro-templates');
    const template = templateForProduct((data.allegroTemplates || []) as any, product, 'local-store');
    const content = template ? localTemplateContent(template, product) : { images: (product.images || []).map((image: any) => typeof image === 'string' ? image : image.src || image.url), description: { sections: [{ items: [{ type: 'TEXT', content: combineProductDescription(product.short_description, product.description) }] }] } };
    return Response.json({ ...content, description: normalizeAllegroDescription(content.description), productName: product.name || '' });
  }
  const activation = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/activate$/);
  if (activation && method === 'POST') {
    const offer = data.managedAllegroOffers?.find(item => item.id === activation[1]);
    if (!offer) return Response.json({ error: 'Nie znaleziono oferty demonstracyjnej.' }, { status: 404 });
    if (offer.publication?.status !== 'INACTIVE') return Response.json({ error: 'Można wystawić tylko szkic oferty.' }, { status: 409 });
    const product = data.products.find(item => String(item.id) === offer.sourceProductId);
    if (!product) return Response.json({ error: 'Brak jednoznacznego powiązania oferty z produktem Sellnexo. Nie zmieniono oferty.' }, { status: 409 });
    const { combineProductDescription, normalizeAllegroDescription } = await import('./allegro-description');
    const { templateForProduct } = await import('./allegro-templates');
    const template = templateForProduct((data.allegroTemplates || []) as any, product, 'local-store');
    try { offer.description = normalizeAllegroDescription(template ? localTemplateContent(template, product).description : { sections: [{ items: [{ type: 'TEXT', content: combineProductDescription(product.short_description, product.description) }] }] }); if (template) offer.images = localTemplateContent(template, product).images; }
    catch (error) { return Response.json({ error: `Popraw opis produktu w Sellnexo przed wystawieniem: ${(error as Error).message}` }, { status: 400 }); }
    offer.publication.status = 'ACTIVE'; save(data); return Response.json({ pending: false });
  }
  const relist = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/relist$/);
  if (relist && method === 'POST') {
    const offer = data.managedAllegroOffers?.find(item => item.id === relist[1]);
    if (!offer) return Response.json({ error: 'Nie znaleziono oferty demonstracyjnej.' }, { status: 404 });
    if (offer.publication?.status !== 'ENDED') return Response.json({ error: 'Można wystawić ponownie tylko zakończoną ofertę.' }, { status: 409 });
    offer.publication.status = 'ACTIVE'; save(data); return Response.json({ pending: false });
  }
  const repair = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/repair$/);
  if (repair && method === 'POST') {
    const offer = data.managedAllegroOffers?.find(item => item.id === repair[1]);
    if (!offer || offer.publication?.status !== 'INACTIVE') return Response.json({ error: 'Można poprawiać tylko szkic oferty.' }, { status: 409 });
    const input = JSON.parse(String(init.body || '{}'));
    if ('description' in input || 'images' in input) return Response.json({ error: 'Nieprawidłowe pola poprawy szkicu.' }, { status: 400 });
    if (offer.productSet?.[0]) {
      const set = offer.productSet[0]; set.responsibleProducer = { type: 'NAME', name: input.responsibleProducerName };
      set.safetyInformation = { type: 'TEXT', description: input.safetyInformation };
      set.product ||= {}; if (input.productId) set.product.id = input.productId;
      const part = set.product.parameters?.find((item: any) => /producent części/i.test(item.name || ''));
      if (part) part.values = [input.manufacturerPart]; else (set.product.parameters ||= []).push({ id: 'preview-manufacturer-part', name: 'Producent części', values: [input.manufacturerPart] });
    }
    save(data); return Response.json({ pending: false });
  }
  if (method === 'GET' && url.pathname === '/v1/admin/allegro/catalog/products') {
    const phrase = (url.searchParams.get('phrase') || '').toLocaleLowerCase('pl');
    return Response.json({ products: (data.allegroProducts || []).filter(product => product.name.toLocaleLowerCase('pl').includes(phrase)) });
  }
  const hideEnded = url.pathname.match(/^\/v1\/admin\/allegro\/offers\/(\d+)\/hide-ended$/);
  if (hideEnded && method === 'POST') {
    const offer = data.managedAllegroOffers?.find(item => item.id === hideEnded[1]);
    if (offer?.publication?.status !== 'ENDED') return Response.json({ error: 'Można usunąć z listy tylko zakończoną ofertę.' }, { status: 409 });
    data.hiddenEndedOfferIds = [...new Set([...(data.hiddenEndedOfferIds || []), hideEnded[1]])];
    save(data);
    return Response.json({ pending: false });
  }
  const managed = url.pathname.match(/^\/v1\/admin\/allegro\/offers(?:\/(\d+))?$/);
  if (managed) {
    const allOffers = data.managedAllegroOffers || [];
    if (!managed[1]) {
      const offers = allOffers.filter(offer => offer.publication?.status !== 'ENDED' || !(data.hiddenEndedOfferIds || []).includes(String(offer.id)));
      const phrase = (url.searchParams.get('phrase') || '').toLowerCase(), status = url.searchParams.get('status');
      const isErrored = (offer: any) => Array.isArray(offer.validation?.errors) && offer.validation.errors.length > 0;
      const filtered = offers.filter(offer => (!phrase || offer.name.toLowerCase().includes(phrase) || offer.id === phrase) && (!status || (status === 'ERROR' ? isErrored(offer) : offer.publication.status === status)));
      const offset = Number(url.searchParams.get('offset')) || 0;
      const requestedLimit = Number(url.searchParams.get('limit')) || 50;
      const limit = Math.min(100, Math.max(1, Math.floor(requestedLimit)));
      const visibleOffers = filtered.slice(offset, offset + limit).map(offer => {
        const sourceProduct = data.products.find(product => String(product.id) === String(offer.sourceProductId));
        const sourceImage = sourceProduct?.images?.[0];
        const imageUrl = typeof sourceImage === 'string' ? sourceImage : sourceImage?.url || sourceImage?.src;
        return imageUrl && !offer.primaryImage ? { ...offer, primaryImage: { url: imageUrl } } : offer;
      });
      return Response.json({ offers: visibleOffers, totalCount: filtered.length, statusCounts: { ...Object.fromEntries(['ACTIVE', 'ENDED', 'ACTIVATING', 'INACTIVE'].map(status => [status, offers.filter(offer => offer.publication.status === status).length])), ERROR: offers.filter(isErrored).length } });
    }
    const offer = allOffers.find(offer => offer.id === managed[1]);
    if (!offer) return Response.json({ error: 'Nie znaleziono oferty demonstracyjnej.' }, { status: 404 });
    if (method === 'PATCH') { Object.assign(offer, JSON.parse(String(init.body))); offer.version = String(Number(offer.version || 0) + 1); save(data); return Response.json({ pending: false }); }
    return Response.json(offer);
  }
  const base = '/v1/admin/wordpress/stores/wp_local';
  const productLinks = '/v1/admin/wordpress/stores/wp_local/product-links';
  if (url.pathname === productLinks) {
    data.productLinks ||= [];
    if (method === 'GET') return Response.json({ links: data.productLinks });
    if (method === 'POST') {
      const input = JSON.parse(String(init.body || '{}'));
      const source = data.products.find(item => String(item.id) === String(input.source_product_id));
      const target = data.products.find(item => String(item.sku || '').toLocaleLowerCase('pl') === String(input.target_sku || '').trim().toLocaleLowerCase('pl'));
      if (!source || !target) return Response.json({ error: 'Nie znaleziono produktu o podanym SKU.' }, { status: 404 });
      if (source.id === target.id) return Response.json({ error: 'Produkt nie może zostać powiązany sam ze sobą.' }, { status: 409 });
      const link = { id: `${source.id}:${target.id}`, source_product_id: String(source.id), target_product_id: String(target.id), target_sku: target.sku, provider: 'wordpress', store_id: 'wp_local' };
      data.productLinks = [...data.productLinks.filter(item => item.id !== link.id), link]; save(data);
      return Response.json({ link }, { status: 201 });
    }
    return Response.json({ error: 'Niedozwolona metoda.' }, { status: 405 });
  }
  if (method === 'GET' && url.pathname === '/v1/admin/allegro/product-links') {
    const sku = String(url.searchParams.get('sku') || '').trim().toLocaleLowerCase('pl');
    const offers = (data.managedAllegroOffers || []).filter(item => String(item.external?.id || item.sku || '').trim().toLocaleLowerCase('pl') === sku || String(data.products.find(product => String(product.id) === String(item.sourceProductId))?.sku || '').trim().toLocaleLowerCase('pl') === sku).map(item => ({ id: String(item.id), name: item.name, sku: item.external?.id || sku, status: item.publication?.status || 'UNKNOWN' }));
    return Response.json({ offers, drafts: [], matched_by: 'sku' });
  }
  if (method === 'GET' && url.pathname === '/v1/admin/integrations/stores') return Response.json([{ ...data.store, provider: 'woocommerce' }, ...(data.csvConnected ? [{ id: 'local-csv', external_id: 'csv_local', provider: 'csv', name: 'Produkty bez sklepu', site_url: '' }] : [])]);
  if (method === 'POST' && url.pathname === '/v1/admin/csv/stores') { data.csvConnected = true; save(data); return Response.json({ store_id: 'csv_local' }); }
  if (method === 'DELETE' && url.pathname === '/v1/admin/csv/stores/csv_local') {
    data.csvConnected = false; data.csvProducts = []; save(data);
    return Response.json({ deleted: true, store_id: 'csv_local' });
  }
  if (method === 'POST' && url.pathname === '/v1/admin/csv/stores/csv_local/import') {
    const { normalizeCSVProduct, csvCatalogProduct } = await import('./csv-products');
    const input = JSON.parse(String(init.body || '{}')); data.csvProducts ||= [];
    const results = [];
    for (const row of input.rows) {
      try {
        const product = normalizeCSVProduct(row.product);
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(product.sku));
        const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        const existing = data.csvProducts.some(item => item.id === id);
        if (!existing) data.csvProducts.push(csvCatalogProduct(product, id));
        results.push({ row: row.row, sku: product.sku, status: existing ? 'skipped' : 'imported', message: existing ? 'SKU już istnieje.' : 'Dodano produkt (podgląd lokalny).' });
      } catch (error) { results.push({ row: row.row, status: 'error', message: (error as Error).message }); }
    }
    save(data); return Response.json({ results });
  }
  const csvBase = '/v1/admin/csv/stores/csv_local/products';
  if (method === 'GET' && url.pathname === csvBase) { const products = data.csvProducts || []; const offset = Number(url.searchParams.get('offset')) || 0; const limit = Number(url.searchParams.get('limit')) || 2000; return Response.json({ products: products.slice(offset, offset + limit), total: products.length }); }
  if (url.pathname.startsWith(`${csvBase}/`)) {
    const id = decodeURIComponent(url.pathname.slice(csvBase.length + 1)), product = data.csvProducts?.find(item => item.id === id);
    if (!product) return Response.json({ error: 'Nie znaleziono produktu.' }, { status: 404 });
    if (method === 'PATCH') { Object.assign(product, JSON.parse(String(init.body || '{}'))); save(data); return Response.json({ product }); }
    if (method === 'DELETE') { data.csvProducts = data.csvProducts.filter(item => item.id !== id); save(data); return Response.json({ deleted: true }); }
  }
  if (method === 'GET' && url.pathname === '/v1/admin/allegro/status') return Response.json({ configured: Boolean(data.allegroPublicationPreview), connected: Boolean(data.allegroPublicationPreview), account: data.allegroPublicationPreview ? { id: 'preview-seller', login: 'Konto demonstracyjne' } : null });
  if (method === 'GET' && url.pathname === '/v1/admin/allegro/categories') {
    const phrase = (url.searchParams.get('phrase') || '').trim().toLocaleLowerCase('pl');
    const categories = [
      { id: '12345', name: 'Krzesła ogrodowe', path: 'Dom i ogród › Meble ogrodowe' },
      { id: '9876', name: 'Lampy ogrodowe', path: 'Dom i ogród › Oświetlenie' },
      { id: '999', name: 'Lampy przednie', path: 'Motoryzacja › Oświetlenie' },
      { id: '45678', name: 'Narzędzia ogrodowe', path: 'Dom i ogród › Ogród' },
    ];
    if (url.searchParams.has('parent')) {
      const parent = url.searchParams.get('parent');
      const branches = [
        {id:'10',name:'Dom i ogród',parent:''}, {id:'20',name:'Motoryzacja',parent:''},
        {id:'11',name:'Meble ogrodowe',parent:'10'}, {id:'12',name:'Oświetlenie',parent:'10'},
        {id:'13',name:'Ogród',parent:'10'}, {id:'21',name:'Oświetlenie',parent:'20'},
      ];
      return Response.json({categories:[
        ...branches.filter(b=>b.parent===parent).map(b=>({...b,leaf:false})),
        ...categories.filter((_,i)=>['11','12','21','13'][i]===parent).map(c=>({...c,leaf:true})),
      ]});
    }
    const terms = phrase.split(/\s+/).filter(term => term.length > 1);
    const matches = categories.filter(item => /^\d+$/.test(phrase)
      ? item.id === phrase : terms.length > 0 && terms.every(term => (item.name + ' ' + item.path).toLocaleLowerCase('pl').includes(term)));
    return Response.json({ categories: !matches.length && url.searchParams.get('suggest') === '1' ? categories : matches });
  }
  const categoryParameters = url.pathname.match(/^\/v1\/admin\/allegro\/categories\/(\d+)\/parameters$/);
  if (method === 'GET' && categoryParameters) {
    const error = data.allegroCategoryErrors?.[categoryParameters[1]];
    const lighting = ['9876','999'].includes(categoryParameters[1]);
    const examples = ['12345','9876','999','45678'].includes(categoryParameters[1]) ? [
      {id:'110',name:'Marka',type:'string',required:true,options:{describesProduct:true},restrictions:{maxLength:100}},
      {id:'111',name:'Kolor',type:'dictionary',requiredForProduct:true,options:{describesProduct:true},dictionary:['Biały','Czarny','Szary'].map((value,i)=>({id:String(300+i),value}))},
      {id:'112',name:lighting?'Moc':'Waga',type:'float',unit:lighting?'W':'kg',restrictions:{min:0,max:1000,precision:2},options:{describesProduct:true}},
      {id:'113',name:'Liczba sztuk w zestawie',type:'integer',restrictions:{min:1,max:100}},
    ] : [];
    return error ? Response.json({ error }, { status: 502 }) : Response.json({ parameters: data.allegroCategoryParameters?.[categoryParameters[1]] || examples });
  }
  if (method === 'GET' && url.pathname === '/v1/admin/allegro/catalog/products') {
    const phrase = (url.searchParams.get('phrase') || '').toLocaleLowerCase('pl');
    return Response.json({ products: (data.allegroProducts || []).filter(product => url.searchParams.get('mode') === 'GTIN' ? product.ean === phrase : product.name.toLocaleLowerCase('pl').includes(phrase)) });
  }
  if (method === 'GET' && url.pathname === `${base}/products`) {
    const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 100);
    return Response.json({ products: data.products.slice(offset, offset + limit), total: data.products.length });
  }
  const csvDrafts = url.pathname.startsWith('/v1/admin/allegro/stores/csv_local/drafts');
  const draftBase = `/v1/admin/allegro/stores/${csvDrafts ? 'csv_local' : 'wp_local'}/drafts`;
  const draftKey = csvDrafts ? 'csvAllegroDrafts' : 'allegroDrafts';
  if (method === 'POST' && url.pathname.startsWith(`${draftBase}/`) && url.searchParams.get('action') === 'publish' && data.allegroPublicationPreview) {
    const previous = data.allegroPublicationPreview;
    if (previous.status === 'ACTIVE') return Response.json({ alreadyPublished: true, remoteStatus: 'ACTIVE', publication: previous });
    if (url.searchParams.get('replaceOfferId') !== previous.offerId || url.searchParams.get('confirmSellerId') !== 'preview-seller') return Response.json({ replacementAvailable: true, publication: previous, previousOffer: { status: previous.status, sellerId: 'preview-seller', login: 'Konto demonstracyjne' } });
    data.allegroPublicationPreview = { offerId: '22222222222', status: 'ACTIVE' }; save(data);
    return Response.json({ publication: data.allegroPublicationPreview });
  }
  if (method === 'GET' && url.pathname === draftBase) return Response.json({ drafts: data[draftKey] || [] });
  if (method === 'DELETE' && url.pathname.startsWith(`${draftBase}/`)) {
    const id = decodeURIComponent(url.pathname.slice(draftBase.length + 1));
    data[draftKey] = (data[draftKey] || []).filter(item => item.productId !== id);
    save(data); return Response.json({ deleted: true });
  }
  if (method === 'PUT' && url.pathname.startsWith(`${draftBase}/`)) {
    const { normalizeDraft } = await import('./allegro-drafts');
    try {
      const draft = { ...normalizeDraft(JSON.parse(String(init.body))), updatedAt: new Date().toISOString() };
      if (!(csvDrafts ? data.csvProducts || [] : data.products).some(product => String(product.id) === draft.productId)) return blocked();
      data[draftKey] = [...(data[draftKey] || []).filter(item => item.productId !== draft.productId), draft];
      save(data); return Response.json({ draft });
    } catch (error) { return Response.json({ error: (error as Error).message }, { status: 400 }); }
  }
  const templateBase = '/v1/admin/allegro/templates';
  if (method === 'GET' && url.pathname === `${templateBase}/categories`) {
    const categories = new Map<string, any>();
    const catalogs = [{storeId:data.store.id, storeName:data.store.name, products:data.products},
      ...(data.csvConnected ? [{storeId:'local-csv', storeName:'Produkty bez sklepu', products:data.csvProducts}] : [])];
    for (const {storeId, storeName, products} of catalogs) for (const product of products) for (const category of Array.isArray(product.categories) ? product.categories : []) {
      const categoryId = String(category?.id ?? category?.slug ?? category?.name ?? category).trim();
      const categoryName = String(category?.name ?? category?.slug ?? category?.id ?? category).trim();
      if (categoryId && categoryName) categories.set(`${storeId}:${categoryId}`, { storeId, categoryId, categoryName, storeName });
    }
    return Response.json({ categories: [...categories.values()] });
  }
  if (method === 'GET' && url.pathname === templateBase) return Response.json({ templates: data.allegroTemplates || [] });
  if (method === 'DELETE' && url.pathname.startsWith(`${templateBase}/`)) {
    const id = decodeURIComponent(url.pathname.slice(templateBase.length + 1));
    data.allegroTemplates = (data.allegroTemplates || []).filter(item => item.id !== id);
    save(data); return Response.json({ deleted: true });
  }
  if (method === 'PUT' && url.pathname.startsWith(`${templateBase}/`)) {
    const { normalizeAllegroTemplate } = await import('./allegro-templates');
    try {
      const now = new Date().toISOString(), template = normalizeAllegroTemplate(JSON.parse(String(init.body)));
      const existing = (data.allegroTemplates || []).find(item => item.id === template.id);
      const hasOtherDefault = (data.allegroTemplates || []).some(item => item.id !== template.id && item.status === 'active' && item.isDefault === true);
      const hasOtherActive = (data.allegroTemplates || []).some(item => item.id !== template.id && item.status === 'active');
      const isDefault = template.status === 'active' && (template.isDefault || (!hasOtherDefault && !existing?.isDefault && !hasOtherActive));
      const saved = { ...template, isDefault, createdAt: existing?.createdAt || now, updatedAt: now };
      if (isDefault) data.allegroTemplates = (data.allegroTemplates || []).map(item => item.id === template.id ? item : { ...item, isDefault: false });
      data.allegroTemplates = [...(data.allegroTemplates || []).filter(item => item.id !== template.id), saved];
      save(data); return Response.json({ template: saved });
    } catch (error) { return Response.json({ error: (error as Error).message }, { status: 400 }); }
  }
  if (method === 'GET' && url.pathname === `${base}/orders`) return Response.json({ orders: data.orders, total: data.orders.length });
  const orderStatus = url.pathname.match(/^\/v1\/admin\/wordpress\/stores\/wp_local\/orders\/(\d+)\/status$/);
  if (method === 'POST' && orderStatus) {
    const order = data.orders.find(order => order.id === orderStatus[1]);
    if (!order) return Response.json({ error: 'Nie znaleziono zamówienia testowego.' }, { status: 404 });
    const { status } = JSON.parse(String(init.body || '{}'));
    if (!['pending', 'on-hold', 'processing', 'completed', 'cancelled', 'refunded', 'failed'].includes(status)) return Response.json({ error: 'Nieprawidłowy status.' }, { status: 400 });
    order.status = status; order.modified_at = new Date().toISOString(); save(data);
    return Response.json({ order });
  }
  if (method === 'PATCH' && url.pathname.startsWith(`${base}/products/`)) {
    const id = decodeURIComponent(url.pathname.slice(`${base}/products/`.length));
    const product = data.products.find(product => product.id === id);
    if (!product) return Response.json({ error: 'Nie znaleziono produktu testowego.' }, { status: 404 });
    const values = JSON.parse(String(init.body || '{}'));
    for (const field of ['name', 'sku', 'regular_price', 'sale_price', 'price', 'stock_quantity', 'weight', 'height', 'width', 'length', 'status', 'short_description', 'description', 'images', 'allegro_template_id', 'description_additional_1', 'description_additional_2', 'description_additional_3', 'description_additional_4']) {
      if (field in values) product[field] = values[field];
    }
    save(data); return Response.json({ product });
  }
  return blocked();
}
