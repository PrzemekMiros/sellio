import { test, expect } from '@playwright/test';

for (const width of [1440, 390]) {
  test(`dashboard metric skeleton preserves card heights at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
      export async function previewDatabase() { return Response.json([]); }
      export async function previewRequest(input) {
        if (new URL(input, location.origin).pathname.endsWith('/integrations/stores')) {
          window.__metricsWaiting = true;
          await new Promise(resolve => window.addEventListener('test:metrics-ready', resolve, {once:true}));
          return Response.json([]);
        }
        return Response.json({connected:false});
      }
    ` }));
    await page.goto('/admin');
    const metrics = page.locator('[data-dashboard-metrics]');
    await expect(metrics).toHaveAttribute('aria-busy', 'true');
    const cards = page.locator('[data-metric]');
    await expect(cards).toHaveCount(3);
    await expect(cards.first().locator('.ant-skeleton')).toBeVisible();
    const dimensions = () => cards.evaluateAll(nodes => nodes.map(node => ({
      height: node.getBoundingClientRect().height,
      statistic: node.querySelector('.ant-statistic')!.getBoundingClientRect().height,
    })));
    await page.waitForFunction(() => (window as any).__metricsWaiting === true);
    const loading = await dimensions();
    await page.evaluate(() => window.dispatchEvent(new Event('test:metrics-ready')));
    await expect(metrics).toHaveAttribute('aria-busy', 'false');
    await expect(cards.locator('.ant-skeleton')).toHaveCount(0);
    const loaded = await dimensions();
    loaded.forEach((card, index) => {
      expect(Math.abs(card.height - loading[index].height)).toBeLessThanOrEqual(1);
      expect(Math.abs(card.statistic - loading[index].statistic)).toBeLessThanOrEqual(1);
    });
  });
}
