export const MAX_MESSAGE_FILES = 5;
export const MAX_MESSAGE_FILE_BYTES = 2 * 1024 * 1024;
export function messageFileType(file: Pick<File, 'name' | 'type'>, allowPdf = false): string | null {
  const expected = /\.jpe?g$/i.test(file.name) ? 'image/jpeg' : /\.png$/i.test(file.name) ? 'image/png' : allowPdf && /\.pdf$/i.test(file.name) ? 'application/pdf' : null;
  const type = file.type.toLowerCase();
  if (!expected) return null;
  if (!type || type === 'application/octet-stream') return expected;
  if (expected === 'image/jpeg' && ['image/jpeg', 'image/jpg', 'image/pjpeg'].includes(type)) return expected;
  return type === expected ? expected : null;
}
export function messageFileError(files: Pick<File, 'name' | 'size' | 'type'>[], allowPdf = false): string | null {
  if (files.length > MAX_MESSAGE_FILES) return 'Możesz dodać maksymalnie 5 załączników.';
  for (const file of files) {
    if (!messageFileType(file, allowPdf)) return allowPdf ? 'Wybierz plik JPG, PNG lub PDF.' : 'Wybierz zdjęcia w formacie JPG lub PNG.';
    if (!file.size || file.size > MAX_MESSAGE_FILE_BYTES) return 'Każdy załącznik musi mieć rozmiar od 1 bajta do 2 MB.';
  }
  return null;
}

export function messageRequest(input: Record<string, string>, files: File[] = []): RequestInit {
  if (!files.length) return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) };
  const body = new FormData();
  for (const [key, value] of Object.entries(input)) body.set(key, value);
  for (const file of files) body.append('files', file);
  return { method: 'POST', body };
}
