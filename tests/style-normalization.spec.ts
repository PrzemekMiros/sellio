import { expect, test } from '@playwright/test';

// Public pages omit Preflight and must retain their layout without hydration.
for (const width of [390, 768, 1440]) {
  test(`shared public styles render before JavaScript at ${width}px`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width, height: 1000 } });
    const page = await context.newPage();
    for (const route of ['/', '/funkcje', '/cennik', '/poradnik', '/polityka-prywatnosci']) {
      await page.goto(route);
      await expect(page.locator('.landing-nav')).toHaveCSS('height', width <= 760 ? '80px' : '96px');
      await expect(page.locator('.mobile-nav')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route).toBe(true);
      await expect(page.locator('h1').first()).toBeVisible();
      if (route === '/') {
        await expect(page.locator('.hero-channel-icons')).toHaveCSS('display', 'flex');
        await expect(page.locator('.sellio-cost-presets')).toHaveCSS('display', 'flex');
      }
      if (route === '/poradnik') {
        await expect(page.locator('.guide-featured')).toHaveCSS('display', 'grid');
        const article = await page.locator('.guide-featured').getAttribute('href');
        await page.goto(article!);
        await expect(page.locator('.entry-reading')).toHaveCSS('display', 'grid');
        await expect(page.locator('.entry-author')).toHaveCSS('display', 'flex');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
    await context.close();
  });
}

test('public mobile navigation keeps its hidden and open states', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellnexo-consent-v1', JSON.stringify({ version: 1, savedAt: Date.now(), preferences: false, analytics: false, marketing: false })));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/poradnik');
  const toggle = page.getByRole('button', { name: 'Otwórz menu', exact: true });
  const nav = page.locator('#landing-mobile');
  await expect(nav).toBeHidden();
  await toggle.click();
  await expect(nav).toBeVisible();
  await expect(nav).toHaveCSS('position', 'absolute');
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(toggle).toBeFocused();
});
