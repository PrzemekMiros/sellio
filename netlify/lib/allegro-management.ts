import { createHash } from 'node:crypto';
import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import { normalizeAllegroDescription } from '../../src/lib/allegro-description.ts';

export const contentVersion = (offer: any) => createHash('sha256').update(JSON.stringify([offer.images, offer.description])).digest('hex');
const fail = (message: string): never => { throw new AllegroError(message, 400); };
export async function activateAllegroOffer(service: AllegroOAuth, account: string, id: string) {
  const currentResponse = await service.api(account, `/sale/product-offers/${id}`);
  const current = await read(currentResponse);
  if (current.publication?.status !== 'INACTIVE') throw new AllegroError('Można wystawić tylko szkic oferty. Odśwież listę i sprawdź status.', 409);
  const response = await service.api(account, `/sale/product-offers/${id}`, { method: 'PATCH', body: JSON.stringify({ publication: { status: 'ACTIVE' } }) });
  if (response.status === 202) {
    const location = response.headers.get('location') || '';
    const match = location.match(new RegExp(`/sale/product-offers/${id}/operations/([a-zA-Z0-9-]+)$`));
    if (!match) throw new AllegroError('Allegro przyjęło publikację, ale nie podało identyfikatora operacji. Sprawdź status oferty przed ponowną próbą.', 502);
    return { pending: true, operation: match[1] };
  }
  await read(response);
  return { pending: false };
}
export function contentPatch(raw: any) {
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
    const query = new URLSearchParams({ limit: '50', offset: String(Math.floor(Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0)))) });
    const phrase = (url.searchParams.get('phrase') || '').trim().slice(0, 100);
    if (phrase) query.set(/^\d+$/.test(phrase) ? 'offer.id' : 'name', phrase);
    const status = url.searchParams.get('status') || '';
    if (['ACTIVE', 'INACTIVE', 'ENDED', 'ACTIVATING'].includes(status)) query.set('publication.status', status);
    const result = await read(await service.api(account, `/sale/offers?${query}`));
    if (url.searchParams.get('counts') === 'true') {
      const counts = await Promise.all(['ACTIVE', 'ENDED', 'ACTIVATING', 'INACTIVE'].map(async status => {
        try { const data = await read(await service.api(account, `/sale/offers?limit=1&publication.status=${status}`)); return [status, typeof data.totalCount === 'number' ? data.totalCount : null]; }
        catch { return [status, null]; }
      }));
      result.statusCounts = Object.fromEntries(counts);
    }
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
