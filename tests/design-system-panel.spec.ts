import { test, expect } from '@playwright/test';

for (const width of [1440, 1024, 768, 320]) {
  test(`panel examples at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    const writes: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/\/api\/team|\/v1\/admin\//.test(request.url()) && request.method() !== 'GET') writes.push(request.url()); });
    await page.goto('/admin/ustawienia/design-system/');
    await expect(page.locator('astro-island[component-url*="DesignSystemApp"][ssr]')).toHaveCount(0);
    const tab = async (name: string) => {
      const target = page.getByRole('tab', { name: new RegExp(`${name}$`) });
      // Astro removes its SSR flag before rc-tabs finishes attaching its panel IDs.
      await expect(target).toHaveAttribute('aria-controls', /-panel-/);
      await target.focus();
      await target.press('Enter');
      await expect(target).toHaveAttribute('aria-selected', 'true');
    };
    await tab('Tabela');
    const table = page.locator('.design-catalog-example');
    await expect(table.locator('.ant-table-thead')).toHaveCount(1);
    await expect(table.locator('.ant-table-row')).toHaveCount(20);
    await expect(table.locator('[data-products-filters]')).toHaveCSS('display', 'grid');
    await expect(table.locator('.products-title-cell .ant-btn-link').first()).toHaveCSS('border-top-width', '0px');
    await page.screenshot({ path: `test-results/design-table-${width}.png` });
    await table.getByLabel('Filtruj produkty', { exact: true }).fill('DEMO-025');
    await expect(table.locator('.ant-table-row')).toHaveCount(1);
    await table.getByLabel('Filtruj produkty', { exact: true }).fill('');
    await table.locator('.ant-pagination-next').click();
    await expect(table.locator('.ant-table-row')).toHaveCount(5);
    await table.locator('.ant-table-row input[type="checkbox"]').first().check();
    await expect(table.getByRole('status')).toHaveText('1 zaznaczonych');
    await page.locator('.ant-select[aria-label="Stan tabeli"]').click();
    await page.getByTitle('Ładowanie', { exact: true }).click();
    await expect(table.locator('[aria-busy="true"]')).toBeVisible();
    await expect(table.locator('.ant-table-thead')).toHaveCount(1);
    await page.locator('.ant-select[aria-label="Stan tabeli"]').click();
    await page.getByTitle('Brak wyników', { exact: true }).click();
    await expect(table.locator('.ant-table-row')).toHaveCount(0);
    await tab('Formularze');
    expect(await page.getByLabel('Imię i nazwisko', { exact: true }).evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(48, 0);
    await page.getByLabel('Imię i nazwisko', { exact: true }).fill('');
    await page.getByRole('button', { name: /Zapisz dane$/ }).click();
    await expect(page.getByText('Podaj imię i nazwisko (minimum 2 znaki).')).toBeVisible();
    await page.screenshot({ path: `test-results/design-forms-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await tab('Przyciski');
    await page.getByRole('button', { name: /Odśwież$/ }).click();
    await expect(page.getByText('Przykład działania przycisku. Dane panelu nie zostały zmienione.')).toBeVisible();
    await tab('Dialogi');
    await page.getByRole('button', { name: /Zapisywanie produktu$/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Gotowe', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await tab('Statusy i loading');
    await expect(page.getByText('Opisy zostaną zastąpione', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
    expect(writes).toEqual([]);
  });
}
