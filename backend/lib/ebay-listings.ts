import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { EbayError } from './ebay-oauth.ts';
import { safeImage, sameBuyer } from './message-commerce-context.ts';
import type { ConversationProduct } from '../../src/lib/message-commerce-context.ts';

const pageSize = 200;
const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, removeNSPrefix: true,
  isArray: name => name === 'Item' || name === 'Errors' });
const invalid = () => new EbayError('eBay zwrócił nieprawidłową lub niekompletną listę aktywnych aukcji.');
const integer = (value: unknown) => typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : NaN;

export async function readConversationListing(fetcher: typeof fetch, apiHost: string, token: string, id: string, seller: string): Promise<ConversationProduct> {
  if (!/^\d{1,30}$/.test(id)) throw new EbayError('Nieprawidłowy identyfikator oferty.', 400);
  const response = await fetcher(`${apiHost}/ws/api.dll`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'text/xml; charset=utf-8', 'X-EBAY-API-IAF-TOKEN': token,
      'X-EBAY-API-CALL-NAME': 'GetItem', 'X-EBAY-API-SITEID': '0', 'X-EBAY-API-COMPATIBILITY-LEVEL': '1489' },
    body: `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><ItemID>${id}</ItemID></GetItemRequest>`,
  });
  const xml = await response.text();
  if (!response.ok || xml.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw invalid();
  const result = parser.parse(xml)?.GetItemResponse;
  const item = result?.Item?.[0];
  if (!['Success', 'Warning'].includes(result?.Ack) || item?.ItemID !== id || !sameBuyer(item?.Seller?.UserID, seller)) throw new EbayError('Oferta jest niedostępna na tym koncie.');
  return { id, name: typeof item.Title === 'string' ? item.Title : `Oferta ${id}`, sku: typeof item.SKU === 'string' ? item.SKU : '',
    imageUrl: safeImage(item.PictureDetails?.GalleryURL || (Array.isArray(item.PictureDetails?.PictureURL) ? item.PictureDetails.PictureURL[0] : item.PictureDetails?.PictureURL)),
    url: `https://${apiHost.includes('sandbox') ? 'www.sandbox.ebay.com' : 'www.ebay.com'}/itm/${id}` };
}

// Trading uses HTTP POST even for read-only calls. Never migrate or revise listings here.
export async function readActiveListings(fetcher: typeof fetch, apiHost: string, token: string, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % pageSize !== 0 || offset >= 25000) throw new EbayError('Nieprawidłowa strona aukcji eBay.', 400);
  let response: Response;
  try {
    response = await fetcher(`${apiHost}/ws/api.dll`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'text/xml; charset=utf-8', 'X-EBAY-API-IAF-TOKEN': token,
        'X-EBAY-API-CALL-NAME': 'GetMyeBaySelling', 'X-EBAY-API-SITEID': '0', 'X-EBAY-API-COMPATIBILITY-LEVEL': '1489' },
      body: `<?xml version="1.0" encoding="utf-8"?><GetMyeBaySellingRequest xmlns="urn:ebay:apis:eBLBaseComponents"><ActiveList><Include>true</Include><Pagination><EntriesPerPage>${pageSize}</EntriesPerPage><PageNumber>${offset / pageSize + 1}</PageNumber></Pagination></ActiveList><SoldList><Include>false</Include></SoldList><UnsoldList><Include>false</Include></UnsoldList><ScheduledList><Include>false</Include></ScheduledList><HideVariations>true</HideVariations></GetMyeBaySellingRequest>`,
    });
  } catch { throw new EbayError('eBay nie odpowiedział podczas pobierania aktywnych aukcji.'); }
  if ([401, 403].includes(response.status)) throw new EbayError('eBay odmówił dostępu do aukcji. Połącz konto ponownie w Integracjach.', 409);
  if (response.status === 429) throw new EbayError('Limit eBay. Spróbuj ponownie później.', 429);
  if (!response.ok) throw new EbayError('Nie udało się pobrać aktywnych aukcji eBay.');
  const xml = await response.text();
  if (xml.length > 8_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw invalid();
  const result = parser.parse(xml)?.GetMyeBaySellingResponse;
  if (!result || !['Success', 'Warning'].includes(result.Ack) || result.Errors?.length) {
    if (result?.Errors?.some((error: any) => ['931', '932', '16110', '21917053'].includes(error.ErrorCode))) {
      throw new EbayError('Zgoda eBay wygasła. Połącz konto ponownie w Integracjach.', 409);
    }
    throw new EbayError('eBay nie udostępnił kompletnej listy aktywnych aukcji. Spróbuj ponownie lub sprawdź połączenie w Integracjach.');
  }
  const active = result.ActiveList;
  const total = integer(active?.PaginationResult?.TotalNumberOfEntries);
  const pages = integer(active?.PaginationResult?.TotalNumberOfPages);
  const items = active?.ItemArray?.Item || [];
  if (!Number.isFinite(total) || !Number.isFinite(pages) || total > 25000 || pages !== Math.ceil(total / pageSize)
    || !Array.isArray(items) || items.length > pageSize || (offset < total && items.length === 0)) throw invalid();
  const offers = items.map((item: any) => {
    const price = item.SellingStatus?.CurrentPrice;
    const quantity = integer(item.QuantityAvailable);
    if (typeof item.ItemID !== 'string' || !/^\d+$/.test(item.ItemID) || !item.Title
      || !Number.isFinite(quantity) || typeof price?.['#text'] !== 'string' || !Number.isFinite(Number(price['#text']))
      || Number(price['#text']) < 0 || !/^[A-Z]{3}$/.test(price['@_currencyID'] || '')) throw invalid();
    return { id: `listing:${item.ItemID}`, listingId: item.ItemID, name: item.Title, sku: item.SKU || '',
      price: Number(price['#text']), currency: price['@_currencyID'], quantity, status: 'active' as const,
      description: '', remote: true, imageUrl: item.PictureDetails?.GalleryURL,
      startTime: item.ListingDetails?.StartTime, endTime: item.ListingDetails?.EndTime };
  });
  return { offers, total, nextOffset: offset + pageSize,
    warning: total === 25000 ? 'eBay udostępnia w tym widoku maksymalnie 25 000 aktywnych aukcji. Lista może być niepełna.' : undefined };
}
