import { test, expect } from '@playwright/test';

for (const width of [375, 1440]) {
  test(`packing first paint keeps controls in place at ${width}px`, async ({ browser }) => {
    const positions = async (page: import('@playwright/test').Page) => page.locator('.packing-app').evaluate(root =>
      ['.packing-toolbar', '.packing-summary', '.packing-filters', '.packing-actions'].map(selector => {
        const box = root.querySelector(selector)!.getBoundingClientRect();
        return { y: box.y, height: box.height };
      }));
    const staticContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width, height: 1000 } });
    const staticPage = await staticContext.newPage();
    await staticPage.goto('/demo/pakowanie/');
    await expect(staticPage.locator('.packing-app .ant-alert')).toContainText('Tryb demonstracyjny');
    const before = await positions(staticPage);
    expect(await staticPage.locator('.packing-summary .ant-card').first().evaluate(el => getComputedStyle(el).borderTopStyle)).toBe('solid');

    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/demo/pakowanie/');
    await expect(page.locator('.packing-app')).toHaveAttribute('aria-busy', 'false');
    const after = await positions(page);
    after.forEach((box, index) => {
      expect(Math.abs(box.y - before[index].y)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - before[index].height)).toBeLessThanOrEqual(1);
    });
    // Track removals even if the local demo refresh finishes between two frames.
    await page.locator('.packing-workspace').evaluate(root => {
      (window as any).removedPackingRows = false;
      new MutationObserver(records => {
        if (records.some(record => [...record.removedNodes].some(node => node instanceof Element && (node.matches('.ant-table-row') || node.querySelector('.ant-table-row'))))) {
          (window as any).removedPackingRows = true;
        }
      }).observe(root, { childList: true, subtree: true });
    });
    await page.getByRole('button', { name: 'Odśwież', exact: true }).click();
    await expect(page.locator('.packing-app')).toHaveAttribute('aria-busy', 'false');
    expect(await page.evaluate(() => (window as any).removedPackingRows)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await staticContext.close();
    await context.close();
  });
}
