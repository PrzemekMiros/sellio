import { messageFileError, messageFileType } from '../../src/lib/message-attachments.ts';
import { imageExtension } from './product-media.ts';
import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';

export class MessageAttachmentError extends Error { status = 400; }
export function isMessagePdf(bytes: Uint8Array) {
  const header = new TextDecoder().decode(bytes.subarray(0, 12));
  const tail = new TextDecoder().decode(bytes.subarray(-1024));
  return /^%PDF-\d\.\d[\r\n]/.test(header) && /startxref\s+\d+\s+%%EOF\s*$/.test(tail);
}

export async function readMessageInput(request: Request, { allowPdf = false } = {}): Promise<Record<string, unknown> & { files?: File[] }> {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.files !== undefined || body.attachments !== undefined || body.messageMedia !== undefined) throw new MessageAttachmentError('Nieprawidłowa wiadomość. Dodaj pliki za pomocą przycisku w formularzu.');
    return body;
  }
  const form = await request.formData().catch(() => { throw new MessageAttachmentError('Nie udało się odczytać załączników. Wybierz je ponownie.'); });
  const files = form.getAll('files');
  if (files.some(file => typeof file === 'string')) throw new MessageAttachmentError('Nieprawidłowy załącznik.');
  const typed = files as File[];
  const error = messageFileError(typed, allowPdf);
  if (error) throw new MessageAttachmentError(error);
  const normalized: File[] = [];
  for (const file of typed) {
    const type = messageFileType(file, allowPdf)!;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (type === 'application/pdf') {
      if (!isMessagePdf(bytes)) throw new MessageAttachmentError('Zawartość pliku nie jest prawidłowym dokumentem PDF.');
    } else if (!imageExtension(bytes, type)) throw new MessageAttachmentError('Zawartość pliku nie jest prawidłowym obrazem JPG lub PNG.');
    normalized.push(file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified }));
  }
  const body: Record<string, unknown> & { files: File[] } = { files: normalized };
  for (const field of ['text', 'login', 'orderId', 'recipient', 'conversationId', 'action', 'id', 'folder', 'body']) {
    if (form.has(field)) {
      const value = form.get(field);
      if (typeof value !== 'string' || form.getAll(field).length !== 1) throw new MessageAttachmentError('Nieprawidłowe dane wiadomości.');
      body[field] = value;
    }
  }
  return body;
}

export async function uploadAllegroMessageFiles(service: Pick<AllegroOAuth, 'api'>, accountId: string, files: File[] = []) {
  const attachments: { id: string }[] = [];
  for (const file of files) {
    const declaration = await service.api(accountId, '/messaging/message-attachments', { method: 'POST', body: JSON.stringify({ filename: file.name.length > 100 && file.type === 'application/pdf' ? file.name.slice(0, 96) + '.pdf' : file.name.slice(0, 100), size: file.size }) });
    const data = await declaration.json().catch(() => null);
    if (!declaration.ok || typeof data?.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(data.id)) throw new AllegroError('Nie udało się przygotować załącznika Allegro. Wiadomość nie została wysłana.', declaration.status === 429 ? 429 : 502);
    const uploaded = await service.api(accountId, `/messaging/message-attachments/${data.id}`, { method: 'PUT', headers: { 'Content-Type': file.type }, body: await file.arrayBuffer() });
    if (!uploaded.ok) throw new AllegroError('Nie udało się przesłać załącznika do Allegro. Wiadomość nie została wysłana.', uploaded.status === 429 ? 429 : 502);
    attachments.push({ id: data.id });
  }
  return attachments;
}
