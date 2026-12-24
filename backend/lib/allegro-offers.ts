import { createHash } from 'node:crypto';
import { publicationIssues, type AllegroDraft } from '../../src/lib/allegro-drafts.ts';
import { AllegroError, AllegroOAuth } from './allegro-oauth.ts';
import { parameterPayload } from '../../src/lib/allegro-parameters.ts';
import { normalizeAllegroText } from '../../src/lib/allegro-description.ts';
import { productTemplatePrice, formatTemplatePrice } from '../../src/lib/template-price.ts';

type AllegroApiError = { code?: string; message?: string; userMessage?: string; path?: string };

function plainText(value: string) {
  return value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();
}
function html(value: string) {
  return normalizeAllegroText(value);
}
function condition(value: string) { return value === 'used' ? 'Używany' : value === 'refurbished' ? 'Odnowiony' : 'Nowy'; }

function offerContent(draft: AllegroDraft) {
  if (!draft.offerTemplate) return { images: draft.images, description: { sections: [{ items: [{ type: 'TEXT', content: html(draft.description) }] }] } };
  const sections: Array<{ items: Array<{ type: string; content?: string; url?: string }> }> = [];
  const images = [...draft.images];
  let half = false;
  const parameters = (draft.parameters || []).filter(item => item.values?.length);
  const values: Record<string, string> = {
    name: draft.title, price: formatTemplatePrice(draft.price), sku: draft.sku || '',
    manufacturer: draft.manufacturer || parameters.find(item => /^(Producent|Marka)$/i.test(item.name))?.values?.join(', ') || '',
    parameters: parameters.map(item => `${item.name}: ${item.values!.join(', ')}`).join('\n'),
  };
  const tags: Record<string, string> = { nazwa: draft.title, nazwa_oferty: draft.title, opis: plainText(draft.description), cena: values.price, producent: values.manufacturer, cechy_lista: values.parameters, ean: draft.ean, sku: draft.sku || '' };
  for (const index of [1, 2, 3, 4]) tags[`opis_dodatkowy_${index}`] = draft.additionalDescriptions?.[`opis_dodatkowy_${index}`] || '';
  tags.opis = draft.description;
  tags.opis_krotki = draft.shortDescription || '';
  const substitute = (value: string) => value.replace(/\[([a-z_0-9]+)\]/g, (match, key) => tags[key] ?? match);
  for (const section of draft.offerTemplate.sections) {
    const items: Array<{ type: string; content?: string; url?: string }> = [];
    if (section.type === 'image') {
      const imageIndex = section.imageSource.startsWith('image_') ? Number(section.imageSource.slice(6)) - 1 : 0;
      const urls = section.imageSource === 'url' ? [section.imageUrl] : section.imageSource === 'gallery' ? draft.images : draft.images.slice(imageIndex, imageIndex + 1);
      for (const url of urls.filter(Boolean)) {
        if (!images.includes(url)) images.push(url);
        items.push({ type: 'IMAGE', url });
      }
    } else {
      const labels: Record<string, string> = { name: 'Produkt', price: 'Cena', sku: 'SKU', manufacturer: 'Producent', parameters: 'Parametry' };
      const content = section.type === 'product' ? section.fields.filter(field => values[field]).map(field => `${labels[field]}: ${values[field]}`).join('\n') : section.content;
      const rendered = html([substitute(section.heading), substitute(content)].filter(Boolean).join('\n'));
      if (rendered) items.push({ type: 'TEXT', content: rendered });
    }
    for (const item of items) {
      const previous = sections[sections.length - 1];
      if (section.width === 'half' && half && !(item.type === 'TEXT' && previous.items[0].type === 'TEXT')) { previous.items.push(item); half = false; }
      else { sections.push({ items: [item] }); half = section.width === 'half'; }
    }
  }
  if (!sections.length) throw new AllegroError('Wybrany szablon nie zawiera treści dla tej oferty. Uzupełnij szablon lub wybierz inny.', 400);
  if (images.length > 16) throw new AllegroError('Zdjęcia produktu i szablonu przekraczają limit 16 zdjęć.', 400);
  return { images, description: { sections } };
}

/** Builds the same template content for an already published offer resolved to a catalog product. */
export function offerContentForProduct(template: AllegroDraft['offerTemplate'], source: Record<string, any>) {
  if (!template) return offerContent({
    productId: String(source.id || ''), title: String(source.name || source.title || ''), price: productTemplatePrice(source), quantity: source.stock_quantity == null ? null : Number(source.stock_quantity),
    categoryId: '', ean: String(source.ean || source.global_unique_id || ''), description: [source.short_description, source.description].filter(value => typeof value === 'string' && value.trim()).join('\n'), images: Array.isArray(source.images) ? source.images.map((image: any) => typeof image === 'string' ? image : image?.src || image?.url).filter(Boolean) : [],
    condition: '', shippingRatesId: '', returnPolicyId: '', warrantyId: '', handlingTime: '', offerTemplate: null,
  });
  const attributes = Array.isArray(source.attributes) ? source.attributes.map((item: any) => ({ id: '', name: String(item?.name || 'Parametr'), product: false, values: Array.isArray(item?.options) ? item.options.map(String) : [String(item?.value || '')] })).filter(item => item.values.some(Boolean)) : [];
  return offerContent({
    productId: String(source.id || ''), title: String(source.name || source.title || ''), price: productTemplatePrice(source), quantity: source.stock_quantity == null ? null : Number(source.stock_quantity),
    categoryId: '', ean: String(source.ean || source.global_unique_id || ''), description: String(source.description || ''),
    additionalDescriptions: Object.fromEntries([1, 2, 3, 4].map(index => [`opis_dodatkowy_${index}`, String(source[`description_additional_${index}`] || '')])),
    shortDescription: String(source.short_description || ''),
    images: Array.isArray(source.images) ? source.images.map((image: any) => typeof image === 'string' ? image : image?.src || image?.url).filter((value: unknown): value is string => typeof value === 'string' && /^https:\/\//i.test(value)).slice(0, 16) : [],
    condition: '', shippingRatesId: '', returnPolicyId: '', warrantyId: '', handlingTime: '', sku: String(source.sku || ''), parameters: attributes, offerTemplate: template,
  });
}

export function offerPayload(draft: AllegroDraft, ownerId: string, storeId: string) {
  const missing = publicationIssues(draft);
  if (missing.length) throw new AllegroError(`Uzupełnij przed publikacją: ${missing.join(', ')}.`, 400);
  const product: Record<string, unknown> = draft.allegroProductId ? { id: draft.allegroProductId } : draft.ean
    ? { id: draft.ean, idType: 'GTIN', category: { id: draft.categoryId } }
    : { name: draft.title, category: { id: draft.categoryId }, images: draft.images };
  const parameters = draft.parameters || [];
  const productParameters: Array<ReturnType<typeof parameterPayload> | { name: string; values: string[] }> = parameters.filter(item => item.product
    && !(draft.manufacturer && item.name.trim().toLocaleLowerCase('pl') === 'producent')
    && !(draft.manufacturerCode && (item.id === '224017' || item.name.trim().toLocaleLowerCase('pl') === 'kod producenta'))).map(parameterPayload);
  if (draft.manufacturer) productParameters.push({ name: 'Producent', values: [draft.manufacturer] });
  if (draft.manufacturerCode) productParameters.push({ name: 'Kod producenta', values: [draft.manufacturerCode] });
  if (productParameters.length) product.parameters = productParameters;
  const offerParameters = parameters.filter(item => !item.product);
  return {
    name: draft.title,
    parameters: [...offerParameters.map(parameterPayload), ...(offerParameters.some(item => item.id === '11323' || item.name === 'Stan') ? [] : [{ name: 'Stan', values: [condition(draft.condition)] }])],
    productSet: [{ product, quantity: { value: 1 },
      ...(draft.safetyInformation?.trim() ? { safetyInformation: { type: 'TEXT', description: draft.safetyInformation.trim() } } : {}),
      ...(draft.responsiblePersonId ? { responsiblePerson: { id: draft.responsiblePersonId } } : {}),
      ...(draft.responsibleProducerName?.trim() ? { responsibleProducer: { type: 'NAME', name: draft.responsibleProducerName.trim() } } : {}),
    }],
    ...offerContent(draft),
    sellingMode: { format: 'BUY_NOW', price: { amount: Number(draft.price).toFixed(2), currency: 'PLN' } },
    stock: { available: draft.quantity, unit: 'UNIT' },
    delivery: { handlingTime: draft.handlingTime, shippingRates: { id: draft.shippingRatesId } },
    afterSalesServices: { returnPolicy: { id: draft.returnPolicyId }, impliedWarranty: { id: draft.warrantyId } },
    publication: { status: 'ACTIVE' },
    external: { id: draft.sku || createHash('sha256').update(`${ownerId}:${storeId}:${draft.productId}`).digest('hex').slice(0, 32) }
  };
}

export async function publishOffer(service: AllegroOAuth, userId: string, storeId: string, draft: AllegroDraft) {
  const response = await service.api(userId, '/sale/product-offers', { method: 'POST', body: JSON.stringify(offerPayload(draft, userId, storeId)) });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const errors: AllegroApiError[] = Array.isArray(data?.errors) ? data.errors : [];
    const details = errors.slice(0, 5).map(item => item.userMessage || item.message || item.code).filter(Boolean).join(' ');
    throw new AllegroError(details || `Allegro odrzuciło ofertę (HTTP ${response.status}).`, response.status === 400 || response.status === 422 ? 400 : response.status === 403 ? 403 : 502, 'profile_rejected', response.status);
  }
  if (!data || typeof data.id !== 'string') throw new AllegroError('Allegro utworzyło ofertę, ale zwróciło nieprawidłową odpowiedź. Sprawdź konto przed ponowieniem.', 502);
  const operation = (response.headers.get('location') || '').match(/\/operations\/([a-zA-Z0-9-]+)$/)?.[1];
  const pending = response.status === 202 || data.publication?.status === 'ACTIVATING';
  return { offerId: data.id, pending, operation, status: pending ? 'ACTIVATING' : typeof data.publication?.status === 'string' ? data.publication.status : 'PROCESSING', createdAt: new Date().toISOString() };
}
