import { test, expect } from '@playwright/test';
test('documentation navigation, search, copy and responsive layout', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/docs/');
  await page.locator('[data-consent-action=reject]').click();
  await page.getByRole('searchbox').fill('sandbox');
  await expect(page.locator('#search-results')).toBeVisible();
  await page.locator('#search-results').getByRole('link', { name: 'Integracja z eBay' }).click();
  await expect(page).toHaveURL(/#ebay$/);
  await page.getByRole('button', { name: 'Kopiuj przykład 1', exact: true }).click();
  await expect(page.locator('.copy-feedback').first()).toHaveText('Skopiowano');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/v1/connector/connection');
  await page.getByRole('searchbox').fill('zzzznonexistent');
  await expect(page.locator('#search-status')).toContainText('Brak wyników');
  await page.keyboard.press('Escape');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('button', { name: 'Spis treści', exact: true }).click();
  await page.locator('.sidebar-group').getByRole('link', { name: 'Zadania i ponowienia' }).click();
  await expect(page).toHaveURL(/#zadania$/);
  await expect(page.locator('.docs-sidebar')).toBeHidden();
  await page.getByRole('searchbox').fill('');
  await page.evaluate(() => scrollTo(0,0));
  await page.screenshot({path:'test-results/docs-mobile.png'});
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => scrollTo(0,0));
  await page.screenshot({path:'test-results/docs-desktop.png'});
});
