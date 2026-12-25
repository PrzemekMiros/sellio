import { test, expect } from '@playwright/test';

test('previous and next products preserve every active Ant tab', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
    store: { id: 'local-store', external_id: 'wp_local', name: 'Test', site_url: 'https://example.invalid', credentials: { backend_url: location.origin } },
    products: [1, 2].map(id => ({ id: String(id), name: `Produkt ${id}`, sku: `SKU-${id}`, status: 'publish', price: '10', stock_quantity: 1, images: [], categories: [], description: `<p>Opis ${id}</p>` })),
  })));
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Produkt 1', exact: true })).toBeVisible();
  expect(await page.evaluate(() => performance.getEntriesByType('resource').filter(entry =>
    /ProductEditorBody|ProductSaveModal|mount-editor|sanitize-product-html/.test(entry.name)).map(entry => entry.name))).toEqual([]);
  await page.getByRole('button', { name: 'Produkt 1', exact: true }).click();
  const modal = page.locator('.product-editor-ant-modal');
  await expect(modal).toBeVisible();
  await page.evaluate(async () => {
    const path = '/src/lib/products-table-store.ts';
    (await import(path)).productTable.update({ busy: true });
  });
  const loader = modal.locator('[data-product-editor-loading]');
  await expect(loader).toBeVisible();
  await expect(modal.locator('.product-editor-ant-host')).toHaveAttribute('inert', '');
  expect(await loader.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })).toBe(true);
  await page.evaluate(async () => {
    const path = '/src/lib/products-table-store.ts';
    (await import(path)).productTable.update({ busy: false });
  });
  await expect(loader).toHaveCount(0);
  for (const [id, label] of [['product', 'Produkt'], ['sales', 'Sprzedaż i magazyn'], ['information', 'Informacje'], ['media', 'Media'], ['variants', 'Warianty'], ['relations', 'Relacje']]) {
    const tab = modal.getByRole('tab', { name: id === 'variants' ? /Warianty/ : label, exact: id !== 'variants' });
    await tab.click();
    await modal.getByRole('button', { name: 'Następny produkt', exact: true }).click();
    await expect(modal.locator('[data-editor-title]')).toHaveText('Produkt 2');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator(`[data-editor-panel="${id}"]`)).toBeVisible();
    await modal.getByRole('button', { name: 'Poprzedni produkt', exact: true }).click();
    await expect(modal.locator('[data-editor-title]')).toHaveText('Produkt 1');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator(`[data-editor-panel="${id}"]`)).toBeVisible();
  }
  await modal.getByRole('button', { name: 'Zapisz', exact: true }).click();
  const saveModal = page.locator('.product-save-ant-modal');
  await expect(saveModal).toBeVisible();
  await expect(saveModal.getByRole('button', { name: 'Gotowe', exact: true })).toBeEnabled();
  await saveModal.getByRole('button', { name: 'Gotowe', exact: true }).click();
  await expect(saveModal).toBeHidden();
  await modal.getByRole('button', { name: 'Następny produkt', exact: true }).click();
  await expect(modal.locator('[data-editor-title]')).toHaveText('Produkt 2');
});
