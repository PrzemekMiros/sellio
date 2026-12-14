import { test, expect } from '@playwright/test';

test.use({ baseURL: process.env.ACCOUNT_TEST_URL || 'http://localhost:4321' });
for (const width of [1440, 320]) {
  test(`account headings remain stable through hydration at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      if (/\/AccountSettingsApp(?:\.[^/]+\.js|\.tsx)(?:\?|$)/.test(route.request().url())) await gate;
      await route.continue();
    });
    await page.goto(`${process.env.ACCOUNT_TEST_URL ? '/demo' : '/admin'}/ustawienia/dane-konta/`, { waitUntil: 'commit' });
    const heading = page.locator('.account-ant-grid .ant-card-head-title').first();
    await expect(heading).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      const read = () => [...document.querySelectorAll('.account-ant-grid .ant-card-head-title')].map(element => {
        const head = element.closest('.ant-card-head')!.getBoundingClientRect();
        const text = [...element.querySelectorAll('span')].find(el => el.textContent === 'Dane konta' || el.textContent === 'Zmiana hasła')!;
        const rect = text.getBoundingClientRect();
        const space = element.querySelector('.ant-space');
        return { x: rect.x - head.x, y: rect.y - head.y, height: rect.height, headHeight: head.height, display: space && getComputedStyle(space).display, gap: space && getComputedStyle(space).gap };
      });
      const initial = read();
      (window as any).headingFrames = { initial, changed: [] };
      const sample = () => {
        const current = read();
        if (JSON.stringify(current) !== JSON.stringify(initial) && (window as any).headingFrames.changed.length < 5) (window as any).headingFrames.changed.push(current);
        (window as any).headingFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    await page.screenshot({ path: `test-results/account-title-before-${width}.png` });
    release();
    await expect(page.getByLabel('Imię i nazwisko', { exact: true })).toHaveValue('Podgląd lokalny');
    await page.waitForTimeout(500);
    const frames = await page.evaluate(() => { cancelAnimationFrame((window as any).headingFrame); return (window as any).headingFrames; });
    await page.screenshot({ path: `test-results/account-title-after-${width}.png` });
    expect(frames.changed, JSON.stringify(frames)).toEqual([]);
  });
}
