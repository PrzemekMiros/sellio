import { test, expect } from '@playwright/test';

test('public demo navigates and edits fixtures without contacting real APIs', async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  await page.route('**/*', route => new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort());
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/\/(v1|api|rest\/v1|auth\/v1)\//.test(new URL(request.url()).pathname)) requests.push(request.url());
  });
  await test.step('Open homepage', () => page.goto('/', { waitUntil: 'commit', timeout: 10000 }));
  await page.getByRole('button', { name: 'Odmów opcjonalnych' }).click();
  await test.step('Follow demo link', () => page.locator('.landing-nav').getByRole('link', { name: 'Zobacz demo', exact: true }).click({ timeout: 10000 }));
  await expect(page).toHaveURL(/\/demo\/?$/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
  await expect(page.locator('[data-user-name]')).toHaveText('Panel demonstracyjny');
  await page.locator('[data-nav-group="produkty"] > summary').click();
  await page.getByRole('link', { name: 'Lista produktów', exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/produkty\/lista/);
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  await expect(page.locator('input[name="sku"]')).toHaveValue('DEMO-LED');
  await page.locator('input[name="sku"]').fill('DEMO-EDIT');
  await expect(page.locator('input[name="name"]')).toHaveValue('Produkt testowy - lampa LED');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sellnexo-public-demo-v1') || '{}').products?.[0]?.sku)).toBe('DEMO-EDIT');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  await expect(page.locator('input[name="sku"]')).toHaveValue('DEMO-EDIT');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.getByRole('button', { name: 'Generuj opis z AI', exact: true }).click();
  await expect(page.locator('.product-ai-modal').getByRole('alert')).toContainText('To wersja demo');
  await expect(page.locator('.product-ai-modal').getByRole('button', { name: 'Generuj', exact: true })).toBeDisabled();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('production admin still requires login outside demo', async ({ page }) => {
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/logowanie/);
});
