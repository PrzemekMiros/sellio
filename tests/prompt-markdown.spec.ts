import { test, expect } from '@playwright/test';

test('prompt preview renders Markdown without changing source or executing HTML', async ({ page }) => {
  await page.goto('/admin/produkty/lista/');
  // Open the existing dialog without invoking generation or saving product data.
  await page.locator('[data-ai-description-dialog]').evaluate((dialog: HTMLDialogElement) => dialog.showModal());
  const prompt = '# Rola\nJesteś **ekspertem**.\n- Metal\n- Technorattan\n```html\n<script>alert(1)</script>\n```\n<img src=x onerror=alert(1)>';
  const editor = page.locator('[data-ai-prompt]');
  await page.getByRole('button', { name: 'Edycja', exact: true }).click();
  await editor.fill(prompt);
  await page.getByRole('button', { name: 'Podgląd Markdown', exact: true }).click();
  const preview = page.locator('[data-prompt-markdown]');
  await expect(preview.locator('h3')).toHaveText('Rola');
  await expect(preview.locator('strong')).toHaveText('ekspertem');
  await expect(preview.locator('li')).toHaveCount(2);
  await expect(preview.locator('pre code')).toContainText('<script>alert(1)</script>');
  await expect(preview.locator('script,img')).toHaveCount(0);
  await expect(editor).toHaveValue(prompt);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await preview.evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
  }
  await page.screenshot({ path: 'test-results/prompt-markdown.png' });
  await page.getByRole('button', { name: 'Edycja', exact: true }).click();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue(prompt);
});
