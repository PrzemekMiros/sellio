import { test, expect } from '@playwright/test';

test('Ant order details save status, retain deep links and fit desktop and mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demo/zamowienia/lista');
  await expect(page.getByRole('button', { name: /Otwórz zamówienie/ }).first()).toBeVisible();
  expect(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('/OrderDetails.')))).toBe(false);
  await page.getByRole('button', { name: /Otwórz zamówienie/ }).first().click();
  const modal = page.locator('.order-details-ant');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.ant-descriptions').first()).toBeVisible();
  await expect(modal.locator('.ant-table')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('order')).toBeTruthy();
  const deepLink = page.url();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => modal.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
    })).toBe(true);
    await expect(modal.getByRole('button', { name: 'Zapisz status', exact: true })).toBeVisible();
  }
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await page.screenshot({ path: `test-results/order-details-${theme}.png` });
  }
  await modal.getByRole('combobox', { name: 'Status zamówienia', exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await page.locator('.ant-select-item-option').filter({ hasText: /^Zrealizowane$/ }).click();
  await modal.getByRole('button', { name: 'Zapisz status', exact: true }).click();
  await expect(modal.locator('[data-order-feedback]')).toContainText('Status zapisany lokalnie.');
  await expect(modal.locator('.ant-descriptions').first()).toContainText('Zrealizowane');
  await expect(modal.getByRole('button', { name: 'Zamknij', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).not.toBeVisible();
  expect(new URL(page.url()).searchParams.has('order')).toBe(false);
  await page.goto(deepLink);
  await expect(modal).toBeVisible();
  await expect(modal.locator('.ant-descriptions').first()).toContainText('Zrealizowane');
  expect(errors).toEqual([]);
});

test('Allegro details show an empty state and explain the read-only status', async ({ page }) => {
  await page.goto('/demo/zamowienia/lista');
  await expect(page.getByRole('button', { name: /Otwórz zamówienie/ }).first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('orders:open', { detail: {
    order: { id: 'allegro-read-only', status: 'NEW', items: [] },
    config: { provider: 'allegro', storeId: 'allegro-test', name: 'Allegro', backendUrl: location.origin },
  } })));
  const modal = page.locator('.order-details-ant');
  await expect(modal.getByText('Brak przesłanych pozycji zamówienia.')).toBeVisible();
  await expect(modal.getByRole('combobox', { name: 'Status zamówienia', exact: true })).toBeDisabled();
  await expect(modal.getByText('Status zamówienia Allegro zmieniaj w Centrum Sprzedaży Allegro.')).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Zapisz status', exact: true })).toHaveCount(0);
});
