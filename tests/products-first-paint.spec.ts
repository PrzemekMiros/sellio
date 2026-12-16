import { test, expect } from '@playwright/test';

// Set PRODUCTS_TEST_URL to an Astro preview URL to check production CSS hashes.
test.use({ baseURL: process.env.PRODUCTS_TEST_URL || 'http://localhost:4321' });

for (const width of [1920, 1024, 768, 320]) {
  test(`styled product skeleton before JS and through hydration at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1080 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /hydration|matching|Minified React error/i.test(message.text())) errors.push(message.text());
    });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      if (/\/ProductsTable(?:\.[^/]+\.js|\.tsx)(?:\?|$)/.test(route.request().url())) await gate;
      await route.continue();
    });
    await page.goto('/demo/produkty/lista/', { waitUntil: 'commit' });
    const table = page.locator('[data-products-table]');
    await expect(table).toBeVisible();
    await expect(table).toHaveCount(1);
    await expect(table.locator('.ant-table-thead')).toHaveCount(1);
    await expect(page.locator('[data-products-skeleton-row]')).toHaveCount(6);
    await expect(page.locator('[data-products-filters]')).toHaveCSS('display', 'grid');
    await expect(page.locator('[data-products-actions]')).toHaveCSS('display', 'flex');
    await expect(page.locator('.products-warehouse-select .ant-select-selector')).toHaveCSS('border-top-width', '1px');
    await expect(page.locator('.products-warehouse-select .ant-select-selector')).toHaveCSS('display', 'flex');
    await expect(page.locator('[data-products-table] .ant-table-measure-row')).toHaveCSS('visibility', 'collapse');
    await expect(table.locator('.ant-table-thead th').nth(1)).toHaveCSS('text-align', 'start');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `test-results/products-ssr-${width}.png` });
    await page.evaluate(() => {
      (window as any).badProductFrames = [];
      const sample = () => {
        const tables = document.querySelectorAll('[data-products-table]');
        const selector = document.querySelector('.products-warehouse-select .ant-select-selector');
        const filters = document.querySelector('[data-products-filters]');
        if (tables.length !== 1 || !selector || getComputedStyle(selector).borderTopWidth !== '1px' || !filters || getComputedStyle(filters).display !== 'grid') {
          (window as any).badProductFrames.push({ tables: tables.length, border: selector && getComputedStyle(selector).borderTopWidth });
        }
        (window as any).productFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    release();
    await expect(page.locator('astro-island[component-url*="ProductsTable"][ssr]')).toHaveCount(0);
    await expect(page.getByLabel('Filtruj produkty', { exact: true })).toBeEnabled();
    await expect(table.locator('.ant-table-row').first()).toBeVisible();
    await expect(page.locator('[data-products-skeleton-row]')).toHaveCount(0);
    await expect(page.locator('[data-products-filters]')).toHaveCSS('display', 'grid');
    await expect(page.locator('[data-products-actions]')).toHaveCSS('display', 'flex');
    await expect(table.locator('.products-title-cell .ant-btn-link').first()).toHaveCSS('border-top-width', '0px');
    await expect(table.locator('.products-title-cell .h-10').first()).toHaveCSS('width', '40px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(await page.evaluate(() => {
      cancelAnimationFrame((window as any).productFrame);
      return (window as any).badProductFrames;
    })).toEqual([]);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `test-results/products-hydrated-${width}.png` });
  });
}
