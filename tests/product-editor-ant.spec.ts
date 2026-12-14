import { test, expect } from '@playwright/test';

test('both description editors expose headings, paragraphs and working lists', async ({ page }) => {
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  for (const name of ['short_description', 'description']) {
    const editor = page.locator(`[data-rich-editor="${name}"]`);
    const visual = editor.locator('[data-editor-visual]');
    await expect(editor.getByRole('combobox', { name: 'Format tekstu' })).toHaveCount(0);
    for (const [label, tag] of [['Nagłówek H2', 'h2'], ['Nagłówek H3', 'h3'], ['Akapit P', 'p'], ['Lista punktowana', 'ul'], ['Lista numerowana', 'ol']]) {
      await visual.click();
      await page.keyboard.press('Control+Home');
      await editor.getByRole('button', { name: label, exact: true }).click();
      await expect(visual.locator(tag)).toHaveCount(1);
    }
  }
});

test('popup controls have consistent Ant sizing across tabs and themes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  const modal = page.locator('.product-editor-ant-modal');
  for (const mode of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
    for (const tab of ['Produkt', 'Sprzedaż i magazyn', 'Informacje', 'Media', 'Warianty', 'Relacje']) {
      await modal.getByRole('tab', { name: tab === 'Warianty' ? /Warianty/ : tab, exact: tab !== 'Warianty' }).click();
      const inputs = modal.locator('.ant-input:visible:not(textarea), .information-context .ant-select-selector:visible, .sales-prices-grid .ant-select-selector:visible');
      for (const input of await inputs.all()) {
        await expect(input).toHaveCSS('height', '40px');
      }
      await expect(modal.getByRole('button', { name: 'Zapisz', exact: true })).toBeVisible();
    }
    await modal.getByRole('tab', { name: 'Produkt', exact: true }).click();
    const checkbox = modal.locator('.ant-checkbox-wrapper');
    await expect(checkbox).toHaveCSS('display', 'inline-flex');
    await expect(checkbox.locator('input')).toBeChecked();
    await page.screenshot({ path: test.info().outputPath(`fields-${mode}.png`) });
  }
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const panel of ['product', 'sales', 'information', 'media', 'variants', 'relations']) {
      await page.evaluate(id => window.dispatchEvent(new CustomEvent('product-editor:select-tab', { detail: id })), panel);
      await expect(modal.locator(`[data-editor-panel="${panel}"]`)).toBeVisible();
      const overflow = await modal.locator('.product-editor-content').evaluate(el => el.scrollWidth - el.clientWidth);
      expect(overflow, `${panel} at ${width}px`).toBeLessThanOrEqual(1);
      if (width === 320 || width === 1440) await page.screenshot({ path: test.info().outputPath(`${panel}-${width}.png`) });
    }
  }
});

test('Ant editor tabs, tools and save preserve product data', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  const modal = page.locator('.product-editor-ant-modal');
  await expect(modal.locator('.ant-tabs')).toBeVisible();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  const editor = page.locator('[data-rich-editor="description"]');
  await expect(editor.getByRole('button', { name: 'Pogrubienie', exact: true }).locator('.anticon')).toBeVisible();
  await expect(modal.locator('button.button, button.icon-button')).toHaveCount(0);
  await editor.getByRole('button', { name: 'HTML', exact: true }).click();
  await editor.locator('textarea').fill('<p>Opis po migracji Ant.</p>');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1') || '{}').products?.[0]?.description)).toContain('Opis po migracji Ant.');
  await page.reload();
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  await expect(page.locator('input[name="sku"]')).toHaveValue('DEMO-LED');
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await expect(editor.locator('[data-editor-visual]')).toHaveText('Opis po migracji Ant.');
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await expect(modal.getByRole('button', { name: 'Zapisz', exact: true })).toBeVisible();
  }
  await page.screenshot({ path: test.info().outputPath('product-editor-ant.png'), fullPage: false });
  expect(errors).toEqual([]);
});
