import { expect, test } from '@playwright/test';

test('Ant order filters combine channel, payment and shipping and reset selection', async ({ page }) => {
  await page.goto('/demo/zamowienia/lista/');
  await expect(page.locator('.orders-ant-table')).toHaveAttribute('aria-busy', 'false');
  await page.evaluate(() => {
    const rows = [
      { id: 'one', provider: 'woocommerce', paid: true, shipping: 'Kurier' },
      { id: 'two', provider: 'allegro', paid: true, shipping: 'Paczkomat' },
      { id: 'three', provider: 'allegro', paid: false, shipping: 'Kurier' },
    ].map(item => ({
      order: { id: item.id, number: item.id, created_at: '2026-12-01T10:00:00Z', total: '100', currency: 'PLN', status: 'pending', is_paid: item.paid, shipping_method: item.shipping, items: [] },
      config: { backendUrl: '', storeId: item.provider, provider: item.provider, name: item.provider },
      statuses: [['pending', 'Oczekujące']],
    }));
    (window as Window & { __ordersTableRows?: typeof rows }).__ordersTableRows = rows;
    window.dispatchEvent(new CustomEvent('orders:table-update', { detail: rows }));
  });
  const rows = page.locator('.orders-ant-table .ant-table-row');
  await expect(rows).toHaveCount(3);
  await rows.first().getByRole('checkbox').check();
  await expect(page.locator('.orders-selection-count')).toHaveText('1 zaznaczonych');
  const select = async (label: string, option: string) => {
    await page.getByRole('combobox', { name: label, exact: true }).click();
    await page.locator('.ant-select-dropdown:visible').getByTitle(option, { exact: true }).click();
  };
  await select('Filtr kanału', 'Allegro');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('.orders-selection-count')).toHaveText('0 zaznaczonych');
  await select('Filtr płatności', 'Opłacone');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('two');
  await select('Filtr wysyłki', 'Kurier');
  await expect(rows).toHaveCount(0);
  await expect(page.getByText('Brak zamówień spełniających filtry.')).toBeVisible();
  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Wyczyść', exact: true })).toBeDisabled();
  for (const mode of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, mode);
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('.orders-filters .ant-select-selector').first()).toHaveCSS('height', '42px');
      await expect(rows).toHaveCount(3);
    }
  }
});
