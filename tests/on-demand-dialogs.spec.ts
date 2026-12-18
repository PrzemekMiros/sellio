import { test, expect } from '@playwright/test';

for (const scenario of [
  { path: '/demo/integracje', module: 'IntegrationsDialogsAnt', event: 'sellio:open-integration', detail: { kind: 'woocommerce' } },
  { path: '/demo/produkty/lista', module: 'AIDescriptionModal', event: 'product-ai:open', detail: { product: { name: 'Test' }, name: 'Test' } },
  { path: '/demo/produkty/lista', module: 'BulkAIDescriptionModal', event: 'bulk-ai:open', detail: { summary: 'Wybrane produkty' } },
  { path: '/demo/allegro/oferty', module: 'OfferUpdateModal', event: 'offer-update:open', detail: {} },
]) {
  test(`${scenario.module} loads on first open and retains events during loading`, async ({ page }) => {
    const requests: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.url().includes(`${scenario.module}.tsx`)) requests.push(request.url()); });
    await page.route(`**/${scenario.module}.tsx*`, async route => {
      await new Promise(resolve => setTimeout(resolve, 300));
      await route.continue();
    });
    await page.goto(scenario.path);
    await page.waitForLoadState('networkidle');
    expect(requests).toEqual([]);
    await page.evaluate(({ event, detail }) => {
      window.dispatchEvent(new CustomEvent(event, { detail }));
      if (event === 'bulk-ai:open') window.dispatchEvent(new CustomEvent('bulk-ai:update', { detail: { summary: 'Aktualizacja podczas ładowania' } }));
    }, scenario);
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(requests.length).toBeGreaterThan(0);
    if (scenario.event === 'bulk-ai:open') await expect(page.getByRole('dialog')).toContainText('Aktualizacja podczas ładowania');
    expect(errors).toEqual([]);
  });
}

test('bulk dialog preserves close and reopen while its module is loading', async ({ page }) => {
  await page.route('**/BulkAIDescriptionModal.tsx*', async route => {
    await new Promise(resolve => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.goto('/demo/produkty/lista');
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('bulk-ai:open', { detail: { summary: 'First' } }));
    window.dispatchEvent(new CustomEvent('bulk-ai:close'));
  });
  await expect(page.locator('astro-island[component-url*="BulkAIDescriptionModal"]')).not.toHaveAttribute('ssr');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('bulk-ai:open', { detail: { summary: 'Reopened' } })));
  await expect(page.getByRole('dialog')).toContainText('Reopened');
});
