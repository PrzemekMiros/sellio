import { test, expect } from '@playwright/test';
test.use({ baseURL: process.env.ACTIVITY_TEST_URL || 'http://localhost:4321' });
for (const width of [1440, 1024, 320]) {
  test(`history search stable while loading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      if (/\/ActivityHistory(?:\.[^/]+\.js|\.tsx)(?:\?|$)/.test(route.request().url())) await gate;
      if (route.request().url().includes('/v1/admin/activity')) return route.fulfill({ json: { events: [] } });
      await route.continue();
    });
    await page.goto('/demo/historia-i-logi/', { waitUntil: 'commit' });
    await expect(page.getByLabel('Szukaj w historii', { exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      const read = () => {
        const toolbar = document.querySelector('.activity-history-ant-toolbar')!.getBoundingClientRect();
        const input = document.querySelector<HTMLInputElement>('[aria-label="Szukaj w historii"]')!;
        const wrapper = input.closest('.ant-input-affix-wrapper')!.getBoundingClientRect();
        return { x: wrapper.x - toolbar.x, y: wrapper.y - toolbar.y, width: wrapper.width, height: wrapper.height, inputHeight: input.getBoundingClientRect().height };
      };
      (window as any).searchInitial = read();
      (window as any).searchChanges = [];
      const sample = () => {
        const current = read();
        if (JSON.stringify(current) !== JSON.stringify((window as any).searchInitial) && (window as any).searchChanges.length < 5) (window as any).searchChanges.push(current);
        (window as any).searchFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    release();
    await expect(page.locator('.activity-history-fallback')).toHaveCount(0);
    await expect(page.locator('.activity-history-ant-toolbar .ant-btn-loading')).toHaveCount(0);
    await page.waitForTimeout(500);
    const result = await page.evaluate(() => { cancelAnimationFrame((window as any).searchFrame); return { initial: (window as any).searchInitial, changes: (window as any).searchChanges }; });
    await page.screenshot({ path: `test-results/history-search-${width}.png` });
    expect(result.changes, JSON.stringify(result)).toEqual([]);
    await page.getByLabel('Szukaj w historii', { exact: true }).fill('produkt');
    await expect(page.getByLabel('Szukaj w historii', { exact: true })).toHaveValue('produkt');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}
