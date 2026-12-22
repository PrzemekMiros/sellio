import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  test(`help prose keeps its color and geometry through hydration: ${theme}`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('sellio-admin-theme', value), theme);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/src/components/HelpOverviewApp.tsx*', async route => { await gate; await route.continue(); });
    await page.goto('/demo/pomoc-i-kontakt', { waitUntil: 'commit' });
    const prose = page.locator('[data-help-overview] .ant-typography').filter({ hasText: /^Porządkuje sprzedaż/ });
    await expect(prose).toBeVisible();
    const measure = () => prose.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return { color: getComputedStyle(el).color, width: rect.width, height: rect.height, top: rect.top };
    });
    const before = await measure();
    const summary = page.getByText('Najważniejsze informacje i skróty do codziennej pracy.', { exact: true });
    const summaryColor = await summary.evaluate(el => getComputedStyle(el).color);
    release();
    await expect(page.locator('astro-island[component-url*="HelpOverviewApp"]')).not.toHaveAttribute('ssr');
    await expect.poll(measure).toEqual(before);
    await expect(summary).toHaveCSS('color', summaryColor);
    await expect(prose).toHaveCSS('color', summaryColor);
    await page.setViewportSize({ width: 375, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
