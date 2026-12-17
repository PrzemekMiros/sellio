import { test, expect } from '@playwright/test';
test('status filter combines with availability', async ({ page }) => {
  await page.goto('/demo/allegro/wystawianie');
  await expect(page.locator('.ant-table-tbody')).toContainText('Verona');
  await page.getByRole('combobox', {name:'Filtruj status Allegro'}).press('ArrowDown');
  await page.locator('.ant-select-item-option').filter({hasText:/^Wystawiony$/}).click();
  await expect(page.locator('[data-products-status-native]')).toHaveValue('listed');
  await expect(page.getByRole('combobox', {name:'Filtruj status Allegro'})).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.ant-table-tbody')).not.toContainText('Verona');
  await page.getByRole('combobox', {name:'Filtruj status Allegro'}).press('ArrowDown');
  await page.locator('.ant-select-item-option').filter({hasText:/^Połącz konto$/}).click();
  await expect(page.locator('.ant-table-tbody')).toContainText('Verona');
  await page.getByRole('combobox', {name:'Filtruj dostępność'}).click();
  await page.locator('.ant-select-item-option').filter({hasText:/^Brak w magazynie$/}).click();
  await expect(page.locator('.ant-table-tbody')).not.toContainText('Verona');
  await expect(page.locator('.ant-table-tbody')).toContainText('0 szt.');
});
