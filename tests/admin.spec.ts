import { test, expect } from '@playwright/test';
import { completedModuleSlugs, menuModules, modules } from '../src/config/modules';

test('sidebar zwija się do ikon i zapamiętuje stan', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin');
  const sidebar = page.locator('#sidebar');
  const shell = page.locator('.page-shell');
  const toggle = page.getByRole('button', { name: 'Zwiń menu boczne' });
  await expect(sidebar).toHaveCSS('width', '280px');
  await toggle.click();
  await expect(sidebar).toHaveCSS('width', '80px');
  await expect(page.locator('.nav-link svg').first()).toBeVisible();
  await expect(shell).toHaveCSS('margin-left', '80px');
  await expect(page.getByRole('button', { name: 'Rozwiń menu boczne' })).toBeVisible();
  await page.reload();
  await expect(sidebar).toHaveCSS('width', '80px');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Rozwiń menu boczne' })).toBeHidden();
});

test('pulpit, wszystkie adresy, odświeżenie i aktywne menu', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/admin');
  const mainNavigation = page.getByRole('navigation', { name: 'Nawigacja główna' });
  await expect(mainNavigation.locator('a')).toHaveCount(menuModules.length);
  await expect(page.locator('.metric-value')).toHaveText(['1', '1', '0']);
  await expect(page.locator('[data-dashboard-metrics]')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('[data-recent-orders]')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.recent-order')).toHaveCount(2);
  await expect(page.locator('.recent-order-number')).toHaveText(['#TEST-101', '#TEST-102']);
  await expect(page.locator('.recent-order-channel')).toHaveText(['WooCommerce', 'WooCommerce']);
  await expect(page.locator('.recent-order-status')).toHaveText(['W realizacji', 'Oczekuje']);
  await expect(page.locator('[data-orders-count]')).toHaveText('2');
  await expect(page.locator('.recent-order').first()).toHaveCSS('display', 'grid');
  await expect(page.locator('.recent-order-status').first()).toHaveCSS('border-radius', '999px');
  await expect(page.locator('.recent-order-number').first()).toHaveCSS('font-size', '12px');
  await page.locator('.recent-order').first().click();
  await expect(page).toHaveURL('/admin/zamowienia/lista?order=101&store=wp_local');
  await expect(page.getByRole('dialog')).toContainText('Zamówienie #TEST-101');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/admin/zamowienia/lista');
  for (const module of menuModules) {
    const link = mainNavigation.locator(`a[href="${module.href}"]`);
    if (!(await link.isVisible())) await mainNavigation.locator('details').filter({ has: page.locator(`a[href="${module.href}"]`) }).locator('summary').click();
    await link.click();
    await expect(page).toHaveURL(module.href);
    await expect(page.locator('nav [aria-current="page"]')).toHaveText(module.name);
    const response = await page.goto(module.href);
    expect(response?.status()).toBe(200);
    await page.reload();
    await expect(page.locator('nav [aria-current="page"]')).toHaveText(module.name);
    if (module.slug && !completedModuleSlugs.has(module.slug)) {
      await expect(page.locator('main h1')).toHaveText(module.name);
      await expect(page.locator('.module-placeholder .neutral-badge')).toHaveText('W przygotowaniu');
      await expect(page.locator('main button, main input, main table')).toHaveCount(0);
    }
  }
  for (const module of modules.filter(item => !menuModules.some(current => current.href === item.href))) {
    expect((await page.goto(module.href))?.status()).toBe(200);
    await expect(page.locator('main h1')).toHaveText(module.name);
  }
  expect(errors).toEqual([]);
});

test('mobilne menu: klawiatura, pułapka fokusu, Escape, nawigacja i rozmiary', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  const open = page.getByRole('button', { name: 'Otwórz menu' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Zamknij menu' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('link', { name: 'Sellio - pulpit' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('nav summary').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Sellio - pulpit' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.click();
  const orders = page.locator('summary').filter({ hasText: 'Zamówienia' });
  await orders.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Lista zamówień', exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/admin/zamowienia/lista');
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.click();
  await page.getByRole('link', { name: 'Integracje', exact: true }).click();
  await expect(page).toHaveURL('/admin/integracje');
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.integration-card')).toHaveCount(4);
  await open.click();
  await page.locator('#sidebar-overlay').click({ position: { x: 350, y: 300 } });
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/admin', '/admin/integracje']) {
      await page.goto(route);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto('/admin');
  await page.screenshot({ path: 'test-results/dashboard-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.screenshot({ path: 'test-results/dashboard-mobile.png', fullPage: true, animations: 'disabled' });
});

test('wybór integracji otwiera popup i właściwy konfigurator', async ({ page }) => {
  await page.goto('/admin/integracje');
  await page.getByRole('button', { name: 'Dodaj integrację' }).click();
  const picker = page.getByRole('dialog', { name: 'Wybierz system do połączenia' });
  await expect(picker).toBeVisible();
  await expect(picker.locator('[data-integration-choice]')).toHaveCount(13);
  await page.screenshot({ path: 'test-results/integration-picker.png', fullPage: true });
  await picker.getByRole('searchbox', { name: 'Szukaj integracji' }).fill('InPost');
  await expect(picker.locator('[data-integration-choice]:visible')).toHaveCount(1);
  await picker.getByRole('button', { name: /InPost/ }).click();
  await expect(picker.getByRole('status')).toContainText('dostępna wkrótce');
  await picker.getByRole('searchbox', { name: 'Szukaj integracji' }).fill('WooCommerce');
  await picker.getByRole('button', { name: /WooCommerce/ }).click();
  await expect(page.getByRole('dialog', { name: 'Połącz WooCommerce' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Połącz WooCommerce' }).getByRole('button', { name: 'Zamknij konfigurację' }).click();
  await page.getByRole('button', { name: 'Dodaj integrację' }).click();
  await picker.getByRole('searchbox', { name: 'Szukaj integracji' }).fill('PrestaShop');
  await picker.getByRole('button', { name: /PrestaShop/ }).click();
  await expect(page.getByRole('dialog', { name: 'Połącz PrestaShop' })).toBeVisible();
});

test('widok integracji pokazuje wyłącznie aktualnie zapisane połączenia', async ({ page }) => {
  await page.goto('/admin/integracje');
  const table = page.locator('[data-current-integrations]');
  await expect(table).toContainText('Sklep testowy');
  await expect(table).toContainText('WooCommerce');
  await expect(table).not.toContainText('Allegro');
  await expect(page.locator('[data-current-integration-nodes] .integration-node')).toHaveCount(1);
});
