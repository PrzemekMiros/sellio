import { test, expect } from '@playwright/test';

test('save modal uses animated token-colored Ant progress and handles completion and errors', async ({ page }) => {
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Zestaw mebli ogrodowych Verona', exact: true }).click();
  await expect(page.locator('.product-editor-ant-modal')).toBeVisible();
  const modal = page.locator('.product-save-ant-modal');
  for (const mode of ['light', 'dark']) {
    await page.evaluate(async mode => {
      document.documentElement.dataset.theme = mode;
      const path = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/src/lib/product-save-store.ts')).at(-1) || '/src/lib/product-save-store.ts';
      const { productSave } = await import(path);
      productSave.start('Produkt testowy');
    }, mode);
    await expect(modal).toBeVisible();
    // Wait for Ant's entrance animation to finish before comparing positions.
    await modal.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
    });
    const beforeScroll = await modal.boundingBox();
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(async () => {
      const box = await modal.boundingBox();
      return box && beforeScroll ? { x: box.x, y: box.y } : null;
    }).toEqual({ x: beforeScroll!.x, y: beforeScroll!.y });
    await expect(modal.locator('.ant-progress-status-active')).toBeVisible();
    const bar = modal.locator('.ant-progress-bg');
    await expect.poll(() => bar.evaluate(el => getComputedStyle(el, '::before').animationName)).not.toBe('none');
    await expect(modal.getByRole('button', { name: 'Gotowe' })).toBeDisabled();
    await expect.poll(async () => {
      const button = page.locator('.product-editor-ant-modal').getByRole('button', { name: 'Zapisz', exact: true });
      return (await bar.evaluate(el => getComputedStyle(el).backgroundColor)) === (await button.evaluate(el => getComputedStyle(el).backgroundColor));
    }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(modal).toBeVisible();
    await page.evaluate(async () => {
      const path = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/src/lib/product-save-store.ts')).at(-1) || '/src/lib/product-save-store.ts';
      (await import(path)).productSave.finish('Produkt testowy');
    });
    await expect(modal.locator('.ant-alert-success')).toBeVisible();
    await expect(modal.locator('.ant-progress-status-active')).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`save-${mode}.png`) });
    await modal.getByRole('button', { name: 'Gotowe' }).click();
    await expect(modal).toBeHidden();
  }
  await page.evaluate(async () => {
    const path = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/src/lib/product-save-store.ts')).at(-1) || '/src/lib/product-save-store.ts';
    (await import(path)).productSave.finish('Produkt testowy', 'Nie udało się połączyć ze sklepem.');
  });
  await expect(modal.locator('.ant-alert-error')).toContainText('Nie udało się połączyć ze sklepem.');
  await expect(modal.locator('.ant-progress-status-exception')).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await modal.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  }
  await modal.getByRole('button', { name: 'Gotowe' }).click();
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect(modal.locator('.ant-alert-success')).toBeVisible();
  await modal.getByRole('button', { name: 'Gotowe' }).click();
  await expect(page.locator('[data-editor-feedback]')).toBeEmpty();
});
