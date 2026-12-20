export type CSVProduct = { sku: string; name: string; category: string; regular_price: string | null; stock_quantity: number | null; description: string; short_description: string; ean: string; image: string; images: string[] };
export type CSVRow = { row: number; product: CSVProduct };
export type CSVResult = { row: number; sku?: string; status: 'imported' | 'skipped' | 'error'; message: string };
const aliases: Record<string, keyof CSVProduct> = { sku: 'sku', nazwa: 'name', name: 'name', kategoria: 'category', kategorie: 'category', category: 'category', categories: 'category', category_name: 'category', cena: 'regular_price', price: 'regular_price', regular_price: 'regular_price', stan: 'stock_quantity', stock: 'stock_quantity', stock_quantity: 'stock_quantity', opis: 'description', description: 'description', krotki_opis: 'short_description', short_description: 'short_description', ean: 'ean', gtin: 'ean', zdjecie: 'image', image: 'image', image_url: 'image' };
export function normalizeCSVProduct(input: Record<string, unknown>): CSVProduct {
  const field = (name: string, limit: number) => {
    const value = input[name] == null ? '' : String(input[name]).trim();
    if (value.length > limit) throw new Error(`Pole ${name} przekracza limit ${limit} znaków.`);
    return value;
  };
  const sku = field('sku', 120), name = field('name', 500), category = field('category', 500);
  if (!sku || !name) throw new Error('SKU i nazwa są wymagane.');
  const price = field('regular_price', 30).replace(',', '.');
  if (price && (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > 999999999)) throw new Error('Cena musi być nieujemną liczbą z maksymalnie 2 miejscami po przecinku.');
  const stock = field('stock_quantity', 20);
  if (stock && (!/^\d+$/.test(stock) || !Number.isSafeInteger(Number(stock)))) throw new Error('Stan musi być nieujemną liczbą całkowitą.');
  const imageSource = field('image', 20000);
  const imageList = Array.isArray(input.images) ? input.images.map(value => String(value).trim()) : [];
  if (imageList.length > 100 || imageList.some(value => value.length > 2048)) throw new Error('Image gallery exceeds allowed limits.');
  const images = [...new Set([...imageSource.split(/\s*,\s*(?=https?:\/\/)/i), ...imageList].map(value => value.trim()).filter(Boolean))];
  for (const image of images) { let url: URL; try { url = new URL(image); } catch { throw new Error('Image URL must be valid HTTPS.'); } if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Images must use public HTTPS URLs.'); }
  return { sku, name, category, regular_price: price ? Number(price).toFixed(2) : null, stock_quantity: stock ? Number(stock) : null, description: field('description', 20000), short_description: field('short_description', 5000), ean: field('ean', 20), image: images[0] || '', images };
}
export type CSVFormat = 'custom' | 'woocommerce' | 'prestashop';
export type CSVMapping = Partial<Record<keyof CSVProduct, number>>;
export function readCSVTable(source: string) {
  if (source.length > 20_000_000) throw new Error('Plik może mieć maksymalnie 20 MB.');
  const text = source.replace(/^\uFEFF/, '');
  let quoted = false; const counts = { ';': 0, ',': 0, '\t': 0 };
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '"') quoted = !quoted; if (!quoted && (c === '\r' || c === '\n')) break; if (!quoted && c in counts) counts[c as keyof typeof counts]++; }
  const delimiter = (Object.keys(counts) as Array<keyof typeof counts>).sort((a, b) => counts[b] - counts[a])[0];
  const records: Array<{ row: number; cells: string[] }> = [];
  let cells: string[] = [], cell = '', line = 1, start = 1, afterQuote = false; quoted = false;
  const flush = () => { cells.push(cell); if (cells.some(value => value.trim())) records.push({ row: start, cells }); cells = []; cell = ''; afterQuote = false; if (records.length > 5001) throw new Error('Plik może zawierać maksymalnie 5000 produktów.'); };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; afterQuote = true; } } else { cell += c; if (c === '\n') line++; } continue; }
    if (c === delimiter) { cells.push(cell); cell = ''; afterQuote = false; }
    else if (c === '\r' || c === '\n') { flush(); if (c === '\r' && text[i + 1] === '\n') i++; line++; start = line; }
    else if (c === '"' && !cell && !afterQuote) quoted = true;
    else if (c === '"' || (afterQuote && c.trim())) throw new Error(`Nieprawidłowy cudzysłów w wierszu ${line}.`);
    else if (!afterQuote) cell += c;
  }
  if (quoted) throw new Error('Niezamknięty cudzysłów w pliku CSV.');
  flush();
  const header = records.shift(); if (!header) throw new Error('Plik jest pusty.');
  return { header: header.cells, records };
}
const headerKey = (value: string) => value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/\s+/g, '_');
export function suggestCSVMapping(header: string[], format: CSVFormat): CSVMapping {
  const keys = header.map(headerKey);
  const mapping: CSVMapping = {};
  for (const [index, key] of keys.entries()) if (aliases[key] && mapping[aliases[key]] === undefined) mapping[aliases[key]] = index;
  const vendor: Partial<Record<keyof CSVProduct, string[]>> = format === 'woocommerce' ? {
    regular_price: ['cena', 'cena_regularna', 'regular_price'], stock_quantity: ['stan_magazynowy', 'stock'],
    image: ['obrazki', 'obrazy', 'images'], ean: ['gtin,_upc,_ean_lub_isbn', 'gtin,_upc,_ean,_or_isbn'],
  } : format === 'prestashop' ? {
    sku: ['reference', 'sku'], name: ['nazwa_pl', 'name', 'nazwa'],
    regular_price: ['cena_detaliczna_brutto', 'price_tax_included', 'price'],
    stock_quantity: ['stan_magazynowy', 'quantity'], description: ['opis_pelny_pl', 'description'],
    short_description: ['opis_krotki_pl', 'description_short'], ean: ['ean13', 'ean'], image: ['url_zdjecia', 'image_url'],
  } : {};
  for (const [field, candidates] of Object.entries(vendor)) {
    const index = candidates.map(key => keys.indexOf(key)).find(index => index >= 0);
    if (index !== undefined) mapping[field as keyof CSVProduct] = index;
  }
  return mapping;
}
export function parseProductCSV(source: string, format: CSVFormat = 'custom', mapping?: CSVMapping): { rows: CSVRow[]; errors: CSVResult[] } {
  const table = readCSVTable(source), header = table.header, records = table.records;
  const selected = mapping ?? suggestCSVMapping(header, format);
  const idIndex = header.map(headerKey).findIndex(key => (format === 'prestashop' ? ['id_product'] : ['identyfikator', 'id']).includes(key));
  if (selected.name === undefined || (selected.sku === undefined && (format === 'custom' || idIndex < 0))) throw new Error('Wybierz kolumny sku oraz nazwa (lub name).');
  const indices = Object.values(selected);
  if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= header.length) || new Set(indices).size !== indices.length) throw new Error('Każde pole musi wskazywać inną, istniejącą kolumnę.');
  const rows: CSVRow[] = [], errors: CSVResult[] = [], seen = new Map<string, number>();
  const identities = new Map<string, string>();
  const headerKeys = header.map(headerKey), primaryImageIndex = format === 'prestashop' ? headerKeys.indexOf('zdjecie_glowne') : -1;
  for (const record of records) {
    try {
      if (record.cells.length !== header.length) throw new Error('Liczba pól nie zgadza się z nagłówkiem.');
      const input: Record<string, string> = {};
      for (const [field, index] of Object.entries(selected)) input[field] = record.cells[index].trim();
      if (format !== 'custom') {
        if (!input.sku && idIndex >= 0 && record.cells[idIndex].trim()) input.sku = `${format}-${record.cells[idIndex].trim()}`;
        if (input.regular_price && /^\d+(?:[.,]\d+)?$/.test(input.regular_price)) input.regular_price = Number(input.regular_price.replace(',', '.')).toFixed(2);
      }
      const product = normalizeCSVProduct(input);
      const existing = seen.get(product.sku);
      if (existing !== undefined && format === 'prestashop') {
        const identity = idIndex >= 0 ? record.cells[idIndex].trim() : '';
        const variationIndex = headerKeys.findIndex(key => ['id_product_attribute', 'variation_id', 'id_combination'].includes(key));
        const sourceKey = JSON.stringify([identity, variationIndex >= 0 ? record.cells[variationIndex].trim() : '']);
        const priorProduct = rows[existing].product;
        const comparable = ({ image, images, ...fields }: CSVProduct) => JSON.stringify(fields);
        if (!identity || identities.get(product.sku) !== sourceKey || comparable(priorProduct) !== comparable(product)) {
          throw new Error(`Konflikt SKU z wierszem ${rows[existing].row}: różne produkty lub dane. Nie połączono rekordów.`);
        }
        const prior = rows[existing].product, merged = [...new Set([...prior.images, ...product.images])];
        const primary = primaryImageIndex >= 0 && /^(1|true|yes|tak)$/i.test(record.cells[primaryImageIndex]?.trim() || '');
        prior.images = primary && product.image ? [product.image, ...merged.filter(url => url !== product.image)] : merged;
        prior.image = prior.images[0] || ''; continue;
      }
      if (existing !== undefined) { errors.push({ row: record.row, sku: product.sku, status: 'skipped', message: 'Duplicate SKU in file.' }); continue; }
      const variationIndex = headerKeys.findIndex(key => ['id_product_attribute', 'variation_id', 'id_combination'].includes(key));
      identities.set(product.sku, JSON.stringify([idIndex >= 0 ? record.cells[idIndex].trim() : '', variationIndex >= 0 ? record.cells[variationIndex].trim() : '']));
      seen.set(product.sku, rows.length); rows.push({ row: record.row, product });
    } catch (error) { errors.push({ row: record.row, status: 'error', message: (error as Error).message }); }
  }
  if (!rows.length && !errors.length) throw new Error('Brak produktów pod nagłówkiem.');
  return { rows, errors };
}
const allowedTags = new Set(['p','br','strong','b','em','i','u','ul','ol','li','h1','h2','h3','h4','h5','h6','div','span','table','thead','tbody','tfoot','tr','th','td']);
function safeDescription(value: string) {
  if (!/<[a-z][^>]*>/i.test(value)) return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return value.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/&(?!(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);)/gi, '&amp;').replace(/<\s*(\/?)\s*([a-z0-9]+)\b[^>]*>/gi, (_whole, close: string, rawName: string) => { const name = rawName.toLowerCase(); if (!allowedTags.has(name)) return ''; if (name === 'br') return '<br>'; return close ? '</' + name + '>' : '<' + name + '>'; });
}
export function csvCatalogProduct(product: CSVProduct, id: string) {
  const urls = product.images?.length ? product.images : (product.image ? [product.image] : []);
  return { ...product, id, type: 'simple', status: 'draft', price: product.regular_price, sale_price: null, currency: 'PLN', manage_stock: product.stock_quantity !== null, stock_status: product.stock_quantity === 0 ? 'outofstock' : 'instock', description: safeDescription(product.description), short_description: safeDescription(product.short_description), images: urls.map(url => ({ url, alt: product.name })), categories: product.category ? [{ id: `csv-category-${id}`, name: product.category }] : [], attributes: [], parent_id: null };
}
