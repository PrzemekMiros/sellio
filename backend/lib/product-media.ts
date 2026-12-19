import { randomUUID } from 'node:crypto';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export function imageExtension(bytes: Uint8Array, type: string): string | null {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  if (type === 'image/jpeg' && starts(255, 216, 255)) return 'jpg';
  if (type === 'image/png' && starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'png';
  const text = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (type === 'image/gif' && ['GIF87a', 'GIF89a'].includes(text(0, 6))) return 'gif';
  if (type === 'image/webp' && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Public product photos; uploads are authorized by the product route, never by the browser. */
export async function uploadProductImage(storeId: string, file: File) {
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES) throw new RangeError('Zdjęcie musi mieć rozmiar od 1 bajta do 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = imageExtension(bytes, file.type);
  if (!extension) throw new RangeError('Wybierz prawidłowy plik JPG, PNG, WebP lub GIF.');
  const base = (process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !secret) throw new Error('Brakuje konfiguracji magazynu zdjęć Sellnexo.');
  const id = randomUUID();
  const path = `product-media/${encodeURIComponent(storeId)}/${id}.${extension}`;
  const headers: Record<string, string> = { apikey: secret, 'Content-Type': file.type, 'Cache-Control': 'max-age=31536000' };
  if (!secret.startsWith('sb_secret_')) headers.Authorization = `Bearer ${secret}`;
  const response = await fetch(`${base}/storage/v1/object/${path}`, {
    method: 'POST', headers, body: bytes, redirect: 'error', signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('Nie udało się zapisać zdjęcia w magazynie Sellnexo. Sprawdź konfigurację magazynu product-media.');
  return { id, url: `${base}/storage/v1/object/public/${path}`, alt: file.name.slice(0, 500), uploaded: true };
}
