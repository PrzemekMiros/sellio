import { test, expect } from '@playwright/test';

test('dynamic order rows use Ant Design table and retain order actions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1588, height: 1000 });
  await page.route('**/*local-preview*', () => {});
  await page.goto('/admin/zamowienia/lista');
  await expect(page.locator('.orders-skeleton-table')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as Window & { __ordersTableReady?: boolean }).__ordersTableReady))).toBe(true);
  await page.evaluate(() => { const rows = [{
    order: { id: 'test-order', number: 'TEST-1', status: 'processing', total: '264.00', currency: 'PLN', date_paid: '2026-11-26T10:00:00Z', payment_method: 'BLIK', created_at: '2026-11-26T10:00:00Z', modified_at: '2026-11-26T10:00:00Z', shipping_method: 'Kurier DPD', carrier_name: 'DPD', billing: { first_name: 'Klient', last_name: 'Testowy' }, items: [{ name: 'Produkt testowy', quantity: 1, missing_quantity: 1 }, { name: 'Produkt drugi', quantity: 2 }, { name: 'Produkt trzeci', quantity: 1 }] },
    config: { backendUrl: location.origin, storeId: 'wp_local', provider: 'woocommerce', name: 'Sklep testowy' },
    statuses: [['processing', 'W realizacji']],
  }];
    rows.push({ ...rows[0], order: { ...rows[0].order, id: 'cod-order', number: 'TEST-2', total: '99.49', date_paid: '', payment_method: 'Za pobraniem', created_at: '2026-11-25T10:00:00Z' } });
    rows.push({ ...rows[0], order: { ...rows[0].order, id: 'unknown-order', number: 'TEST-3', total: '0', date_paid: '', payment_method: '', created_at: '2026-11-24T10:00:00Z' } });
    (window as any).__ordersTableRows = rows; window.dispatchEvent(new CustomEvent('orders:table-update', { detail: rows })); });
  const row = page.locator('.orders-ant-table .ant-table-tbody tr.ant-table-row').first();
  await expect(row).toBeVisible();
  await expect(row.locator('td')).toHaveCount(9);
  await expect(page.locator('.orders-ant-table .ant-table-thead th').filter({ hasNot: page.locator('input') })).toHaveText(['Numer', 'Klient', 'Produkty', 'Kwota', 'Wysyłka', 'Status', 'Stan', 'Data']);
  await expect(row.locator('.orders-items-cell')).toContainText('Produkt testowy');
  await expect(row.locator('.orders-items-cell')).toContainText('brak 1');
  await expect(row.locator('.orders-amount-cell')).toContainText('264,00');
  await expect(row.locator('.orders-amount-cell')).toContainText('Opłacone');
  await expect(row.locator('.orders-amount-cell')).toContainText('BLIK');
  await expect(page.locator('.ant-table-row[data-row-key="wp_local:cod-order"] .orders-amount-cell')).toContainText('Za pobraniem');
  await expect(page.locator('.ant-table-row[data-row-key="wp_local:unknown-order"] .orders-amount-cell')).toContainText('Brak danych o płatności');
  await expect(page.locator('.ant-table-row[data-row-key="wp_local:unknown-order"] .orders-amount-cell')).toContainText('0,00');
  await expect(row.getByRole('img', { name: 'Brak danych o dokumencie' })).toBeVisible();
  await row.getByRole('button', { name: '+1 pozycja' }).click();
  await expect(row.locator('.orders-items-cell')).toContainText('Produkt trzeci');
  await row.getByRole('button', { name: 'Zwiń produkty' }).click();
  await expect(row.locator('.orders-items-cell')).not.toContainText('Produkt trzeci');
  await page.getByRole('combobox', { name: 'Filtr płatności', exact: true }).click();
  await page.getByTitle('Za pobraniem', { exact: true }).click();
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toHaveCount(1);
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toContainText('TEST-2');
  await expect(page.locator('.orders-commandbar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toHaveCount(3);
  await page.getByRole('textbox', { name: 'Złożone od', exact: true }).fill('26.11.2026');
  await page.getByRole('textbox', { name: 'Złożone od', exact: true }).press('Enter');
  await page.getByRole('textbox', { name: 'Złożone do', exact: true }).fill('26.11.2026');
  await page.getByRole('textbox', { name: 'Złożone do', exact: true }).press('Enter');
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toHaveCount(1);
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toContainText('TEST-1');
  await page.getByRole('combobox', { name: 'Filtr płatności', exact: true }).click();
  await page.getByTitle('Za pobraniem', { exact: true }).click();
  await expect(page.getByText('Brak zamówień spełniających filtry.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toHaveCount(3);
  await page.getByRole('combobox', { name: 'Filtr wysyłki', exact: true }).click();
  await page.getByTitle('Kurier DPD', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Filtr kanału', exact: true }).click();
  await page.getByTitle('WooCommerce', { exact: true }).click();
  await expect(page.locator('.orders-ant-table tr.ant-table-row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const filterStyles = await page.locator('.orders-filters').evaluate(element => ({
      heights: [...element.querySelectorAll('.ant-picker, .ant-select')].map(control => control.getBoundingClientRect().height),
      inputBorders: [...element.querySelectorAll('.ant-picker-input > input, .ant-select-selection-search-input')].map(input => getComputedStyle(input).borderTopWidth),
    }));
    expect(filterStyles.heights).toEqual([42, 42, 42, 42, 42]);
    expect(filterStyles.inputBorders.every(border => border === '0px')).toBe(true);
    await page.locator('.wordpress-orders').screenshot({ path: `test-results/orders-${theme}.png` });
  }
  await row.getByRole('button', { name: /Otwórz zamówienie/ }).click();
  await expect(page.locator('[data-order-dialog]')).toBeVisible();
  await page.keyboard.press('Escape');
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.locator('.wordpress-orders .ant-table-content').evaluate(el => ({ local: el.scrollWidth > el.clientWidth, page: document.documentElement.scrollWidth > innerWidth }));
    expect(overflow.page).toBe(false);
    if (width === 320) expect(overflow.local).toBe(true);
  }
  expect(errors).toEqual([]);
});
