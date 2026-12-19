import { test, expect } from '@playwright/test';

test('message tabs update URLs and preserve drafts through browser history', async ({ page }) => {
  await page.goto('/demo/wiadomosci/allegro');
  await page.locator('#am-reply').fill('Allegro draft');
  await page.getByRole('tab', { name: 'eBay', exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/wiadomosci\/ebay$/);
  await page.locator('#ebay-reply').fill('eBay draft');
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Allegro', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#am-reply')).toHaveValue('Allegro draft');
  await page.goForward();
  await expect(page.getByRole('tab', { name: 'eBay', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#ebay-reply')).toHaveValue('eBay draft');
  await page.reload();
  await expect(page.locator('#ebay-reply')).toBeVisible();
  await page.goto('/demo/wiadomosci');
  await expect(page).toHaveURL(/\/demo\/wiadomosci\/ebay$/);
  await expect(page.locator('#ebay-reply')).toBeVisible();
});

for (const base of ['demo', 'admin']) {
  for (const channel of ['allegro', 'ebay']) {
    test(`${base}/${channel} renders the selected tab before hydration`, async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      const response = await page.goto(`http://localhost:4321/${base}/wiadomosci/${channel}`);
      expect(response?.status()).toBe(200);
      // The auth guard hides the shell until JavaScript runs; inspect its SSR markup.
      await expect(page.locator('[role="tab"]').filter({ hasText: channel === 'ebay' ? /^eBay$/ : /^Allegro$/ })).toHaveAttribute('aria-selected', 'true');
      await context.close();
    });
  }
}
