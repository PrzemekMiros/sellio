import { test, expect } from '@playwright/test';

test('demo product photo upload persists after reloading the editor', async ({ page }) => {
  await page.goto('/demo/produkty/lista');
  const product = page.getByRole('button', { name: 'Donica tarasowa z wlokna szklanego 5', exact: true });
  await product.click();
  await page.getByRole('tab', { name: 'Media', exact: true }).click();
  await expect(page.locator('[data-media-upload-label] button')).toBeVisible();
  await page.locator('[data-media-upload]').setInputFiles({
    name: 'test-photo.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLuoAAAAASUVORK5CYII=', 'base64'),
  });
  await expect(page.locator('[data-media-feedback]')).toContainText('Zdjęcia wgrano');
  await expect(page.locator('[data-editor-media] img[alt="test-photo.png"]')).toBeVisible();
  await page.reload();
  await product.click();
  await page.getByRole('tab', { name: 'Media', exact: true }).click();
  await expect(page.locator('[data-editor-media] img[alt="test-photo.png"]')).toBeVisible();
});
