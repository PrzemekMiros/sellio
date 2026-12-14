import { test, expect } from '@playwright/test';

test.use({ baseURL: process.env.PRODUCTS_TEST_URL || 'http://localhost:4321' });

for (const width of [1920, 768, 320]) {
  test(`AI settings remain styled through hydration at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1080 });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      if (/\/AIDescriptionSettingsApp(?:\.[^/]+\.js|\.tsx)(?:\?|$)/.test(route.request().url())) await gate;
      await route.continue();
    });
    await page.goto('/demo/model-opisow-ai/', { waitUntil: 'commit' });
    const form = page.locator('[data-ai-settings-form]');
    await expect(form).toBeVisible();
    await expect(form).toHaveCount(1);
    await expect(page.locator('.ai-security-card')).toHaveCSS('border-top-width', '1px');
    await expect(form.locator('.ant-row').first()).toHaveCSS('display', 'flex');
    await expect(form.locator('.ant-input-password')).toHaveCSS('border-top-width', '1px');
    const mainCardHead = page.locator('.ai-settings-card').first().locator('.ant-card-head');
    await expect(mainCardHead).toHaveCSS('min-height', '62px');
    expect(await mainCardHead.evaluate(element => element.getBoundingClientRect().height)).toBe(62);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `test-results/ai-settings-ssr-${width}.png` });
    await page.evaluate(() => {
      (window as any).badAIFrames = [];
      const sample = () => {
        const card = document.querySelector('.ai-security-card');
        const head = document.querySelector('.ai-settings-card .ant-card-head');
        if (!card || getComputedStyle(card).borderTopWidth !== '1px' || document.querySelectorAll('[data-ai-settings-form]').length !== 1 || !head || Math.round(head.getBoundingClientRect().height) !== 62) (window as any).badAIFrames.push('unstyled, jumping or duplicate');
        (window as any).aiFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    release();
    await expect(page.locator('astro-island[component-url*="AIDescriptionSettingsApp"][ssr]')).toHaveCount(0);
    await expect(page.locator('.ai-settings-app')).toHaveAttribute('aria-busy', 'false');
    expect(await page.evaluate(() => {
      cancelAnimationFrame((window as any).aiFrame);
      return (window as any).badAIFrames;
    })).toEqual([]);
    expect(errors).toEqual([]);
    await expect(form.locator('.ant-input-password')).toHaveCSS('border-top-width', '1px');
    await page.screenshot({ path: `test-results/ai-settings-hydrated-${width}.png` });
  });
}
