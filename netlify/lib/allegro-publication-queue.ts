import type { DatabaseStore } from './database-store.ts';
import type { AllegroOAuth } from './allegro-oauth.ts';
import { manageOffers, invalidateOfferValidationCache, listOffersWithValidationErrors } from './allegro-management.ts';

const prefix = (account: string) => `allegro-pending:${account}:`;

/** Persist accepted publications, not browser-local guesses about their status. */
export async function rememberPublication(store: DatabaseStore, account: string, id: string, operation?: string, offer: any = { id }) {
  await store.setJSON(`${prefix(account)}${id}`, { id, operation, offer, createdAt: new Date().toISOString() });
}

export async function publicationQueue(store: DatabaseStore, service: AllegroOAuth, account: string) {
  const { blobs } = await store.list({ prefix: prefix(account) });
  const rows: any[] = [];
  for (let start = 0; start < blobs.length; start += 5) {
    await Promise.all(blobs.slice(start, start + 5).map(async ({ key }) => {
      const saved = await store.get(key, { type: 'json' });
      if (!saved || !/^\d{1,30}$/.test(saved.id)) return;
      let completed = false;
      let expired = false;
      let errors = saved.errors;
      if (saved.operation && !errors) {
        try {
          const response = await service.api(account, `/sale/product-offers/${saved.id}/operations/${saved.operation}`, { redirect: 'manual' });
          completed = response.status === 303 || (response.ok && response.status !== 202);
          expired = response.status === 404;
          if (response.status === 400 || response.status === 422) {
            const data = await response.json();
            errors = data.errors?.length ? data.errors : [{ message: 'Allegro odrzuciło publikację.' }];
            await store.setJSON(key, { ...saved, errors });
          }
        } catch { /* An unavailable status endpoint must not drop an accepted publication. */ }
      }
      let remote: any;
      try {
        const response = await service.api(account, `/sale/offers?limit=1&offer.id=${saved.id}`);
        if (response.ok) remote = (await response.json()).offers?.find((offer: any) => String(offer.id) === saved.id);
      } catch { /* Keep the saved snapshot during a transient read failure. */ }
      // Wait for the listing to reflect success; a 303 alone need not mean activation succeeded.
      if (remote?.publication?.status === 'ACTIVE' && (completed || expired || !saved.operation || errors)) {
        await store.delete(key);
        return;
      }
      if ((completed || errors || expired) && remote?.publication?.status === 'INACTIVE') {
        try {
          const response = await service.api(account, `/sale/product-offers/${saved.id}`);
          if (response.ok) {
            const detail = await response.json();
            if (detail.validation?.errors?.length) errors = detail.validation.errors;
          }
        } catch { /* Retry on the next list refresh. */ }
      }
      const offer = remote || saved.offer;
      if (errors) invalidateOfferValidationCache(account);
      rows.push({ ...offer, id: saved.id, queuedRemoteStatus: remote?.publication?.status,
        publication: { ...offer.publication, status: errors ? 'INACTIVE' : 'ACTIVATING' },
        ...(errors ? { validation: { errors } } : {}) });
    }));
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id));
}

/** Apply the queue before slicing pages, so rows and badge counts agree. */
export async function listOffersWithQueue(store: DatabaseStore, service: AllegroOAuth, account: string, request: Request) {
  const queue = await publicationQueue(store, service, account);
  if (!queue.length) return manageOffers(service, account, request);
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || '';
  const phrase = (url.searchParams.get('phrase') || '').trim().toLocaleLowerCase('pl');
  const signatures = url.searchParams.getAll('external.id');
  const matches = (row: any) => (!phrase || `${row.name || ''} ${row.id} ${row.external?.id || ''}`.toLocaleLowerCase('pl').includes(phrase))
    && (!signatures.length || signatures.includes(row.external?.id));
  const queueStatus = (row: any) => row.validation?.errors?.length ? 'ERROR' : 'ACTIVATING';
  const nativeErrors = status === 'ERROR' || url.searchParams.get('counts') === 'true'
    ? new Set((await listOffersWithValidationErrors(service, account).catch(() => [])).map(row => String(row.id))) : new Set<string>();
  const queued = queue.filter(matches);
  const ids = new Set(queue.map(row => row.id));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 50)));
  const offset = Math.floor(Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0)));
  const offers: any[] = [];
  let base: any;
  for (let remoteOffset = 0; ; remoteOffset += 100) {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set('offset', String(remoteOffset));
    pageUrl.searchParams.set('limit', '100');
    if (remoteOffset) pageUrl.searchParams.delete('counts');
    const page = await manageOffers(service, account, new Request(pageUrl));
    base ||= page;
    offers.push(...page.offers.filter((row: any) => !ids.has(String(row.id))));
    if (offers.length >= offset + limit || page.offers.length < 100 || remoteOffset + 100 >= page.totalCount) break;
  }
  const additions = queued.filter(row => !status || queueStatus(row) === status);
  const removed = queued.filter(row => (!status && row.queuedRemoteStatus) || row.queuedRemoteStatus === status || (status === 'ERROR' && nativeErrors.has(row.id)));
  const merged = [...additions, ...offers];
  if (base.statusCounts) {
    for (const row of queue) {
      const from = row.queuedRemoteStatus, to = queueStatus(row);
      if (typeof base.statusCounts[from] === 'number') base.statusCounts[from] = Math.max(0, base.statusCounts[from] - 1);
      if (nativeErrors.has(row.id) && typeof base.statusCounts.ERROR === 'number') base.statusCounts.ERROR = Math.max(0, base.statusCounts.ERROR - 1);
      if (typeof base.statusCounts[to] === 'number') base.statusCounts[to]++;
    }
  }
  return { ...base, offers: merged.slice(offset, offset + limit), totalCount: Math.max(0, base.totalCount - removed.length + additions.length) };
}
