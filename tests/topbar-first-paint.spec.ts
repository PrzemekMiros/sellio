import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) for (const width of [1440, 768, 320]) {
  test(`topbar geometry survives hydration: ${theme}, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript(theme => localStorage.setItem('sellio-admin-theme', theme), theme);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/src/components/AdminTopbarActions.tsx', async route => { await gate; await route.continue(); });
    await page.goto('/demo/produkty/lista/', { waitUntil: 'domcontentloaded' });
    const geometry = () => page.locator('.admin-topbar-actions').evaluate(element => [element, ...element.querySelectorAll('button')].map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    }));
    const before = await geometry();
    release();
    await expect(page.locator('[data-user-name]')).toHaveText('Panel demonstracyjny');
    await expect.poll(geometry).toEqual(before);
    expect(before[0].height).toBe(36);
    expect(before.slice(1).every(rect => rect.width === 36 && rect.height === 36)).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  });
}
