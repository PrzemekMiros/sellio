import { createHash } from 'node:crypto';
import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import { offerReadCaches } from './allegro-offer-cache.ts';
import { normalizeAllegroDescription } from '../../src/lib/allegro-description.ts';

export const contentVersion = (offer: any) => createHash('sha256').update(JSON.stringify([offer.images, offer.description, offer.productSet, offer.name, offer.sellingMode, offer.parameters])).digest('hex');
const fail = (message: string): never => { throw new AllegroError(message, 400); };
export async function removeAllegroOffer(service: AllegroOAuth, account: string, id: string, action: 'end' | 'delete-draft') {
  const current = await read(await service.api(account, `/sale/product-offers/${id}`));
  if (action === 'end' && current.publication?.status === 'ENDED') return { pending: false };
  const expected = action === 'end' ? 'ACTIVE' : 'INACTIVE';
  if (current.publication?.status !== expected) throw new AllegroError('Status oferty zmienił się. Odśwież listę przed wykonaniem operacji.', 409);
  if (action === 'delete-draft' && current.publication?.startedAt) throw new AllegroError('Nie można usunąć wcześniej wystawionej oferty.', 409);
  const response = await service.api(account, action === 'end' ? `/sale/product-offers/${id}` : `/sale/offers/${id}`, action === 'end'
    ? { method: 'PATCH', body: JSON.stringify({ publication: { status: 'ENDED' } }) }
    : { method: 'DELETE' });
  if (response.status === 202) return { pending: true };
  if (response.status !== 204) await read(response);
  return { pending: false };
}
export async function activateAllegroOffer(service: AllegroOAuth, account: string, id: string, loadDescription: (offer: { external?: { id?: string } }) => Promise<string | { description: any; images?: string[] }>, expectedStatus: 'INACTIVE' | 'ENDED' = 'INACTIVE', dispatch?: (body: any, current: any) => Promise<any>) {
  const currentResponse = await service.api(account, `/sale/product-offers/${id}`);
  const current = await read(currentResponse);
  if (current.publication?.status !== expectedStatus) throw new AllegroError(expectedStatus === 'ENDED' ? 'Można wystawić ponownie tylko zakończoną ofertę. Odśwież listę i sprawdź status.' : 'Można wystawić tylko szkic oferty. Odśwież listę i sprawdź status.', 409);
  const loadedContent = await loadDescription(current);
  const savedDescription = typeof loadedContent === 'string' ? loadedContent : loadedContent.description;
  let description;
  try { description = typeof savedDescription === 'string' ? normalizeAllegroDescription({ sections: [{ items: [{ type: 'TEXT', content: savedDescription }] }] }) : normalizeAllegroDescription(savedDescription); }
  catch (error) { throw new AllegroError(`Popraw opis produktu w Sellnexo przed wystawieniem: ${(error as Error).message}`, 400); }
  // Send the latest saved description together with activation, so Allegro never validates the stale draft text.
  const body = { ...(typeof loadedContent === 'string' ? {} : loadedContent.images?.length ? { images: loadedContent.images } : {}), description, publication: { status: 'ACTIVE' } };
  if (dispatch) return dispatch(body, current);
  const response = await service.api(account, `/sale/product-offers/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  if (response.status === 202) {
    const location = response.headers.get('location') || '';
    const match = location.match(new RegExp(`/sale/product-offers/${id}/operations/([a-zA-Z0-9-]+)$`));
    if (!match) throw new AllegroError('Allegro przyjęło publikację, ale nie podało identyfikatora operacji. Sprawdź status oferty przed ponowną próbą.', 502);
    return { pending: true, operation: match[1] };
  }
  await read(response);
  return { pending: false };
}
export async function relistAllegroOffer(service: AllegroOAuth, account: string, id: string, loadDescription: (offer: { external?: { id?: string } }) => Promise<string | { description: any; images?: string[] }>) {
  return activateAllegroOffer(service, account, id, loadDescription, 'ENDED');
}
export async function repairAllegroOffer(service: AllegroOAuth, account: string, id: string, raw: any) {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).some(key => !['manufacturerPart', 'responsibleProducerName', 'safetyInformation', 'productId', 'productCategoryId', 'version'].includes(key))) fail('Nieprawidłowe pola poprawy szkicu.');
  for (const [key, max] of [['manufacturerPart', 200], ['responsibleProducerName', 50], ['safetyInformation', 5000], ['productId', 100], ['productCategoryId', 30]] as const) {
    if (typeof raw[key] !== 'string' || raw[key].length > max) fail(`Nieprawidłowa wartość pola ${key}.`);
  }
  const current = await read(await service.api(account, `/sale/product-offers/${id}`));
  if (current.publication?.status !== 'INACTIVE') throw new AllegroError('Można poprawiać tylko szkic oferty. Odśwież listę i sprawdź status.', 409);
  if (raw.version !== contentVersion(current)) throw new AllegroError('Oferta zmieniła się od czasu otwarcia edytora. Otwórz ją ponownie przed zapisem.', 409);
  const sets = current.productSet;
  if (!Array.isArray(sets) || sets.length !== 1 || !sets[0]?.product) throw new AllegroError('Ta oferta nie ma obsługiwanego produktu. Otwórz ją w Sales Center Allegro.', 400);
  // Allegro returns additional/read-only fields on productSet and product. Rebuild
  // the PATCH body from writable fields so those response-only properties are
  // never sent back to the API.
  const sourceSet = sets[0];
  const sourceProduct = sourceSet.product;
  const { loadAllegroParameters } = await import('./allegro-catalog.ts');
  const categoryId = String(current.category?.id || '');
  const definitions = await loadAllegroParameters(service, account, categoryId);
  const manufacturerPart = definitions.parameters.find(item => item.name.trim().toLocaleLowerCase('pl') === 'producent części');
  if (!manufacturerPart) throw new AllegroError('Allegro nie zwraca parametru „Producent części” dla kategorii tej oferty. Sprawdź kategorię i produkt w Sales Center.', 422);
  if (!raw.manufacturerPart.trim()) throw new AllegroError('Uzupełnij parametr „Producent części”.', 400);
  if (!raw.responsibleProducerName.trim()) throw new AllegroError('Podaj producenta odpowiedzialnego zgodnie z danymi GPSR zapisanymi na koncie Allegro.', 400);
  if (!raw.safetyInformation.trim()) throw new AllegroError('Uzupełnij informację o bezpieczeństwie produktu.', 400);
  if (!raw.productId.trim()) throw new AllegroError('Wybierz produkt z katalogu Allegro i połącz go z ofertą.', 400);
  if (raw.productCategoryId !== categoryId) throw new AllegroError('Wybrany produkt jest z innej kategorii. Wybierz produkt zgodny z kategorią oferty.', 422);
  const parameters = Array.isArray(sourceProduct.parameters) ? sourceProduct.parameters.map((item: any) => ({
    ...(item.id ? { id: item.id } : {}),
    ...(Array.isArray(item.values) ? { values: item.values } : {}),
    ...(Array.isArray(item.valuesIds) ? { valuesIds: item.valuesIds } : {}),
  })) : [];
  const index = parameters.findIndex((item: any) => item.id === manufacturerPart.id || item.name?.trim().toLocaleLowerCase('pl') === 'producent części');
  const manufacturerValue = raw.manufacturerPart.trim();
  let requiredParameter: any = { id: manufacturerPart.id, values: [manufacturerValue] };
  if (manufacturerPart.type === 'dictionary') {
    const option = manufacturerPart.dictionary?.find((item: any) => item.id === manufacturerValue || item.value.trim().toLocaleLowerCase('pl') === manufacturerValue.toLocaleLowerCase('pl'));
    if (option) requiredParameter = { id: manufacturerPart.id, valuesIds: [option.id] };
    else if (!manufacturerPart.options?.customValuesEnabled) throw new AllegroError('Wybierz producenta z wartości dostępnych dla tej kategorii.', 400);
  }
  if (index >= 0) parameters[index] = requiredParameter; else parameters.push(requiredParameter);
  const product: Record<string, unknown> = {
    id: raw.productId.trim(),
    ...(sourceProduct.idType ? { idType: sourceProduct.idType } : {}),
    parameters,
  };
  const set: Record<string, unknown> = {
    product,
    ...(sourceSet.quantity ? { quantity: sourceSet.quantity } : {}),
    responsibleProducer: { type: 'NAME', name: raw.responsibleProducerName.trim() },
    safetyInformation: { type: 'TEXT', description: raw.safetyInformation.trim() },
  };
  const response = await service.api(account, `/sale/product-offers/${id}`, { method: 'PATCH', body: JSON.stringify({ productSet: [set] }) });
  if (response.status === 202) {
    const location = response.headers.get('location') || '';
    const match = location.match(new RegExp(`/sale/product-offers/${id}/operations/([a-zA-Z0-9-]+)$`));
    if (!match) throw new AllegroError('Allegro przyjęło zmiany, ale nie podało identyfikatora operacji. Sprawdź ofertę przed kolejnym zapisem.', 502);
    return { pending: true, operation: match[1] };
  }
  await read(response);
  return { pending: false };
}
export function contentPatch(raw: any) {
  if (raw?.operationPatch) {
    if (Object.keys(raw).some(key => !['operationPatch', 'version'].includes(key))) fail('Nieprawidłowe pola aktualizacji.');
    const patch = raw.operationPatch;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length || Object.keys(patch).some(key => !['name', 'sellingMode', 'parameters', 'description', 'images'].includes(key))) fail('Nieprawidłowa operacja.');
    const result: Record<string, any> = {};
    if ('name' in patch) {
      if (typeof patch.name !== 'string' || patch.name.trim().length < 12 || patch.name.trim().length > 75) fail('Tytuł musi mieć od 12 do 75 znaków.');
      result.name = patch.name.trim();
    }
    if ('sellingMode' in patch) {
      const price = patch.sellingMode?.price;
      if (!price || !/^\d+(\.\d{1,2})?$/.test(String(price.amount)) || Number(price.amount) <= 0 || price.currency !== 'PLN') fail('Podaj poprawną cenę w PLN.');
      result.sellingMode = { price: { amount: Number(price.amount).toFixed(2), currency: 'PLN' } };
    }
    if ('parameters' in patch) {
      if (!Array.isArray(patch.parameters) || !patch.parameters.length || patch.parameters.length > 100) fail('Podaj parametry Allegro.');
      result.parameters = patch.parameters.map((item: any) => {
        if (!item || typeof item.id !== 'string' || !/^\d+$/.test(item.id)) fail('Parametr wymaga identyfikatora Allegro.');
        const key = Array.isArray(item.valuesIds) ? 'valuesIds' : 'values';
        if (!Array.isArray(item[key]) || !item[key].length || item[key].some((value: unknown) => typeof value !== 'string' || !value.trim())) fail('Parametr wymaga wartości.');
        return { id: item.id, [key]: item[key] };
      });
    }
    if ('description' in patch || 'images' in patch) Object.assign(result, contentPatch({ description: patch.description, images: patch.images }));
    return result;
  }
  if (!raw || typeof raw !== 'object' || Object.keys(raw).some(key => !['images', 'description', 'version'].includes(key))) fail('Nieprawidłowe pola aktualizacji.');
  const images = raw.images;
  if (!Array.isArray(images) || images.length < 1 || images.length > 16 || new Set(images).size !== images.length) fail('Dodaj od 1 do 16 różnych zdjęć.');
  for (const url of images) {
    try { const parsed = new URL(url); if (typeof url !== 'string' || url.length > 2048 || parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error(); }
    catch { fail('Zdjęcia muszą mieć poprawne adresy HTTPS.'); }
  }
  let normalized;
  try { normalized = normalizeAllegroDescription(raw.description); } catch (error) { fail((error as Error).message); }
  const sections = normalized!.sections;
  if (!Array.isArray(sections) || !sections.length || sections.length > 100 || JSON.stringify(raw.description).length > 40000) fail('Opis jest pusty lub zbyt długi.');
  const description = { sections: sections.map((section: any) => {
    if (!Array.isArray(section?.items) || !section.items.length || section.items.length > 2) fail('Sekcja musi zawierać 1–2 elementy.');
    return { items: section.items.map((item: any) => {
      if (item?.type === 'IMAGE' && images.includes(item.url)) return { type: 'IMAGE', url: item.url };
      if (item?.type === 'TEXT' && typeof item.content === 'string' && item.content.trim()) {
        if (/<[^>]*>/g.test(item.content.replace(/<\/?(?:h1|h2|p|b|ul|ol|li)>/gi, ''))) fail('Opis obsługuje tylko HTML: h1, h2, p, b, ul, ol, li, bez atrybutów.');
        return { type: 'TEXT', content: item.content };
      }
      return fail('Sprawdź treść opisu i zdjęcia użyte w sekcjach.');
    }) };
  }) };
  return { images, description };
}
async function read(response: Response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new AllegroError(data?.errors?.map((e: any) => e.userMessage || e.message).filter(Boolean).join(' ') || `Błąd Allegro (HTTP ${response.status}).`, [400, 403, 404, 422].includes(response.status) ? response.status : 502);
  if (!data) throw new AllegroError('Nieprawidłowa odpowiedź Allegro.', 502);
  return data;
}
export async function manageOffers(service: AllegroOAuth, account: string, request: Request, id?: string, operation?: string) {
  const url = new URL(request.url);
  if (!id) {
    const requestedLimit = Number(url.searchParams.get('limit')) || 50;
    const limit = Math.min(100, Math.max(1, Math.floor(requestedLimit)));
    const query = new URLSearchParams({ limit: String(limit), offset: String(Math.floor(Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0)))) });
    const phrase = (url.searchParams.get('phrase') || '').trim().slice(0, 100);
    const signatures = url.searchParams.getAll('external.id').map(value => value.trim()).filter(value => value && value.length <= 100).slice(0, 100);
    for (const signature of signatures) query.append('external.id', signature);
    const status = url.searchParams.get('status') || '';
    if (status === 'ERROR') {
      const errored = await listOffersWithValidationErrors(service, account);
      const phraseLower = phrase.toLocaleLowerCase('pl');
      const matches = errored.filter((offer: any) => !phrase || `${offer.name || ''} ${offer.id || ''} ${offer.external?.id || ''}`.toLocaleLowerCase('pl').includes(phraseLower));
      const offset = Math.floor(Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0)));
      const result: any = { offers: matches.slice(offset, offset + limit), totalCount: matches.length };
      if (url.searchParams.get('counts') === 'true') result.statusCounts = await getOfferStatusCounts(service, account, errored.length);
      return result;
    }
    if (['ACTIVE', 'INACTIVE', 'ENDED', 'ACTIVATING'].includes(status)) query.set('publication.status', status);
    const result = await readOfferPage(service, account, query, phrase);
    if (url.searchParams.get('counts') === 'true') result.statusCounts = await getOfferStatusCounts(service, account);
    return result;
  }
  const path = `/sale/product-offers/${id}`;
  if (operation) {
    const response = await service.api(account, `${path}/operations/${operation}`, { redirect: 'manual' });
    if (response.status === 303) return { pending: false };
    const data = await read(response);
    return { pending: response.status === 202, data };
  }
  const current = await read(await service.api(account, path));
  if (request.method === 'GET') return { ...current, version: contentVersion(current) };
  const raw = await request.text();
  if (raw.length > 100000) fail('Zbyt duża aktualizacja.');
  let body: any;
  try { body = JSON.parse(raw); } catch { fail('Nieprawidłowe dane JSON.'); }
  const patch = contentPatch(body);
  if (body.version !== contentVersion(current)) throw new AllegroError('Opis lub zdjęcia zmieniły się na Allegro. Otwórz ofertę ponownie przed zapisem.', 409);
  const response = await service.api(account, path, { method: 'PATCH', body: JSON.stringify(patch) });
  if (response.status === 202) {
    const location = response.headers.get('location') || '';
    const match = location.match(new RegExp(`/sale/product-offers/${id}/operations/([a-zA-Z0-9-]+)$`));
    if (!match) throw new AllegroError('Allegro przyjęło zmianę, ale nie podało identyfikatora operacji. Sprawdź ofertę przed kolejnym zapisem.', 502);
    return { pending: true, operation: match[1] };
  }
  await read(response);
  return { pending: false };
}

const validationErrorCache = new Map<string, { expiresAt: number; offers: any[] }>();
export const invalidateOfferValidationCache = (account: string) => validationErrorCache.delete(account);
export async function listOffersWithValidationErrors(service: AllegroOAuth, account: string): Promise<any[]> {
  const cached = validationErrorCache.get(account);
  if (cached && cached.expiresAt > Date.now()) return cached.offers;
  const candidates: any[] = [];
  for (let offset = 0; offset < 100000; offset += 100) {
    const page = await read(await service.api(account, `/sale/offers?limit=100&offset=${offset}&publication.status=INACTIVE`));
    candidates.push(...(Array.isArray(page.offers) ? page.offers : []));
    if (!page.offers?.length || candidates.length >= (page.totalCount || 0)) break;
  }
  const errored: any[] = [];
  for (let i = 0; i < candidates.length; i += 5) {
    const batch = await Promise.all(candidates.slice(i, i + 5).map(async offer => {
      try {
        const detail = await read(await service.api(account, `/sale/product-offers/${encodeURIComponent(String(offer.id))}`));
        return Array.isArray(detail.validation?.errors) && detail.validation.errors.length ? { ...offer, validation: detail.validation } : null;
      } catch { return null; }
    }));
    errored.push(...batch.filter(Boolean));
  }
  validationErrorCache.set(account, { expiresAt: Date.now() + 30_000, offers: errored });
  return errored;
}

const statusCountCaches = offerReadCaches<Record<string, number | null>>();
async function getOfferStatusCounts(service: AllegroOAuth, account: string, errorCount?: number) {
  const counts = await statusCountCaches(service).get(account, async () => {
    const values = await Promise.all(['ACTIVE', 'ENDED', 'ACTIVATING', 'INACTIVE'].map(async status => {
      const data = await read(await service.api(account, `/sale/offers?limit=1&publication.status=${status}`));
      return [status, typeof data.totalCount === 'number' ? data.totalCount : null];
    }));
    return Object.fromEntries(values);
  }).catch(() => ({ ACTIVE: null, ENDED: null, ACTIVATING: null, INACTIVE: null }));
  return { ...counts, ERROR: errorCount ?? await listOffersWithValidationErrors(service, account).then(offers => offers.length).catch(() => null) };
}

const signatureTailCaches = offerReadCaches<any[]>();

/** Name/ID results first, then SKU-only results. Apply offset/limit to this union. */
export async function readOfferPage(service: AllegroOAuth, account: string, query: URLSearchParams, phrase = ''): Promise<any> {
  if (!phrase) return read(await service.api(account, `/sale/offers?${query}`));
  const byName = new URLSearchParams(query);
  let nameAllowed = true;
  if (/^\d+$/.test(phrase)) {
    const allowed = byName.getAll('offer.id');
    nameAllowed = !allowed.length || allowed.includes(phrase);
    byName.set('offer.id', phrase);
  } else byName.set('name', phrase);
  const bySignature = new URLSearchParams(query);
  bySignature.delete('name');
  const signatures = bySignature.getAll('external.id');
  // Respect an explicit signature filter rather than replacing it with a different one.
  const signatureAllowed = !signatures.length || signatures.includes(phrase);
  bySignature.set('external.id', phrase);
  const signatureKey = new URLSearchParams(bySignature);
  signatureKey.delete('offset'); signatureKey.delete('limit'); signatureKey.sort();
  const nameKey = new URLSearchParams(byName);
  nameKey.delete('offset'); nameKey.delete('limit'); nameKey.sort();
  const [named, tail] = await Promise.all([
    nameAllowed ? service.api(account, `/sale/offers?${byName}`).then(read) : Promise.resolve({ offers: [], totalCount: 0 }),
    signatureAllowed ? signatureTailCaches(service).get(JSON.stringify([account, nameAllowed, nameKey.toString(), signatureKey.toString()]), async () => {
      // Scan only exact SKU matches, never the entire name result set. Ask Allegro
      // which of their IDs also match the name instead of approximating its search locally.
      const signed = new Map<string, any>();
      for (let offset = 0; ; offset += 100) {
        const pageQuery = new URLSearchParams(bySignature);
        pageQuery.set('offset', String(offset)); pageQuery.set('limit', '100');
        const page = await read(await service.api(account, `/sale/offers?${pageQuery}`));
        for (const offer of page.offers || []) signed.set(String(offer.id), offer);
        if (!page.offers?.length || offset + page.offers.length >= page.totalCount) break;
        if (offset + 100 >= 100000) throw new AllegroError('Zbyt wiele ofert z tą sygnaturą. Zawęź wyszukiwanie.', 422);
      }
      if (!nameAllowed) return [...signed.values()];
      if (/^\d+$/.test(phrase)) { signed.delete(phrase); return [...signed.values()]; }
      const ids = [...signed.keys()];
      for (let start = 0; start < ids.length; start += 100) {
        const intersection = new URLSearchParams(byName);
        intersection.delete('offer.id');
        intersection.set('offset', '0'); intersection.set('limit', '100');
        for (const id of ids.slice(start, start + 100)) intersection.append('offer.id', id);
        const page = await read(await service.api(account, `/sale/offers?${intersection}`));
        for (const offer of page.offers || []) signed.delete(String(offer.id));
      }
      return [...signed.values()];
    }) : Promise.resolve([]),
  ]);
  const offset = Number(query.get('offset') || 0), limit = Number(query.get('limit') || 50);
  const tailOffset = Math.max(0, offset - named.totalCount);
  return { ...named, offers: [...named.offers, ...tail.slice(tailOffset)].slice(0, limit), totalCount: named.totalCount + tail.length };
}
