import { test, expect } from '@playwright/test';

test('Ant store selector keeps controller options and change events', async ({ page }) => {
  await page.goto('/admin/zamowienia/lista');
  await expect(page.locator('.orders-skeleton-table')).toHaveCount(0);
  await page.evaluate(() => {
    const source = document.querySelector<HTMLSelectElement>('[data-orders-store]')!;
    source.replaceChildren(new Option('Wszystkie sklepy', ''), new Option('PrestaShop · ORE4x4', 'test-presta'), new Option('Allegro · Sklep', 'test-allegro'));
    source.value = 'test-presta';
    source.addEventListener('change', () => source.dataset.lastChange = source.value);
  });
  const select = page.locator('.orders-store-picker .ant-select');
  await expect(select.locator('.ant-select-selection-item')).toHaveText('PrestaShop · ORE4x4');
  await expect(select).toHaveCSS('height', '42px');
  await select.click();
  await page.locator('.ant-select-item-option[title="Allegro · Sklep"]').click();
  await expect(page.locator('[data-orders-store]')).toHaveValue('test-allegro');
  await expect(page.locator('[data-orders-store]')).toHaveAttribute('data-last-change', 'test-allegro');
  await select.click();
  await page.locator('.ant-select-item-option[title="Wszystkie sklepy"]').click();
  await expect(page.locator('[data-orders-store]')).toHaveValue('');
  await expect(page.locator('[data-orders-store]')).toBeHidden();
});
