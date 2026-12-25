import { test, expect } from '@playwright/test';

test('integration shell is rendered on the server and settings load on demand', async ({ page, request }) => {
  const html = await (await request.get('/demo/integracje')).text();
  expect(html).toContain('data-current-integrations');
  const modules: string[] = [];
  const errors: string[] = [];
  page.on('request', request => modules.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('sellnexo-demo-slack-v1', JSON.stringify({ events: [], channel: '#general' }));
    localStorage.setItem('sellnexo-polkurier-demo', '1');
  });
  await page.goto('/demo/integracje');
  const demoCards = page.locator('[data-current-integration-nodes] .integration-node');
  await expect(demoCards).toHaveCount(9);
  const demoRows = page.locator('[data-current-integrations] .ant-table-row');
  await expect(demoRows).toHaveCount(9);
  for (const [index, provider] of ['Subiekt GT', 'Produkty bez sklepu', 'WooCommerce', 'PrestaShop', 'Allegro', 'eBay', 'Polkurier', 'Fakturownia', 'Slack'].entries()) {
    await expect(demoRows.nth(index)).toContainText(provider);
  }
  await expect(page.locator('.integration-settings')).toContainText('9 gotowych');
  await expect(demoRows.filter({ hasText: 'Subiekt GT' }).locator('img[src$="subiekt-gt-logo.png"]')).toBeVisible();
  await expect(demoRows.filter({ hasText: 'Polkurier' }).locator('.anticon-truck')).toBeVisible();
  const demoRowsGeometry = await demoCards.evaluateAll(elements => elements.map(element => Math.round(element.getBoundingClientRect().top)));
  const visibleRows = new Set(demoRowsGeometry).size;
  const demoWires = page.locator('[data-integration-wires]');
  await expect(demoWires.locator('path[data-wire-kind="branch"]')).toHaveCount(9);
  await expect(demoWires.locator('path[data-wire-kind="bus"]')).toHaveCount(visibleRows);
  await expect(demoWires.locator('path[data-wire-kind="trunk"]')).toHaveCount(Math.max(0, visibleRows - 1));
  await expect(page.locator('[data-integration-configure=slack]')).toBeVisible();
  expect(modules.some(url => /\/(SlackSettings|PolkurierSettings)\.tsx/.test(url))).toBe(false);
  await page.locator('[data-integration-configure=slack]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(modules.some(url => url.includes('/SlackSettings.tsx'))).toBe(true);
  expect(modules.some(url => url.includes('/PolkurierSettings.tsx'))).toBe(false);
  await page.getByRole('dialog').locator('.ant-modal-close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('[data-integration-configure=polkurier]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(modules.some(url => url.includes('/PolkurierSettings.tsx'))).toBe(true);
  expect(errors).toEqual([]);
});

test('catalog details load only after opening the product action', async ({ page }) => {
  const modules: string[] = [];
  page.on('request', request => modules.push(request.url()));
  await page.goto('/demo/produkty/lista');
  const actions = page.locator('[data-products-table] button[aria-label^="Akcje produktu"]');
  await expect(actions.first()).toBeEnabled();
  expect(modules.some(url => url.includes('/ProductCatalogModal.tsx'))).toBe(false);
  await actions.first().click();
  await page.getByRole('menuitem', { name: 'Dane katalogowe', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Dane katalogowe', exact: true })).toBeVisible();
  expect(modules.some(url => url.includes('/ProductCatalogModal.tsx'))).toBe(true);
  await page.getByRole('dialog').locator('.ant-modal-close').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
