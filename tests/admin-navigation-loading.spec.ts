import { test, expect } from '@playwright/test';

test('switching between Orders, Products and Allegro preserves expanded groups and sidebar scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/zamowienia/lista');
  const sidebar = page.locator('#sidebar');
  const group = (name: string) => sidebar.locator('details').filter({ has: page.locator(`summary[title="${name}"]`) });
  await group('Produkty').locator('summary').click();
  await group('Allegro').locator('summary').click();
  const destinations = [
    '/admin/produkty/lista',
    '/admin/zamowienia/lista',
    '/admin/allegro/szablony-ofert',
    '/admin/allegro/ustawienia',
    '/admin/produkty/import-eksport',
    '/admin/integracje',
  ];
  for (const href of destinations) {
    const link = sidebar.locator(`a[href="${href}"]`);
    await link.scrollIntoViewIfNeeded();
    const scrollTop = await sidebar.evaluate(el => el.scrollTop);
    await link.click();
    await expect(page).toHaveURL(href);
    await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
    for (const name of ['Zamówienia', 'Produkty', 'Allegro']) {
      await expect(group(name)).toHaveAttribute('open', '');
    }
    expect(await sidebar.evaluate(el => el.scrollTop)).toBeCloseTo(scrollTop, 0);
    await expect(sidebar.locator('a[aria-current="page"]')).toHaveAttribute('href', href);
    await expect(page.locator('[data-page-loading]')).toBeHidden();
  }
  await group('Zamówienia').locator('summary').click();
  await page.reload();
  await expect(group('Zamówienia')).not.toHaveAttribute('open');
  await expect(group('Produkty')).toHaveAttribute('open', '');
});

test('Integrations keeps the static sidebar visible while authentication is pending', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/produkty/lista');
  await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
  let heldAuthentication = false;
  // Leave the new document in its real initial auth-pending state.
  await page.route('**/*AdminLayout*', async route => {
    if (route.request().resourceType() !== 'script') return route.continue();
    const response = await route.fetch();
    const source = await response.text();
    if (source.includes('async function loadAccount')) {
      heldAuthentication = true;
      await route.fulfill({ response, body: '/* Authentication intentionally pending in this test. */' });
    } else await route.fulfill({ response });
  });
  await page.locator('#sidebar a[href="/admin/integracje"]').click();
  await expect(page).toHaveURL('/admin/integracje');
  expect(heldAuthentication).toBe(true);
  await expect(page.locator('body')).toHaveClass(/auth-pending/);
  await expect(page.locator('#sidebar')).toBeVisible();
  await expect(page.locator('.page-shell')).toBeHidden();
  await expect(page.locator('[data-page-loading]')).toBeVisible();
  await expect(page.locator('#sidebar a[aria-current="page"]')).toHaveAttribute('href', '/admin/integracje');
  await page.screenshot({ path: 'test-results/integrations-auth-pending.png' });
});

test('navigation keeps the sidebar usable and replaces the overlay with a top bar', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin');
  await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
  await expect(page.locator('.page-loader')).toHaveCount(0);
  await page.locator('#sidebar-collapse').click();
  await expect(page.locator('#sidebar')).toHaveCSS('width', '80px');

  await page.evaluate(() => window.dispatchEvent(new Event('sellio:loading-start')));
  await expect(page.locator('[data-page-loading]')).toBeVisible();
  await expect(page.locator('[data-page-loading]')).toHaveCSS('height', '3px');
  await expect(page.locator('[data-page-loading]')).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('#sidebar')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('sellio:loading-end')));
  await expect(page.locator('[data-page-loading]')).toBeHidden();
  await page.locator('.sidebar-users-link').click();
  await expect(page).toHaveURL(/\/admin\/uzytkownicy$/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
  await expect(page.locator('[data-page-loading]')).toBeHidden();
  await page.locator('#sidebar-collapse').click();
  await expect(page.locator('#sidebar')).toHaveCSS('width', '280px');
  await page.locator('.theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#sidebar .brand').click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
  await expect(page.locator('[data-page-loading]')).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/uzytkownicy$/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#menu-open').click();
  await expect(page.locator('#sidebar')).toHaveClass(/is-open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sidebar')).not.toHaveClass(/is-open/);
  expect(errors).toEqual([]);
});
