import { test, expect } from '@playwright/test';

for (const failCounters of [false, true]) {
test(`slow counters do not block offers and pagination (failure=${failCounters})`, async ({ page }) => {
  let releaseCounts!: () => void;
  const gate = new Promise<void>(resolve => { releaseCounts = resolve; });
  let countsStarted = false;
  const listRequests: string[] = [];
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/,
      '$1 if (input.includes("/v1/admin/allegro/offers")) return fetch("/__offer_fixture" + new URL(input, location.origin).pathname + new URL(input, location.origin).search, init);');
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.route('**/__offer_fixture/**', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('counts') === 'true') {
      countsStarted = true;
      await gate;
      await route.fulfill(failCounters
        ? { status: 503, json: { error: 'Counters unavailable' } }
        : { json: { statusCounts: { ACTIVE: 150 }, offers: [], totalCount: 150 } }).catch(() => {});
      return;
    }
    listRequests.push(url.search);
    await route.fulfill({ json: {
      offers: [{ id: '123', name: 'Szybka oferta', publication: { status: 'ACTIVE' }, stock: { available: 2 } }],
      totalCount: 150,
    } });
  });
  try {
    await page.goto('/admin/allegro/oferty');
    await expect(page.getByRole('checkbox', { name: 'Zaznacz ofertę Szybka oferta' })).toBeVisible();
    await expect.poll(() => countsStarted).toBe(true);
    const next = page.getByRole('button', { name: 'Następna strona', exact: true });
    await expect(next).toBeEnabled();
    await next.click();
    await expect.poll(() => listRequests.length).toBe(2);
    expect(listRequests.every(query => !query.includes('counts='))).toBe(true);
    releaseCounts();
    await expect(next).toBeEnabled();
    await expect(page.getByRole('checkbox', { name: 'Zaznacz ofertę Szybka oferta' })).toBeVisible();
    await expect(page.getByText('Counters unavailable', { exact: true })).toHaveCount(0);
    if (!failCounters) await expect(page.getByRole('button', { name: 'Pokaż oferty: Trwające (150)', exact: true })).toBeVisible();
  } finally { releaseCounts(); }
});
}
