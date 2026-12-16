import { test, expect } from '@playwright/test';

const payload = '<h2>Safe heading</h2><p><strong>Safe bold</strong></p><img src="/security-missing-image" onerror="window.__xssProbe=1"><svg onload="window.__xssProbe=2"></svg><a href="jav&#x09;ascript:window.__xssProbe=3">Unsafe link</a>';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
});

test('imported additional description and HTML editing cannot execute code', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({ payload }) => {
    localStorage.setItem('sellnexo-public-demo-v2', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Test fixture', site_url: 'https://example.invalid', credentials: { backend_url: location.origin } },
      products: [{ id: 'security-product', name: 'AAA Security fixture', sku: 'SECURITY-1', status: 'publish', description: '<p>Regular description</p>', description_additional_1: payload, allegro_template_id: 'security-template', images: [] }],
      allegroTemplates: [{ id: 'security-template', name: 'Security fixture', status: 'active', isDefault: true, sections: [{ id: 'section-1', type: 'text', content: '[opis_dodatkowy_1]', heading: '', width: 'full' }] }],
    }));
  }, { payload });
  await page.goto('/demo/produkty/lista/');
  await page.getByRole('button', { name: 'AAA Security fixture', exact: true }).click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  const editor = page.locator('[data-rich-editor="description_additional_1"]');
  const visual = editor.locator('[data-editor-visual]');
  await expect(visual.locator('h2')).toHaveText('Safe heading');
  await expect(visual.locator('strong')).toHaveText('Safe bold');
  await expect(visual.locator('[onerror], [onload], svg, script, a[href]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__xssProbe)).toBeUndefined();
  await editor.getByRole('button', { name: 'HTML', exact: true }).click();
  const source = editor.locator('[data-editor-html]');
  const typed = '2>\n<p>Typed exactly</p>\n' + payload;
  await source.fill(typed);
  await expect(source).toHaveValue(typed);
  await editor.getByRole('button', { name: 'Wizualny', exact: true }).click();
  await expect(visual.locator('h2')).toHaveText('Safe heading');
  await expect(visual.locator('[onerror], svg, script, a[href]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__xssProbe)).toBeUndefined();
  await visual.click();
  await page.keyboard.press('Control+End');
  await visual.evaluate((element, payload) => {
    const clipboardData = new DataTransfer(); clipboardData.setData('text/html', payload);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, '<p><strong>Pasted safely</strong></p><img src="/security-missing-image" onerror="window.__xssProbe=4">');
  await expect(visual).toContainText('Pasted safely');
  await expect(visual.locator('[onerror]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__xssProbe)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('production CSP keeps hydration working and blocks an unapproved inline script', async ({ page, baseURL }) => {
  test.skip(!baseURL?.includes(':4322'), 'CSP is generated for production build only');
  const policyErrors: string[] = [];
  page.on('console', message => { if (/content security policy|violates.*directive/i.test(message.text())) policyErrors.push(message.text()); });
  await page.goto('/demo/produkty/lista/');
  await expect(page.locator('.products-title-cell .ant-btn-link').first()).toBeVisible();
  await page.locator('.products-title-cell .ant-btn-link').first().click();
  await expect(page.getByRole('tab', { name: 'Informacje', exact: true })).toBeVisible();
  expect(policyErrors).toEqual([]);
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__unapprovedInline = true'; document.head.append(script);
  });
  expect(await page.evaluate(() => (window as any).__unapprovedInline)).toBeUndefined();
  await expect.poll(() => policyErrors.length).toBeGreaterThan(0);
});

test('production login renders without CSP violations', async ({ page, baseURL }) => {
  test.skip(!baseURL?.includes(':4322'), 'CSP is generated for production build only');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/content security policy|violates.*directive/i.test(message.text())) errors.push(message.text()); });
  await page.goto('/logowanie/');
  await expect(page.locator('input[type="password"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});
