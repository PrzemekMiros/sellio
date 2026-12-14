import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/ustawienia/design-system');
  await expect(page.locator('[data-design-catalog]')).toHaveAttribute('data-initialized', 'true');
});

test('shows only the active design-system sections', async ({ page }) => {
  await expect(page.getByRole('tab', { name: 'Fundamenty', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Ikony', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Przyciski', exact: true })).toBeVisible();
  for (const label of ['Formularze', 'Nawigacja', 'Tabele', 'Karty i statusy', 'Ładowanie', 'Edytory', 'Marketplace', 'Integracje i ustawienia', 'Okna dialogowe']) {
    await expect(page.getByRole('tab', { name: label, exact: true })).toBeVisible();
  }
  await expect(page.locator('#ds-controls, #ds-navigation, #ds-tables, #ds-states, #ds-loading, #ds-editors, #ds-marketplace, #ds-workflows, #ds-dialogs')).toHaveCount(9);

  await page.getByRole('tab', { name: 'Ikony', exact: true }).click();
  await expect(page.locator('#ds-icons')).toBeVisible();

  await page.getByRole('tab', { name: 'Przyciski', exact: true }).click();
  await expect(page.locator('#ds-buttons')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Główna akcja', exact: true })).toBeVisible();
});

test('renders the Tailwind-based foundation panels without overflow', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }

  await expect(page.getByText('Typografia', { exact: true })).toBeVisible();
  await expect(page.locator('#ds-foundations article')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('reinitializes after navigating away and back', async ({ page }) => {
  await page.locator('#sidebar').getByRole('link', { name: 'Dane konta', exact: true }).click();
  await expect(page.locator('[data-design-catalog]')).toHaveCount(0);
  await page.locator('#sidebar').getByRole('link', { name: 'Design system', exact: true }).click();
  await expect(page.locator('[data-design-catalog]')).toHaveAttribute('data-initialized', 'true');
  await expect(page.getByRole('tab', { name: 'Formularze', exact: true })).toBeVisible();
});
