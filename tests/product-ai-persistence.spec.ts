import { test, expect } from '@playwright/test';

test('generate, apply, save, reload preserves both AI descriptions', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const patched = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/, `$1
      if (String(input).endsWith('/ai/settings')) return Response.json({configured:true,serverReady:true,model:'fixture',prompt:'Opisz produkt',prompts:[]});
      if (String(input).endsWith('/ai/product-descriptions')) return Response.json({shortDescription:'<p>Krótki opis z testu trwałości.</p>',description:'<h2>Opis z testu trwałości</h2><p>Treść zapisana po zastosowaniu AI.</p>'});
    `);
    expect(patched).not.toBe(source);
    await route.fulfill({ response, body: patched });
  });
  await page.goto('/admin/produkty/lista');
  const product = page.getByRole('button', { name: 'Zestaw mebli ogrodowych Verona', exact: true });
  await product.click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.getByRole('button', { name: 'Generuj opis z AI', exact: true }).click();
  const modal = page.locator('.product-ai-modal');
  await modal.getByRole('button', { name: 'Generuj', exact: true }).click();
  await expect(modal.locator('[data-ai-long-preview]')).toContainText('Opis z testu trwałości');
  await modal.getByRole('button', { name: 'Zastosuj w edytorze' }).click();
  await expect(modal).not.toBeVisible();
  await expect(page.locator('[data-rich-editor="description"] [data-editor-visual]')).toContainText('Treść zapisana po zastosowaniu AI.');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect(page.getByText('Zapis zakończony.', { exact: true })).toBeVisible();
  await page.reload();
  await product.click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await expect(page.locator('[data-rich-editor="description"] [data-editor-visual]')).toContainText('Treść zapisana po zastosowaniu AI.');
  await expect(page.locator('[data-rich-editor="short_description"] [data-editor-visual]')).toHaveText('Krótki opis z testu trwałości.');
});
