import { confirmListingSettings } from './allegro-listing-settings';
import { test, expect, type Page } from '@playwright/test';

const user = { id: 'user-1', email: 'seller@example.com', user_metadata: { full_name: 'Test Seller' }, aud: 'authenticated', created_at: '2026-01-01T00:00:00Z' };
function session(expired = false) {
  const exp = Math.floor(Date.now() / 1000) + (expired ? -3600 : 3600);
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  return { access_token: token, refresh_token: expired ? 'old-refresh' : 'new-refresh', expires_at: exp, expires_in: 3600, token_type: 'bearer', user };
}
const store = { id: 'store-row', external_id: 'wp_test', name: 'Test store', site_url: 'https://shop.example.com', credentials: { backend_url: 'http://localhost:4323' } };
for (const path of ['/admin/allegro/oferty/', '/admin/allegro/wystawianie/', '/admin/produkty/lista/']) {
  for (const fail of [false, true]) {
    test(`local skeleton separates navigation from API ${path} error=${fail}`, async ({ page }) => {
      await setup(page);
      await page.unroute('**/v1/admin/wordpress/stores/wp_test/products?**');
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      let held = 0;
      await page.route('**/v1/admin/**', async route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/v1/admin/integrations/stores') return route.fulfill({ json: [{ ...store, provider: 'woocommerce' }] });
        if (url.pathname === '/v1/admin/allegro/status') return route.fulfill({ json: { connected: false } });
        if (url.pathname.endsWith('/templates')) return route.fulfill({ json: { templates: [] } });
        if (url.pathname.endsWith('/drafts')) return route.fulfill({ json: { drafts: [] } });
        held++;
        await gate;
        return route.fulfill({ status: fail ? 400 : 200, json: fail ? { error: 'Testowy błąd danych' } : { offers: [], products: [], total: 0, totalCount: 0 } });
      });
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(path);
      await expect.poll(() => held).toBeGreaterThan(0);
      await expect(page.locator('.page-shell')).toBeVisible();
      const loading = page.locator(path.includes('/produkty/') ? '[data-products-skeleton-row]' : '[data-data-skeleton]').first();
      await expect(loading).toBeVisible();
      await expect(page.locator('[data-page-loading]')).toBeHidden();
      await page.locator('.theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      if (path.includes('/produkty/')) {
        await expect(page.locator('[data-products-skeleton-row]')).toHaveCount(6);
        await expect(page.locator('[data-products-boot-progress]')).toBeVisible();
        await expect(page.getByRole('columnheader', { name: 'Produkt', exact: true })).toBeVisible();
        await expect(page.locator('[data-products-table]')).toHaveAttribute('aria-busy', 'true');
        const placeholder = page.locator('[data-products-skeleton-row] span').first();
        await expect.poll(() => placeholder.evaluate(el => getComputedStyle(el).animationName)).toBe('pulse');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect.poll(() => placeholder.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
        await page.screenshot({ path: `test-results/products-skeleton-${fail}.png` });
        await page.setViewportSize({ width: 390, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      }
      await page.screenshot({ path: `test-results/skeleton-${path.split('/').filter(Boolean).join('-')}-${fail}.png` });
      release();
      await expect(loading).toBeHidden();
      if (path.includes('/produkty/')) {
        await expect(page.locator('[data-products-table]')).toHaveAttribute('aria-busy', 'false');
        await expect(page.locator('[data-products-boot-progress]')).toHaveCount(0);
      }
      if (fail) await expect(page.locator('main')).toContainText('Testowy błąd danych');
      await expect(page.locator('[data-page-loading]')).toBeHidden();
      expect(errors).toEqual([]);
    });
  }
}
test('integration picker keeps light cards and scrolls inside the viewport', async ({ page }) => {
  await setup(page);
  await page.goto('/admin/integracje');
  await page.getByRole('button', { name: 'Dodaj integrację' }).click();
  const picker = page.locator('#integration-picker');
  const grid = picker.locator('.integration-picker-grid');
  await expect(picker).toBeVisible();
  expect(await picker.locator('.integration-choice').first().evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await grid.hover();
    const pageScroll = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 1800);
    await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
    const box = await picker.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(740);
    await grid.evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: `test-results/integration-picker-${width}.png` });
  }
  await picker.getByRole('searchbox').fill('slack');
  await expect(picker.locator('.integration-choice:visible')).toHaveCount(1);
  await picker.getByRole('button', { name: 'Zamknij', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(picker).not.toBeVisible();
});

test('one branded loader covers the panel until the session is verified', async ({ page }) => {
  await setup(page);
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/auth/v1/user', async route => {
    await ready;
    await route.fulfill({ json: user });
  });
  await page.goto('/admin/ustawienia');
  await expect(page.locator('.page-loader')).toHaveCount(1);
  await expect(page.locator('.page-loader')).toBeVisible();
  await expect(page.locator('[data-page-loading]')).toHaveCount(0);
  await expect(page.locator('.page-shell')).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.body, '::before').content)).toBe('none');
  await page.screenshot({ path: 'test-results/single-preloader.png' });
  release();
  await expect(page.locator('.page-loader')).toBeHidden();
  await expect(page.locator('.page-shell')).toBeVisible();
});

test('owner account deletion requires confirmation, handles failures and clears the session', async ({ page }) => {
  await setup(page);
  let deletes = 0;
  let fail = true;
  await page.route('**/api/account', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { canDelete: true, email: user.email } });
    deletes++;
    expect(route.request().postDataJSON()).toEqual({ email: user.email, confirmation: 'DELETE_MY_ACCOUNT' });
    return route.fulfill({ status: fail ? 503 : 200, json: fail ? { error: 'Test failure' } : { deleted: true } });
  });
  await page.route('**/auth/v1/logout*', route => route.fulfill({ status: 204 }));
  await page.goto('/admin/ustawienia');
  await page.locator('[data-delete-account-open]').click();
  const submit = page.locator('[data-delete-submit]');
  await expect(submit).toBeDisabled();
  await page.locator('[data-delete-email]').fill('wrong@example.com');
  await page.locator('[data-delete-check]').check();
  await expect(submit).toBeDisabled();
  await page.locator('[data-delete-cancel]').click();
  expect(deletes).toBe(0);
  await page.locator('[data-delete-account-open]').click();
  await page.locator('[data-delete-email]').fill(user.email);
  await page.locator('[data-delete-check]').check();
  await page.screenshot({ path: `${process.env.TEMP}/account-delete-dialog.png` });
  await submit.click();
  await expect(page.locator('[data-delete-feedback]')).toHaveText('Test failure');
  expect(deletes).toBe(1);
  await expect(submit).toBeDisabled();
  await expect(page.locator('[data-delete-check]')).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.screenshot({ path: `${process.env.TEMP}/account-delete-mobile.png` });
  fail = false;
  await page.locator('[data-delete-check]').check();
  await submit.click();
  await expect(page).toHaveURL(/\/logowanie\/\?konto=usuniete$/);
  expect(await page.evaluate(() => localStorage.getItem('sellio-auth-session'))).toBeNull();
  expect(deletes).toBe(2);
});

test('PrestaShop deletes the selected connection and preserves the other store', async ({ page }) => {
  await setup(page);
  let entries = [
    { ...store, id: 'ps-row-a', external_id: 'ps_a', provider: 'prestashop', name: 'Pierwszy sklep', site_url: 'https://first.example.com' },
    { ...store, id: 'ps-row-b', external_id: 'ps_b', provider: 'prestashop', name: 'Sklep Presta Shop', site_url: 'https://second.example.com' },
  ];
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => {
    const url = new URL(route.request().url());
    const id = url.searchParams.get('external_id');
    return route.fulfill({ json: id ? entries.filter(entry => `eq.${entry.external_id}` === id) : url.searchParams.get('provider') === 'eq.woocommerce' ? [] : entries });
  });
  await page.route('**/v1/admin/wordpress/stores', route => route.fulfill({ json: { restored: 0 } }));
  await page.route('**/v1/admin/allegro/status', route => route.fulfill({ json: { configured: false, connected: false } }));
  await page.route('**/v1/admin/ebay/status', route => route.fulfill({ json: { configured: false, connected: false } }));
  const deleted: string[] = [];
  await page.route('**/v1/admin/prestashop/stores/*', route => {
    expect(route.request().method()).toBe('DELETE');
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    deleted.push(id); entries = entries.filter(entry => entry.external_id !== id);
    return route.fulfill({ json: { deleted: true } });
  });
  await page.goto('/admin/integracje');
  const rows = page.locator('[data-current-integrations]');
  await rows.locator('tr').filter({ hasText: 'Sklep Presta Shop' }).getByRole('link', { name: /Konfiguruj/ }).click();
  const dialog = page.locator('#prestashop-setup');
  await expect(dialog.locator('[name="name"]')).toHaveValue('Sklep Presta Shop');
  page.once('dialog', async confirmation => {
    expect(confirmation.message()).toContain('Sklep Presta Shop');
    await confirmation.accept();
  });
  await dialog.getByRole('button', { name: 'Usuń połączenie' }).click();
  await expect(dialog.locator('[data-prestashop-feedback]')).toHaveText('Połączenie zostało usunięte.');
  expect(deleted).toEqual(['ps_b']);
  await expect(rows).toContainText('Pierwszy sklep');
  await expect(rows).not.toContainText('Sklep Presta Shop');
});
async function setup(page: Page, expired = false, legacy = false) {
  const saved: Record<string, unknown> = session(expired);
  if (legacy) delete saved.expires_at;
  await page.addInitScript(saved => {
    if (!sessionStorage.getItem('test-session-seeded')) {
      localStorage.setItem('sellio-auth-session', JSON.stringify(saved));
      sessionStorage.setItem('test-session-seeded', 'true');
    }
  }, saved);
  await page.route('https://sellio-test.supabase.co/auth/v1/user', route => route.fulfill({ json: user }));
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: [store] }));
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => route.fulfill({ json: { products: [{ id: '1', name: 'Persisted product', stock_quantity: 2 }], total: 1 } }));
}

test('renews an expired legacy session and loads products from the saved database connection', async ({ page }) => {
  await setup(page, true, true);
  await page.route('**/v1/admin/integrations/stores', route => route.fulfill({ json: [{ ...store, provider: 'woocommerce' }] }));
  let refreshes = 0;
  await page.route('https://sellio-test.supabase.co/auth/v1/token?grant_type=refresh_token', async route => {
    refreshes++;
    expect(route.request().postDataJSON().refresh_token).toBe('old-refresh');
    await route.fulfill({ json: session() });
  });
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Persisted product', exact: true })).toBeVisible();
  expect(refreshes).toBe(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-auth-session')!).refresh_token)).toBe('new-refresh');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Persisted product', exact: true })).toBeVisible();
  expect(refreshes).toBe(1);
});

test('product list retries a transient catalog gateway error', async ({ page }) => {
  await setup(page);
  await page.route('**/v1/admin/integrations/stores', route => route.fulfill({ json: [{ ...store, provider: 'woocommerce' }] }));
  await page.unroute('**/v1/admin/wordpress/stores/wp_test/products?**');
  let requests = 0;
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => {
    requests++;
    if (requests === 1) return route.fulfill({ status: 502, body: 'Bad Gateway' });
    return route.fulfill({ json: { products: [{ id: '1', name: 'Recovered product', stock_quantity: 2 }], total: 1 } });
  });
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Recovered product', exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

test('orders list retries a transient gateway error', async ({ page }) => {
  await setup(page);
  await page.unroute('**/v1/admin/wordpress/stores/wp_test/orders');
  let requests = 0;
  await page.route('**/v1/admin/wordpress/stores/wp_test/orders', route => {
    requests++;
    if (requests === 1) return route.fulfill({ status: 502, body: 'Bad Gateway' });
    return route.fulfill({ json: { orders: [{ id: '301', number: '301', status: 'processing', total: '10.00', currency: 'PLN', items: [] }], total: 1 } });
  });
  await page.goto('/admin/zamowienia/lista');
  await expect(page.getByRole('button', { name: 'Otwórz zamówienie 301', exact: true })).toBeVisible();
  expect(requests).toBe(2);
});

test('dashboard retries a transient store error before reporting a synchronization failure', async ({ page }) => {
  await setup(page);
  let requests = 0;
  await page.route('**/v1/admin/wordpress/stores/wp_test/orders', route => {
    requests++;
    if (requests === 1) return route.fulfill({ status: 502, body: 'Bad Gateway' });
    return route.fulfill({ json: { orders: [], total: 0 } });
  });
  await page.goto('/admin');
  await expect(page.locator('[data-metric="errors"] .metric-value')).toHaveText('0');
  await expect(page.locator('[data-metric="errors"] [data-metric-status]')).toHaveText('Wszystko działa poprawnie');
  expect(requests).toBe(2);
});

test('product list switches between WooCommerce and PrestaShop warehouses', async ({ page }) => {
  await setup(page);
  const woo = { ...store, provider: 'woocommerce', name: 'Woo store' };
  const presta = { ...store, id: 'presta-row', external_id: 'ps_test', provider: 'prestashop', name: 'Presta store' };
  await page.unroute('https://sellio-test.supabase.co/rest/v1/stores?**');
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: [woo, presta] }));
  await page.route('**/v1/admin/prestashop/stores/ps_test/products?**', route => route.fulfill({ json: { products: [{ id: '22', name: 'Presta product', stock_quantity: 4 }], total: 1 } }));
  await page.goto('/admin/produkty/lista');
  const warehouses = page.getByRole('combobox', { name: 'Wybierz magazyn' });
  await expect(warehouses.locator('option')).toHaveCount(2);
  await warehouses.selectOption('presta-row');
  await expect(page.getByRole('button', { name: 'Presta product' })).toBeVisible();
  await expect(page.locator('[data-products-body]')).toContainText('PrestaShop');
});

test('product edit action opens the full Sellio product workspace', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Otwórz menu edycji produktu' }).click();
  await page.getByRole('menuitem', { name: 'Edytuj', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Persisted product' });
  await expect(editor).toBeVisible();
  const editorBounds = await editor.boundingBox();
  const shellBounds = await page.locator('.page-shell').boundingBox();
  expect(editorBounds!.x).toBeGreaterThanOrEqual(shellBounds!.x);
  expect(editorBounds!.x + editorBounds!.width).toBeLessThanOrEqual(shellBounds!.x + shellBounds!.width);
  await expect(editor.locator('[data-editor-id]')).toHaveText('[ID: 1]');
  await expect(editor.getByRole('tab')).toHaveText(['Produkt', 'Sprzedaż i magazyn', 'Informacje', 'Media', 'Warianty0', 'Relacje']);
  await expect(editor.getByLabel('Nazwa produktu (PL)')).toHaveValue('Persisted product');
  await expect(editor.getByLabel('Kategoria')).toHaveValue('Brak przypisanej kategorii');
  await expect(editor.getByLabel('Waga')).toHaveValue('0');
  await expect(editor.getByRole('button', { name: 'Usuń produkt' })).toBeVisible();
  await page.screenshot({ path: 'test-results/product-editor-sellio.png', animations: 'disabled' });
  await editor.getByRole('tab', { name: 'Sprzedaż i magazyn' }).click();
  await expect(editor.locator('input[name="stock_quantity"]')).toHaveValue('2');
  await expect(editor.getByRole('heading', { name: 'Lokalizacja w magazynie / Stan magazynowy' })).toBeVisible();
  await expect(editor.getByRole('heading', { name: 'Cena zakupu' })).toBeVisible();
  await expect(editor.locator('[data-editor-currency]').first()).toHaveText('PLN');
  await page.screenshot({ path: 'test-results/product-editor-sales-sellio.png', animations: 'disabled' });
  await editor.getByRole('tab', { name: 'Informacje' }).click();
  await expect(editor.locator('summary').filter({ hasText: 'Nazwa i opisy' })).toBeVisible();
  const shortVisual = editor.getByRole('textbox', { name: 'Krótki opis - edytor wizualny' });
  await shortVisual.fill('Opis <strong>wizualny</strong>');
  await editor.getByRole('button', { name: 'HTML', exact: true }).first().click();
  await expect(editor.getByRole('textbox', { name: 'Krótki opis - kod HTML' })).toHaveValue('Opis &lt;strong&gt;wizualny&lt;/strong&gt;');
  await editor.getByRole('button', { name: 'Generuj opis z AI' }).click();
  const aiDialog = page.getByRole('dialog', { name: 'Generator opisów AI' });
  await expect(aiDialog).toBeVisible();
  await expect(aiDialog).toHaveCSS('background-color', 'rgb(32, 35, 51)');
  await expect(aiDialog).toHaveCSS('color', 'rgb(245, 245, 247)');
  await expect(aiDialog.getByLabel('Klucz API OpenAI')).toHaveCSS('background-color', 'rgb(24, 26, 35)');
  const aiBounds = await aiDialog.boundingBox();
  const aiShellBounds = await page.locator('.page-shell').boundingBox();
  expect(aiBounds!.x).toBeGreaterThanOrEqual(aiShellBounds!.x);
  expect(aiBounds!.x + aiBounds!.width).toBeLessThanOrEqual(aiShellBounds!.x + aiShellBounds!.width);
  await expect(aiDialog.getByLabel('Klucz API OpenAI')).toBeVisible();
  await expect(aiDialog.getByRole('button', { name: 'Zastosuj w edytorze' })).toBeDisabled();
  await aiDialog.getByRole('button', { name: 'Zamknij generator' }).click();
  await page.screenshot({ path: 'test-results/product-editor-information-sellio.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await editor.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(editor.getByRole('button', { name: 'Zapisz', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/product-editor-sellio-mobile.png', animations: 'disabled' });
});

test('product keeps its catalog connection across consecutive saves in the all-stores view', async ({ page }) => {
  await setup(page);
  let saves = 0;
  await page.route('**/v1/admin/wordpress/stores/wp_test/products/1', route => {
    saves++;
    return route.fulfill({ json: { product: { id: '1', stock_quantity: 2, ...route.request().postDataJSON() } } });
  });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Persisted product' }).click();
  await page.locator('[data-product-editor-form] input[name="name"]').fill('Produkt po pierwszym zapisie');
  await page.locator('[data-product-editor-form]').getByRole('button', { name: 'Zapisz', exact: true }).click();
  await page.getByRole('button', { name: 'Produkt po pierwszym zapisie' }).click();
  await page.locator('[data-product-editor-form] input[name="name"]').fill('Produkt po drugim zapisie');
  await page.locator('[data-product-editor-form]').getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Produkt po drugim zapisie' })).toBeVisible();
  expect(saves).toBe(2);
});

test('product associations action opens a dedicated Sellio relations view', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Otwórz menu edycji produktu' }).click();
  await page.getByRole('menuitem', { name: 'Powiązania', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Powiązania produktu „Persisted product”' });
  await expect(dialog).toBeVisible();
  const dialogBounds = await dialog.boundingBox();
  const shellBounds = await page.locator('.page-shell').boundingBox();
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(shellBounds!.x);
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(shellBounds!.x + shellBounds!.width);
  await expect(dialog.getByRole('heading', { name: 'Powiązania z magazynami zewnętrznymi' })).toBeVisible();
  await expect(dialog.locator('[data-associations-body]')).toContainText('WooCommerce · wp_test');
  await expect(dialog.locator('[data-associations-body]')).toContainText('2 szt.');
  await expect(dialog.getByRole('button', { name: 'Dodaj powiązanie' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Wystaw produkt' })).toBeVisible();
  await page.screenshot({ path: 'test-results/product-associations-sellio.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/product-associations-sellio-mobile.png', animations: 'disabled' });
});

test('deletes a PrestaShop product from the Sellio catalog after confirmation', async ({ page }) => {
  await setup(page);
  const presta = { ...store, id: 'presta-row', external_id: 'ps_test', provider: 'prestashop', name: 'Presta store' };
  await page.unroute('https://sellio-test.supabase.co/rest/v1/stores?**');
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: [presta] }));
  await page.route('**/v1/admin/prestashop/stores/ps_test/products?**', route => route.fulfill({ json: { products: [{ id: '12:3', name: 'Presta variant', stock_quantity: 4 }], total: 1 } }));
  let deleted = false;
  await page.route('**/v1/admin/prestashop/stores/ps_test/products/12%3A3', route => { deleted = true; return route.fulfill({ json: { deleted: true, product_id: '12:3' } }); });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Otwórz menu edycji produktu' }).click();
  await page.getByRole('menuitem', { name: 'Usuń' }).click();
  await page.getByRole('dialog', { name: 'Usunąć z katalogu Sellio?', exact: true }).getByRole('button', { name: 'Usuń z katalogu', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Presta variant' })).toHaveCount(0);
  await expect(page.locator('[data-products-feedback]')).toContainText('Produkt w PrestaShop nie został zmieniony');
  expect(deleted).toBe(true);
});

test('retries a 401 once with a new token', async ({ page }) => {
  await setup(page);
  let requests = 0;
  let refreshes = 0;
  const fresh = { ...session(), access_token: session().access_token + '-renewed' };
  await page.route('https://sellio-test.supabase.co/auth/v1/token?grant_type=refresh_token', route => { refreshes++; return route.fulfill({ json: fresh }); });
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => {
    requests++;
    return route.fulfill(requests === 1 ? { status: 401, json: {} } : { json: { products: [{ id: '1', name: 'Retried product' }], total: 1 } });
  });
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Retried product' })).toBeVisible();
  expect(requests).toBe(2); expect(refreshes).toBe(1);
});

test('does not loop when the backend keeps rejecting the session', async ({ page }) => {
  await setup(page);
  let requests = 0;
  await page.route('https://sellio-test.supabase.co/auth/v1/token?grant_type=refresh_token', route => route.fulfill({ json: session() }));
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => { requests++; return route.fulfill({ status: 401, json: {} }); });
  await page.goto('/admin/produkty/lista');
  await expect(page.locator('[data-products-feedback]')).toHaveText('Sesja wygasła. Zaloguj się ponownie.');
  expect(requests).toBe(2);
});

test('does not restore historical stores when only Allegro remains connected', async ({ page }) => {
  await setup(page);
  let restored = false;
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: restored ? [store] : [] }));
  await page.route('**/v1/admin/wordpress/stores', route => { restored = true; return route.fulfill({ json: { restored: 1 } }); });
  await page.route('**/v1/admin/allegro/status', route => route.fulfill({ json: { configured: true, connected: true, account: { login: 'seller' } } }));
  await page.route('**/v1/admin/ebay/status', route => route.fulfill({ json: { configured: false, connected: false } }));
  await page.goto('/admin/integracje');
  await expect(page.locator('[data-current-integrations]')).toContainText('seller');
  await page.goto('/admin/produkty/import-eksport');
  await expect(page.locator('[data-catalog-count]')).toHaveText('0 połączonych sklepów');
  await expect(page.locator('[data-catalog-accordions]')).toContainText('Brak połączonych sklepów');
  await expect(page.locator('.inventory-sync')).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-catalog-count]')).toHaveText('0 połączonych sklepów');
  expect(restored).toBe(false);
});

test('saves synchronization preferences in the database and restores after reload', async ({ page }) => {
  await setup(page);
  let saved = structuredClone(store) as typeof store & { credentials: Record<string, unknown> };
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', async route => {
    if (route.request().method() === 'PATCH') saved = { ...saved, ...route.request().postDataJSON() };
    await route.fulfill({ json: [saved] });
  });
  await page.goto('/admin/produkty/import-eksport');
  await expect(page.locator('.catalog-accordion')).toContainText('wp_test');
  await page.locator('input[name="sync_prices"]').uncheck();
  await page.getByRole('button', { name: 'Zapisz zasady synchronizacji' }).click();
  await expect(page.locator('[data-sync-feedback]')).toContainText('Zasady synchronizacji zostały zapisane');
  await page.reload();
  await expect(page.locator('input[name="sync_prices"]')).not.toBeChecked();
  await expect(page.locator('input[name="sync_stock"]')).toBeChecked();
});

test('shows a database failure instead of claiming preferences were saved', async ({ page }) => {
  await setup(page);
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill(route.request().method() === 'PATCH' ? { status: 503, json: {} } : { json: [store] }));
  await page.goto('/admin/produkty/import-eksport');
  await page.getByRole('button', { name: 'Zapisz zasady synchronizacji' }).click();
  await expect(page.locator('[data-sync-feedback]')).toContainText('Nie udało się zapisać zasad w bazie');
});

test('imports a saved PrestaShop catalog from its accordion', async ({ page }) => {
  await setup(page);
  const presta = { ...store, external_id: 'ps_test', provider: 'prestashop', name: 'Presta test' };
  await page.unroute('https://sellio-test.supabase.co/rest/v1/stores?**');
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: [presta] }));
  await page.route('**/v1/admin/prestashop/stores/ps_test/catalog/import', async route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'incremental' });
    await route.fulfill({ json: { imported: 7, pages: 1, mode: 'incremental' } });
  });
  await page.goto('/admin/produkty/import-eksport');
  await expect(page.locator('.catalog-accordion')).toContainText('PrestaShop');
  await page.getByRole('button', { name: 'Importuj produkty' }).click();
  await expect(page.locator('.catalog-accordion .integration-feedback')).toContainText('Pobrano 7');
});

test('Allegro connection setup is disabled until server credentials are configured', async ({ page }) => {
  await setup(page);
  await page.route('**/v1/admin/allegro/status', route => route.fulfill({ json: { configured: false, connected: false, account: null } }));
  await page.goto('/admin/integracje#allegro-connection');
  const connectionDialog = page.getByRole('dialog', { name: 'Połączenie z Allegro' });
  await expect(connectionDialog).toHaveCSS('background-color', 'rgb(32, 35, 51)');
  await expect(connectionDialog).toHaveCSS('color', 'rgb(245, 245, 247)');
  await expect(page.getByRole('button', { name: 'Połącz konto Allegro', exact: true })).toBeDisabled();
  await expect(page.locator('[data-allegro-setup]')).toBeVisible();
  await expect(page.locator('[data-allegro-state]')).toHaveText('Wymaga konfiguracji');
});

test('Allegro callback shows an actionable error and removes diagnostic parameters from the URL', async ({ page }) => {
  await setup(page);
  await page.route('**/v1/admin/allegro/status', route => route.fulfill({ json: { configured: true, connected: false, account: null } }));
  await page.goto('/admin/integracje?allegro=failed&allegro_error=profile_forbidden&allegro_ref=12345678-1234-1234-1234-123456789abc#allegro-connection');
  await expect(page.locator('[data-allegro-feedback]')).toContainText('HTTP 403');
  await expect(page.locator('[data-allegro-feedback]')).toContainText('User-Agent');
  await expect(page.locator('[data-allegro-feedback]')).toContainText('12345678-1234-1234-1234-123456789abc');
  await expect(page.getByRole('button', { name: 'Połącz konto Allegro', exact: true })).toBeEnabled();
  expect(new URL(page.url()).search).toBe('');
  await page.goto('/admin/integracje?allegro=failed&allegro_error=private-provider-error&allegro_ref=untrusted-secret');
  await expect(page.locator('[data-allegro-feedback]')).toContainText('Kod: internal');
  await expect(page.locator('[data-allegro-feedback]')).not.toContainText('untrusted-secret');
  await expect(page.locator('[data-allegro-feedback]')).not.toContainText('private-provider-error');
});

test('Allegro connected account persists in UI, API checks and disconnect errors remain honest', async ({ page }) => {
  await setup(page);
  const status = { configured: true, connected: true, account: { id: 'allegro-1', login: 'Firma-testowa' }, checkedAt: '2026-11-27T20:00:00Z' };
  await page.route('**/v1/admin/allegro/status', route => route.fulfill({ json: status }));
  await page.route('**/v1/admin/allegro/check', route => route.fulfill({ json: status }));
  await page.route('**/v1/admin/allegro/connection', route => route.fulfill({ status: 503, json: { error: 'Nie udało się odłączyć konta' } }));
  await page.goto('/admin/integracje?allegro=connected');
  await expect(page.locator('[data-allegro-login]')).toHaveText('Konto: Firma-testowa');
  await expect(page.locator('[data-allegro-feedback]')).toContainText('zapisane na serwerze');
  await page.getByRole('button', { name: 'Sprawdź połączenie', exact: true }).click();
  await expect(page.locator('[data-allegro-feedback]')).toContainText('Połączenie działa');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Odłącz od Sellio', exact: true }).click();
  await expect(page.locator('[data-allegro-feedback]')).toHaveText('Nie udało się odłączyć konta');
  await expect(page.locator('[data-allegro-state]')).toHaveText('Połączono');
  await page.reload();
  await expect(page.locator('[data-allegro-login]')).toHaveText('Konto: Firma-testowa');
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-allegro-account-select]')).toHaveCount(0);
});

test('Allegro retains edits after a failed server save and restores a successful draft', async ({ page }) => {
  await setup(page);
  let failSave = true;
  let saved: Record<string, unknown> | null = null;
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts', route => route.fulfill({ json: { drafts: saved ? [saved] : [] } }));
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts/1', route => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    if (failSave) return route.fulfill({ status: 503, json: { error: 'Serwer zapisu niedostępny' } });
    saved = { ...route.request().postDataJSON(), updatedAt: new Date().toISOString() };
    return route.fulfill({ json: { draft: saved } });
  });
  await page.goto('/admin/allegro/wystawianie');
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).click();
  await confirmListingSettings(page);
  await page.locator('[data-field=title]').fill('Szkic na serwerze');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-offer-feedback]')).toContainText('Serwer zapisu niedostępny');
  await expect(page.locator('[data-field=title]')).toHaveValue('Szkic na serwerze');
  await expect(page.getByRole('button', { name: 'Zapisz szkice', exact: true })).toBeEnabled();
  failSave = false;
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Wszystkie szkice zapisane na koncie');
  await page.reload();
  await page.getByRole('button', { name: 'Zapisane szkice' }).click();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).click();
  await confirmListingSettings(page);
  await expect(page.locator('[data-field=title]')).toHaveValue('Szkic na serwerze');
});

test('Allegro does not offer new edits when existing drafts failed to load', async ({ page }) => {
  await setup(page);
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts', route => route.fulfill({ status: 503, json: { error: 'Nie udało się odczytać szkiców' } }));
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-feedback]')).toHaveText('Nie udało się odczytać szkiców');
  await expect(page.locator('[data-products] tr')).toHaveCount(0);
  await expect(page.locator('[data-empty-title]')).toHaveText('Nie udało się wczytać magazynu');
  await expect(page.locator('[data-empty-import]')).toBeHidden();
});

test('Allegro retries a transient catalog gateway error without requiring a page reload', async ({ page }) => {
  await setup(page);
  let catalogRequests = 0;
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => {
    catalogRequests++;
    if (catalogRequests === 1) return route.fulfill({ status: 502, body: 'Bad Gateway' });
    return route.fulfill({ json: { products: [{ id: '1', name: 'Produkt po ponowieniu', stock_quantity: 2 }], total: 1 } });
  });
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts', route => route.fulfill({ json: { drafts: [] } }));
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-products]')).toContainText('Produkt po ponowieniu');
  await expect(page.locator('[data-feedback]')).toHaveText('');
  expect(catalogRequests).toBe(2);
});

test('Allegro collapses duplicate records for the same WooCommerce catalog and uses the Products connection', async ({ page }) => {
  await setup(page);
  const current = { ...store, name: 'Sklep WooCommerce', created_at: '2026-11-24T20:47:51Z' };
  const empty = { ...store, id: 'old-empty', external_id: 'wp_old', name: current.name, created_at: '2026-11-24T20:26:10Z' };
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: query.get('limit') === '1' ? [current] : [empty, current] });
  });
  const items = Array.from({ length: 20 }, (_, index) => ({ id: String(index + 1), name: `Imported product ${index + 1}`, price: '12.00', stock_quantity: 2 }));
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => route.fulfill({ json: { products: items, total: items.length } }));
  await page.route('**/v1/admin/wordpress/stores/wp_old/products?**', route => route.fulfill({ json: { products: [], total: 0 } }));
  await page.route('**/v1/admin/allegro/stores/*/drafts', route => route.fulfill({ json: { drafts: [] } }));
  await page.goto('/admin/produkty/lista');
  await expect(page.locator('[data-products-body] tr')).toHaveCount(20);
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-products-store]')).toHaveValue('');
  await expect(page.locator('[data-products] tr')).toHaveCount(20);
  await expect(page.locator('[data-total]')).toHaveText('20');
  await expect(page.locator('[data-empty]')).toBeHidden();
  await expect(page.locator('[data-products-store] option:checked')).toContainText('Wszystkie magazyny');
  await expect(page.locator('[data-products-store] option')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('[data-products-store]')).toHaveValue('');
  await expect(page.locator('[data-products] tr')).toHaveCount(20);
});

test('Allegro listing can load products from a PrestaShop catalog', async ({ page }) => {
  await setup(page);
  const woo = { ...store, provider: 'woocommerce', name: 'Woo store' };
  const presta = { ...store, id: 'presta-row', external_id: 'ps_test', provider: 'prestashop', name: 'Presta store', site_url: 'https://presta.example' };
  await page.unroute('https://sellio-test.supabase.co/rest/v1/stores?**');
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: query.get('limit') === '1' ? [woo] : [presta, woo] });
  });
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => route.fulfill({ json: { products: [], total: 0 } }));
  await page.route('**/v1/admin/prestashop/stores/ps_test/products?**', route => route.fulfill({ json: { products: [{ id: '501', name: 'Produkt z PrestaShop', price: '49.00', stock_quantity: 3 }], total: 1 } }));
  await page.route('**/v1/admin/allegro/stores/*/drafts', route => route.fulfill({ json: { drafts: [] } }));
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-products-store] option')).toHaveCount(3);
  await page.locator('[data-products-store]').selectOption(presta.id);
  await expect(page.locator('[data-products-store] option:checked')).toContainText('PrestaShop · Presta store');
  await expect(page.locator('[data-products]')).toContainText('Produkt z PrestaShop');
});

test('Allegro bulk save spans filtered pages, preserves drafts and retries only failed products', async ({ page }) => {
  await setup(page);
  const items = Array.from({ length: 31 }, (_, index) => ({ id: String(index + 1), name: index < 30 ? `Batch ${index + 1}` : 'Other product', price: '12.00', stock_quantity: 2 }));
  const saved = new Map<string, any>([['1', { productId: '1', title: 'Custom draft title', price: '99.00', quantity: 4, categoryId: '', ean: '', description: '', images: [], condition: '', shippingRatesId: '', returnPolicyId: '', warrantyId: '', handlingTime: '' }]]);
  const calls: string[] = []; let fail = true;
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => route.fulfill({ json: { products: items, total: items.length } }));
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts', route => route.fulfill({ json: { drafts: [...saved.values()] } }));
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts/*', async route => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!; calls.push(id);
    if (id === '2' && fail) return route.fulfill({ status: 503, json: { error: 'Temporary save failure' } });
    await new Promise(resolve => setTimeout(resolve, 10));
    saved.set(id, route.request().postDataJSON());
    return route.fulfill({ json: { draft: saved.get(id) } });
  });
  await page.goto('/admin/allegro/wystawianie');
  await page.getByPlaceholder('Filtruj produkty po nazwie lub SKU').fill('Batch');
  await page.locator('[data-select-filtered]').evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('[data-selected]')).toHaveText('Zaznaczono: 30');
  await page.locator('[data-run-batch]').evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('[data-products-store]')).toBeDisabled();
  await expect(page.locator('[data-batch-summary]')).toContainText('Zapisano: 28. Pominięto: 1. Błędy: 1.');
  expect(calls).toHaveLength(29); expect(calls).not.toContain('1'); expect(calls).not.toContain('31');
  expect(saved.get('1').title).toBe('Custom draft title');
  fail = false; calls.length = 0;
  await page.locator('[data-retry-batch]').click();
  await expect(page.locator('[data-batch-summary]')).toContainText('Zapisano: 1. Pominięto: 0. Błędy: 0.');
  expect(calls).toEqual(['2']);
  await page.reload();
  await expect(page.locator('[data-draft-count]')).toHaveText('30');
  await page.getByRole('button', { name: 'Zapisane szkice' }).click();
  await expect(page.locator('[data-results]')).toContainText('25 z 30 pozycji');
  expect(items[0].price).toBe('12.00');
});

test('Allegro bulk edit validates common prices, saves zero quantity and deletes only confirmed drafts', async ({ page }) => {
  await setup(page);
  const items = [1, 2].map(id => ({ id: String(id), name: `Batch ${id}`, price: '12.00', stock_quantity: 2 }));
  const saved = new Map<string, any>(); let deletes = 0, failDelete = true;
  await page.route('**/v1/admin/wordpress/stores/wp_test/products?**', route => route.fulfill({ json: { products: items, total: 2 } }));
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts', route => route.fulfill({ json: { drafts: [...saved.values()] } }));
  await page.route('**/v1/admin/allegro/stores/wp_test/drafts/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    if (route.request().method() === 'DELETE') {
      deletes++;
      if (id === '2' && failDelete) return route.fulfill({ status: 503, json: { error: 'Temporary delete failure' } });
      saved.delete(id); return route.fulfill({ json: { deleted: true } });
    }
    saved.set(id, route.request().postDataJSON()); return route.fulfill({ json: { draft: saved.get(id) } });
  });
  await page.goto('/admin/allegro/wystawianie');
  await page.locator('[data-select-filtered]').evaluate((button: HTMLButtonElement) => button.click());
  await page.locator('[data-batch-action]').evaluate((select: HTMLSelectElement) => { select.value = 'edit'; });
  await page.locator('[data-run-batch]').evaluate((button: HTMLButtonElement) => button.click());
  await page.locator('[data-bulk] [name=price]').fill('25.50');
  await page.locator('[data-bulk] [name=percent]').fill('10');
  await page.locator('[data-bulk] button').click();
  await expect(page.locator('[data-feedback]')).toContainText('wybierz jedno pole');
  await expect(page.locator('[data-field=price]').first()).toHaveValue('12.00');
  await page.locator('[data-bulk] [name=percent]').fill('');
  await page.locator('[data-bulk] [name=quantity]').fill('0');
  await page.locator('[data-bulk] [name=condition]').selectOption('new');
  await page.locator('[data-bulk] button').click(); await page.locator('[data-save]').click();
  await expect(page.locator('[data-save-state]')).toHaveText('Wszystkie szkice zapisane na koncie');
  expect([...saved.values()].every(draft => draft.price === '25.50' && draft.quantity === 0 && draft.condition === 'new')).toBe(true);
  await page.locator('[data-back]').click();
  await page.locator('[data-batch-action]').evaluate((select: HTMLSelectElement) => { select.value = 'check'; });
  await page.locator('[data-run-batch]').evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('[data-batch-summary]')).toContainText('Do poprawy: 2');
  await expect(page.locator('[data-batch-errors]')).toContainText('ilość');
  await page.locator('[data-batch-action]').evaluate((select: HTMLSelectElement) => { select.value = 'delete'; });
  page.once('dialog', dialog => dialog.dismiss()); await page.locator('[data-run-batch]').evaluate((button: HTMLButtonElement) => button.click()); expect(deletes).toBe(0);
  page.once('dialog', dialog => dialog.accept()); await page.locator('[data-run-batch]').evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('[data-batch-summary]')).toContainText('Usunięto: 1. Pominięto: 0. Błędy: 1.');
  await expect(page.locator('[data-draft-count]')).toHaveText('1');
  failDelete = false; page.once('dialog', dialog => dialog.accept()); await page.locator('[data-retry-batch]').click();
  await expect(page.locator('[data-batch-summary]')).toContainText('Usunięto: 1. Pominięto: 0. Błędy: 0.');
  expect(deletes).toBe(3);
  await page.reload(); await expect(page.locator('[data-draft-count]')).toHaveText('0');
  await expect(page.locator('[data-products] tr')).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/allegro-bulk-mobile.png', fullPage: true });
});

test('redirects to login only when the refresh token is revoked', async ({ page }) => {
  await setup(page, true);
  await page.route('https://sellio-test.supabase.co/auth/v1/token?grant_type=refresh_token', route => route.fulfill({ status: 400, json: { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } }));
  await page.goto('/admin/produkty/lista');
  await expect(page).toHaveURL('/logowanie');
});

test('account menu supports keyboard, outside click and mobile layout', async ({ page }) => {
  await setup(page);
  await page.goto('/admin');
  const trigger = page.getByRole('button', { name: 'Menu konta', exact: true });
  const dropdown = page.locator('#account-dropdown');
  const settings = dropdown.getByRole('link', { name: 'Ustawienia konta' });
  await expect(dropdown).toBeHidden();
  await trigger.focus(); await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab'); await expect(settings).toBeFocused();
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  await expect(dropdown).toBeHidden();
  await page.keyboard.press('ArrowDown'); await expect(settings).toBeFocused();
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  await expect(dropdown.getByRole('button', { name: 'Wyloguj się' })).toBeFocused();
  await page.keyboard.press('Tab'); await expect(dropdown).toBeHidden();
  await trigger.click(); await page.locator('main h1').click(); await expect(dropdown).toBeHidden();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await trigger.click();
    const box = await dropdown.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `test-results/account-menu-${width}.png` });
    await trigger.click();
  }
  await trigger.click(); await settings.click();
  await expect(page).toHaveURL('/admin/ustawienia');
  await trigger.click(); await dropdown.getByRole('link', { name: 'Informacje', exact: true }).click();
  await expect(page).toHaveURL('/admin/pomoc-i-kontakt');
});

test('account logout clears the session and prevents returning to the panel', async ({ page }) => {
  await setup(page);
  let scope = '';
  await page.route('https://sellio-test.supabase.co/auth/v1/logout?**', route => {
    scope = new URL(route.request().url()).searchParams.get('scope') || '';
    return route.fulfill({ status: 204 });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Menu konta', exact: true }).click();
  await page.getByRole('button', { name: 'Wyloguj się', exact: true }).click();
  await expect(page).toHaveURL('/logowanie');
  expect(scope).toBe('local');
  expect(await page.evaluate(() => localStorage.getItem('sellio-auth-session'))).toBeNull();
  await page.goto('/admin');
  await expect(page).toHaveURL('/logowanie');
});

test('order details show received data and update status only after a successful response', async ({ page }) => {
  await setup(page);
  const order = { id: '101', number: '101', status: 'processing', total: '123.00', currency: 'PLN', email: 'buyer@example.com', billing: { first_name: 'Test', last_name: 'Buyer' }, items: [{ name: 'Ordered lamp', sku: 'LAMP', quantity: 2, total: '100.00', total_tax: '23.00' }] };
  await page.route('**/v1/admin/wordpress/stores/wp_test/orders', route => route.fulfill({ json: { orders: [order, { ...order, id: '102', number: '102' }], total: 2 } }));
  let fail = true;
  await page.route('**/v1/admin/wordpress/stores/wp_test/orders/101/status', route => {
    if (fail) return route.fulfill({ status: 502, json: { error: 'Sklep jest niedostępny.' } });
    order.status = route.request().postDataJSON().status;
    return route.fulfill({ json: { order: { id: order.id, status: order.status } } });
  });
  await page.goto('/admin/zamowienia/lista');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'test-results/orders-list-sellio.png', animations: 'disabled' });
  await page.getByRole('button', { name: 'Otwórz zamówienie 102', exact: true }).click();
  const orderDialog = page.getByRole('dialog');
  await expect(orderDialog).toContainText('Zamówienie #102');
  const orderDialogBounds = await orderDialog.boundingBox();
  const pageShellBounds = await page.locator('.page-shell').boundingBox();
  expect(orderDialogBounds!.x).toBeGreaterThanOrEqual(pageShellBounds!.x);
  expect(orderDialogBounds!.x + orderDialogBounds!.width).toBeLessThanOrEqual(pageShellBounds!.x + pageShellBounds!.width);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Otwórz zamówienie 101', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('buyer@example.com');
  await expect(dialog).toContainText('Ordered lamp');
  await expect(dialog).toContainText('Brak danych adresowych.');
  await page.locator('#order-detail-status').selectOption('completed');
  await dialog.getByRole('button', { name: 'Zapisz status' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Sklep jest niedostępny.');
  await expect(page.locator('select[data-order-id="101"]')).toHaveValue('processing');
  fail = false;
  await dialog.getByRole('button', { name: 'Zapisz status' }).click();
  await expect(dialog.getByRole('status')).toContainText('został zmieniony w WooCommerce');
  await expect(page.locator('select[data-order-id="101"]')).toHaveValue('completed');
  await page.reload();
  await expect(page.locator('select[data-order-id="101"]')).toHaveValue('completed');
});

test('PrestaShop orders use statuses from the store and update through its endpoint', async ({ page }) => {
  await setup(page);
  const presta = { ...store, id: 'presta-row', external_id: 'ps_test', provider: 'prestashop', name: 'Presta store' };
  await page.unroute('https://sellio-test.supabase.co/rest/v1/stores?**');
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: [presta] }));
  await page.route('**/v1/admin/prestashop/stores/ps_test/order-statuses', route => route.fulfill({ json: { statuses: [{ value: '2', label: 'Płatność zaakceptowana' }, { value: '4', label: 'Wysłane' }] } }));
  const order = { id: '501', status: '2', total: '99.00', currency: 'PLN', customer: { first_name: 'Anna', last_name: 'Nowak', email: 'anna@example.com' }, shipping: { city: 'Poznań' }, items: [] };
  await page.route('**/v1/admin/prestashop/stores/ps_test/orders', route => route.fulfill({ json: { orders: [order], total: 1 } }));
  await page.route('**/v1/admin/prestashop/stores/ps_test/orders/501/status', route => { order.status = route.request().postDataJSON().status; return route.fulfill({ json: { order: { id: '501', status: order.status } } }); });
  await page.goto('/admin');
  await expect(page.locator('.recent-order-status')).toHaveText('Płatność zaakceptowana');
  await expect(page.locator('.recent-order-channel')).toHaveText('PrestaShop');
  await page.goto('/admin/zamowienia/lista');
  await expect(page.getByRole('combobox', { name: 'Sklep z zamówieniami' })).toContainText('PrestaShop · Presta store');
  await expect(page.locator('select[data-order-id="501"]')).toHaveValue('2');
  await page.locator('select[data-order-id="501"]').selectOption('4');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect(page.locator('[data-orders-feedback]')).toContainText('zmieniony w PrestaShop');
  await expect(page.locator('select[data-order-id="501"]')).toHaveValue('4');
});

test('invite error link displays expired message and lets user request a new password link', async ({ page }) => {
  let recoverEmail = '';
  await page.route('https://sellio-test.supabase.co/auth/v1/recover**', async route => {
    recoverEmail = route.request().postDataJSON().email;
    await route.fulfill({ json: {} });
  });
  await page.goto('/logowanie?zaproszenie=1#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=');
  await expect(page.getByRole('heading', { name: 'Nie pamiętasz hasła?' })).toBeVisible();
  await expect(page.locator('[data-auth-feedback]')).toContainText('wygasł albo został już użyty');
  await page.locator('[data-reset-form] input[name="email"]').fill('jan@firma.pl');
  await page.getByRole('button', { name: 'Wyślij link do zmiany hasła' }).click();
  await expect(page.locator('[data-auth-feedback]')).toContainText('wysłaliśmy link do ustawienia hasła');
  expect(recoverEmail).toBe('jan@firma.pl');
});

test('valid invite callback lets invited user set password before entering admin', async ({ page }) => {
  const inviteSession = session();
  let updatedPassword = '';
  await page.route('https://sellio-test.supabase.co/auth/v1/user', async route => {
    if (route.request().method() === 'PUT') {
      updatedPassword = route.request().postDataJSON().password;
      return route.fulfill({ json: user });
    }
    return route.fulfill({ json: user });
  });
  await page.route('https://sellio-test.supabase.co/rest/v1/stores?**', route => route.fulfill({ json: [store] }));
  await page.goto(`/logowanie?zaproszenie=1#access_token=${inviteSession.access_token}&refresh_token=${inviteSession.refresh_token}&expires_in=3600&token_type=bearer&type=invite`);
  await expect(page.getByRole('heading', { name: 'Ustaw własne hasło' })).toBeVisible();
  await page.locator('[data-password-form] input[name="password"]').fill('tajnehaslo1');
  await page.locator('[data-password-form] input[name="confirm_password"]').fill('innehaslo1');
  await page.getByRole('button', { name: 'Zapisz hasło i wejdź do panelu' }).click();
  await expect(page.locator('[data-auth-feedback]')).toHaveText('Hasła muszą być takie same.');
  await page.locator('[data-password-form] input[name="confirm_password"]').fill('tajnehaslo1');
  await page.getByRole('button', { name: 'Zapisz hasło i wejdź do panelu' }).click();
  await expect.poll(() => updatedPassword).toBe('tajnehaslo1');
  await page.waitForURL('**/admin', { waitUntil: 'domcontentloaded' });
});

test('team management lists members, invites new users, and offers resend for pending invites', async ({ page }) => {
  await setup(page);
  const members: Array<Record<string, unknown>> = [
    { user_id: 'user-1', role: 'owner', created_at: '2026-11-29T10:00:00Z', profiles: { full_name: 'Test Seller' }, email: 'seller@example.com', last_sign_in_at: '2026-11-29T10:05:00Z' },
    { user_id: 'user-2', role: 'member', canManage: true, created_at: '2026-11-29T11:00:00Z', profiles: { full_name: 'Jan Pracownik' }, email: 'jan@example.com', last_sign_in_at: '2026-11-29T11:05:00Z' },
  ];
  await page.route('**/api/team', async route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON(); const member = members.find(item => item.user_id === body.user_id); if (member) member.role = body.role;
      return route.fulfill({ json: { ok: true, message: 'Rola użytkownika została zmieniona.' } });
    }
    if (route.request().method() === 'DELETE') {
      const body = route.request().postDataJSON(); const index = members.findIndex(item => item.user_id === body.user_id); if (index >= 0) members.splice(index, 1);
      return route.fulfill({ json: { ok: true, message: 'Użytkownik został usunięty.' } });
    }
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (!members.some(m => m.email === body.email)) {
        members.push({ user_id: 'user-2', role: body.role, created_at: '2026-11-29T21:00:00Z', profiles: { full_name: body.full_name }, email: body.email, last_sign_in_at: null });
      }
      return route.fulfill({ status: 201, json: { ok: true, message: `Zaproszenie zostało wysłane na ${body.email}.` } });
    }
    return route.fulfill({ json: { members } });
  });
  await page.goto('/admin/uzytkownicy');
  await expect(page.getByRole('heading', { name: 'Użytkownicy konta' })).toBeVisible();
  await expect(page.locator('[data-team-count]')).toHaveText('2 użytkowników');
  const roleSelect = page.getByLabel('Rola użytkownika Jan Pracownik');
  await roleSelect.selectOption('admin');
  await expect(page.locator('[data-team-feedback]')).toHaveText('Rola użytkownika została zmieniona.');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Usuń użytkownika Jan Pracownik' }).click();
  await expect(page.locator('[data-team-feedback]')).toHaveText('Użytkownik został usunięty.');
  await expect(page.locator('[data-team-count]')).toHaveText('1 użytkownik');
  await page.locator('[data-team-form] input[name="full_name"]').fill('Anna Nowak');
  await page.locator('[data-team-form] input[name="email"]').fill('anna@example.com');
  await page.getByRole('button', { name: 'Wyślij zaproszenie' }).click();
  await expect(page.locator('[data-team-feedback]')).toHaveText('Zaproszenie zostało wysłane na anna@example.com.');
  await expect(page.locator('[data-team-count]')).toHaveText('2 użytkowników');
  await expect(page.getByRole('button', { name: 'Wyślij ponownie' })).toBeVisible();
  await page.goto('/admin/ustawienia');
  await expect(page.getByRole('heading', { name: 'Ustawienia konta' })).toBeVisible();
  await expect(page.locator('[data-account-email]')).toHaveValue('seller@example.com');
  await expect(page.locator('[data-team-form]')).toHaveCount(0);
});
