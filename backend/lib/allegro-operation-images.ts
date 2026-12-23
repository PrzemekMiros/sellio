import { AllegroError } from './allegro-oauth.ts';

export class OfferImageError extends AllegroError {}

export function isAllegroImage(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (url.hostname === 'allegroimg.com' || url.hostname.endsWith('.allegroimg.com'));
  } catch { return false; }
}

// Only rewrite image fields, including productSet images and description IMAGE items.
// Text, links and the private original input remain unchanged.
export async function prepareOperationImages(body: any, resolve: (source: string) => Promise<string>): Promise<any> {
  const image = async (value: any) => {
    const source = typeof value === 'string' ? value : value?.url;
    if (typeof source !== 'string') throw new OfferImageError('Invalid image URL', 422);
    let url: URL;
    try { url = new URL(source); } catch { throw new OfferImageError('Invalid image URL', 422); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new OfferImageError('Invalid image URL', 422);
    const location = isAllegroImage(source) ? source : await resolve(source);
    if (!isAllegroImage(location)) throw new AllegroError('Invalid uploaded image URL', 502);
    return typeof value === 'string' ? location : { ...value, url: location };
  };
  const visit = async (value: any): Promise<any> => {
    if (Array.isArray(value)) {
      const result = [];
      for (const item of value) result.push(await visit(item));
      return result;
    }
    if (!value || typeof value !== 'object') return value;
    if (value.type === 'IMAGE') return image(value);
    const result: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'images' && Array.isArray(item)) {
        result[key] = [];
        for (const entry of item) result[key].push(await image(entry));
      } else result[key] = await visit(item);
    }
    return result;
  };
  return visit(body);
}
