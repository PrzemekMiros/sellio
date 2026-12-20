import type { DatabaseStore } from './database-store.ts';
import { AllegroError, type AllegroOAuth } from './allegro-oauth.ts';
import { manageOffers, invalidateOfferValidationCache, listOffersWithValidationErrors, readOfferPage } from './allegro-management.ts';
import { offerReadCaches } from './allegro-offer-cache.ts';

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

const hiddenCountCaches = offerReadCaches<any[]>();
const nativePageCaches = offerReadCaches<any>();

/** Read only hidden IDs, not every seller offer. Counts have their own bounded cache. */
async function hiddenEndedMatches(service: AllegroOAuth, account: string, hidden: Set<string>, url: URL) {
  const ids = [...hidden].sort();
  if (!ids.length) return [];
  const phrase = (url.searchParams.get('phrase') || '').trim().slice(0, 100);
  const signatures = url.searchParams.getAll('external.id').map(value => value.trim()).filter(value => value && value.length <= 100).slice(0, 100).sort();
  return hiddenCountCaches(service).get(JSON.stringify([account, ids, phrase, signatures]), async () => {
    const rows = new Map<string, any>();
    for (let start = 0; start < ids.length; start += 100) {
      const batch = ids.slice(start, start + 100);
      const query = new URLSearchParams({ limit: '100', offset: '0', 'publication.status': 'ENDED' });
      for (const id of batch) query.append('offer.id', id);
      for (const signature of signatures) query.append('external.id', signature);
      const page = await readOfferPage(service, account, query, phrase);
      for (const row of page.offers || []) {
        if (hidden.has(String(row.id)) && row.publication?.status === 'ENDED') rows.set(String(row.id), row);
      }
    }
    return [...rows.values()];
  });
}

/** One queue snapshot and one pagination pass, regardless of how many rows are hidden. */
export async function listOffersWithQueue(store: DatabaseStore, service: AllegroOAuth, account: string, request: Request, hidden = new Set<string>()) {
  const queue = await publicationQueue(store, service, account);
  if (!queue.length && !hidden.size) return manageOffers(service, account, request);
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || '';
  const phrase = (url.searchParams.get('phrase') || '').trim().toLocaleLowerCase('pl');
  const signatures = url.searchParams.getAll('external.id');
  const matches = (row: any) => (!phrase || `${row.name || ''} ${row.id} ${row.external?.id || ''}`.toLocaleLowerCase('pl').includes(phrase))
    && (!signatures.length || signatures.includes(row.external?.id));
  const queueStatus = (row: any) => row.validation?.errors?.length ? 'ERROR' : 'ACTIVATING';
  const withCounts = url.searchParams.get('counts') === 'true';
  const nativeErrors = queue.length && (status === 'ERROR' || withCounts)
    ? new Set((await listOffersWithValidationErrors(service, account).catch(() => [])).map(row => String(row.id))) : new Set<string>();
  const queued = queue.filter(matches);
  const ids = new Set(queue.map(row => String(row.id)));
  const affectsHidden = !status || status === 'ENDED';
  const hiddenMatches = affectsHidden ? await hiddenEndedMatches(service, account, hidden, url) : [];
  const removedHidden = hiddenMatches.filter(row => !ids.has(String(row.id))).length;
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 50)));
  const offset = Math.floor(Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0)));
  const additions = queued.filter(row => !status || queueStatus(row) === status);
  const removed = queued.filter(row => (!status && row.queuedRemoteStatus) || row.queuedRemoteStatus === status || (status === 'ERROR' && nativeErrors.has(row.id)));
  const offers: any[] = [];
  const seen = new Set<string>();
  let base: any;
  let pageScope = '';
  // With no exclusions the provider can seek directly to the desired native offset.
  const direct = !removed.length && !removedHidden;
  const remoteStart = direct ? Math.max(0, offset - additions.length) : 0;
  const needed = direct ? Math.max(0, limit - Math.max(0, additions.length - offset)) : Math.max(0, offset + limit - additions.length);
  for (let remoteOffset = remoteStart; ; remoteOffset += 100) {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set('offset', String(remoteOffset));
    pageUrl.searchParams.set('limit', '100');
    if (base) pageUrl.searchParams.delete('counts');
    // Always read the first page used by this request. A changed head or total
    // changes the cache scope; subsequent pages share bounded, 30-second reads.
    // This avoids rereading the prefix while navigating without hiding it indefinitely.
    const page = !base || direct ? await manageOffers(service, account, new Request(pageUrl))
      : await nativePageCaches(service).get(JSON.stringify([account, pageScope, pageUrl.search]),
        () => manageOffers(service, account, new Request(pageUrl)));
    if (!base) pageScope = JSON.stringify([page.totalCount, page.offers.map((row: any) => [row.id, row.publication?.status])]);
    base ||= page;
    for (const row of page.offers) {
      const id = String(row.id);
      if (seen.has(id) || ids.has(id) || (row.publication?.status === 'ENDED' && hidden.has(id))) continue;
      seen.add(id); offers.push(row);
    }
    if (offers.length >= needed || page.offers.length < 100 || remoteOffset + 100 >= page.totalCount) break;
    if (remoteOffset + 100 >= 100000) throw new AllegroError('Zbyt wiele ofert do odczytu. Zawęź wyszukiwanie.', 422);
  }
  if (base.statusCounts) {
    base.statusCounts = { ...base.statusCounts };
    for (const row of queue) {
      const from = row.queuedRemoteStatus, to = queueStatus(row);
      if (typeof base.statusCounts[from] === 'number') base.statusCounts[from] = Math.max(0, base.statusCounts[from] - 1);
      if (nativeErrors.has(row.id) && typeof base.statusCounts.ERROR === 'number') base.statusCounts.ERROR = Math.max(0, base.statusCounts.ERROR - 1);
      if (typeof base.statusCounts[to] === 'number') base.statusCounts[to]++;
    }
    if (typeof base.statusCounts.ENDED === 'number' && hidden.size) {
      const allQuery = new URL(url); allQuery.searchParams.delete('phrase'); allQuery.searchParams.delete('external.id');
      const hiddenRows = await hiddenEndedMatches(service, account, hidden, allQuery);
      base.statusCounts.ENDED = Math.max(0, base.statusCounts.ENDED - hiddenRows.filter(row => !ids.has(String(row.id))).length);
    }
  }
  const visible = direct ? [...additions.slice(offset, offset + limit), ...offers].slice(0, limit) : [...additions, ...offers].slice(offset, offset + limit);
  return { ...base, offers: visible, totalCount: Math.max(0, base.totalCount - removed.length - removedHidden + additions.length) };
}
