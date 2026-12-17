import { test, expect } from '@playwright/test';

test('orders skeleton fits cells in both themes and keeps scrolling inside the table', async ({ page }) => {
  await page.route('**/*local-preview*', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'export const previewRequest = () => new Promise(() => {}); export const previewDatabase = previewRequest;',
  }));
  await page.goto('/demo/zamowienia/lista');
  // First-paint CSS is covered separately; measure the hydrated loading table here.
  await expect(page.locator('astro-island[component-url*="OrdersTable"][ssr]')).toHaveCount(0);
  await expect(page.locator('.orders-table-fallback')).toHaveCount(0);
  const skeleton = page.locator('.orders-skeleton-table');
  await expect(skeleton).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    for (const width of [320, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      const geometry = await skeleton.evaluate(root => ({
        tableFits: root.getBoundingClientRect().right <= innerWidth,
        rows: [...root.querySelectorAll('tr.ant-table-row')].map(row => row.getBoundingClientRect().height),
        placeholders: [...root.querySelectorAll('.ant-skeleton-input, .ant-skeleton-button')].map(el => {
          const box = el.getBoundingClientRect();
          const cell = el.closest('td')!.getBoundingClientRect();
          return { height: box.height, fits: box.left >= cell.left && box.right <= cell.right };
        }),
      }));
      expect(geometry.tableFits, `table containment at ${width}px (${theme})`).toBe(true);
      expect(geometry.rows).toHaveLength(8);
      expect(geometry.rows, `row heights at ${width}px (${theme})`).toEqual(Array(8).fill(80));
      expect(geometry.placeholders.length).toBeGreaterThan(0);
      expect(geometry.placeholders.every(item => item.fits && item.height <= 24)).toBe(true);
    }
    await skeleton.screenshot({ path: `test-results/orders-skeleton-${theme}.png` });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await skeleton.locator('.ant-skeleton-input').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});
