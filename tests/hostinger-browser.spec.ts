import { test, expect } from '@playwright/test';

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
