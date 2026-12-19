import { test, expect } from '@playwright/test';

for (const mode of ['light', 'dark']) {
  test(`offer skeleton stays visible and aligned in ${mode}`, async ({ page }) => {
    await page.addInitScript(mode => localStorage.setItem('sellio-admin-theme', mode), mode);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/src/lib/local-preview.ts*', async route => { await pending; await route.continue(); });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/demo/allegro/oferty');
    await expect(page.locator('[data-offers-boot]')).toHaveCount(0);
    const table = page.locator('[data-offers-table]');
    await expect(table).toHaveAttribute('aria-busy', 'true');
    const row = table.locator('[data-offers-skeleton-row]').first();
    const cells = row.locator('td');
    await expect(cells).toHaveCount(7);
    for (const shape of await row.locator('.offers-skeleton').all()) {
      await expect(shape).toBeVisible();
      const box = await shape.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(10);
      expect(box!.width).toBeGreaterThanOrEqual(16);
    }
    await expect(row.locator('.offers-skeleton-image')).toHaveCSS('height', '44px');
    const imageWidth = (await row.locator('.offers-skeleton-image').boundingBox())!.width;
    const rowHeight = (await row.boundingBox())!.height;
    const headerWidths = await table.locator('thead th').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width));
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 390) {
        expect((await cells.nth(2).boundingBox())!.width).toBeGreaterThan(120);
        await expect(cells.nth(4)).toBeVisible();
        const price = (await cells.nth(4).boundingBox())!;
        expect(price.x + price.width).toBeLessThanOrEqual(width);
      }
      await page.screenshot({ path: test.info().outputPath(`skeleton-${mode}-${width}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    release();
    await expect(table).toHaveAttribute('aria-busy', 'false');
    await expect(table.locator('.offers-skeleton')).toHaveCount(0);
    const loadedWidths = await table.locator('thead th').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width));
    expect(loadedWidths).toEqual(headerWidths);
    const loadedImageWidth = (await table.locator('.offer-thumbnail').first().boundingBox())!.width;
    expect(loadedImageWidth).toBeCloseTo(imageWidth, 0);
    const loadedHeight = (await table.locator('tbody .ant-table-row').first().boundingBox())!.height;
    expect(Math.abs(loadedHeight - rowHeight)).toBeLessThanOrEqual(2);
  });
}



