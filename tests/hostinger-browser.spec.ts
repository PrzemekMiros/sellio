import { test, expect } from '@playwright/test';

test('panel prefetches static files only and opens the product editor on demand', async ({ page }) => {
  await page.goto('/demo/produkty/lista/');
  const product = page.locator('.products-title-cell .ant-btn-link').first();
  await expect(product).toBeVisible();
  await expect(page.locator('.products-title-cell img').first()).toHaveAttribute('src', /\/thumbs\/.*\.webp$/);
  await expect(page.locator('[data-product-editor-form]')).toHaveCount(0);
  await page.locator('#sidebar .ant-menu-submenu-title').filter({ hasText: /^Zamówienia$/ }).first().click();
  await page.locator('#sidebar a[href="/demo/zamowienia/lista"]').first().hover();
  const hints = page.locator('link[rel="prefetch"]');
  await expect(hints.first()).toBeAttached();
  for (const href of await hints.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')))) {
    expect(href).toMatch(/^\/_astro\/[\w.-]+\.(css|js)$/);
  }
  await product.click();
  await expect(page.locator('.product-editor-ant-modal')).toBeVisible();
  await expect(page.locator('[data-product-editor-form]')).toHaveCount(1);
});

test('production panel serves hydrated demo and login with working assets and CSP', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const failed: string[] = [];
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/_astro/')) failed.push(response.url());
  });
  await page.goto('/demo/zadania');
  await expect(page.getByRole('button', { name: 'Odśwież' })).toBeVisible();
  await expect(page.locator('.jobs-center')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByText('Brak zadań', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Odśwież' }).click();
  await expect(page.locator('.jobs-center .ant-alert-error')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.goto('/logowanie');
  await expect(page.locator('[data-auth-panel="login"]')).toBeVisible();
  await expect(page.locator('.auth-back a')).toHaveAttribute('href', 'https://sellnexo.pl/');
  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
});
