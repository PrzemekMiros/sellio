import { confirmListingSettings } from './allegro-listing-settings';
import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const product = { id: 'chair', name: 'Krzesło ogrodowe balkonowe', price: '59', stock_quantity: 4, description: 'Opis krzesła', images: [], categories: [] };
    const draft = { productId: 'chair', title: product.name, price: '59', quantity: 4, categoryId: '123', ean: '5901234567890', description: 'Opis krzesła', images: ['https://example.com/image.jpg'], condition: 'new', shippingRatesId: 'ship', returnPolicyId: 'return', warrantyId: 'warranty', handlingTime: 'PT24H', responsibleProducerName: 'ACME' };
    localStorage.setItem('sellio-local-preview-v2', JSON.stringify({ store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep', credentials: { backend_url: location.origin } }, products: [product], allegroDrafts: [draft], allegroPublicationPreview: { offerId: '19203702604', status: 'UNAVAILABLE' } }));
  });
});

async function openPreview(page: import('@playwright/test').Page) {
  await page.goto('/admin/allegro/wystawianie');
  await page.getByRole('row', {name: /Krzesło ogrodowe balkonowe/}).getByRole('button', { name: 'Formularz wystawiania', exact: true }).click();
  await confirmListingSettings(page);
  await expect(page.locator('[data-product-id=chair]')).toBeVisible();
  await page.getByText('Parametry i dane oferty', { exact: true }).click();
}

test('invalid parameters block publication until fixed and allow saving a draft', async ({page}) => {
  await page.addInitScript(() => {
    const key = 'sellio-local-preview-v2';
    const data = JSON.parse(localStorage.getItem(key)!);
    data.allegroCategoryParameters = { '123': [
      { id: '45', name: 'Liczba sztuk', type: 'integer', required: true, restrictions: { min: 1, max: 20 } },
    ] };
    localStorage.setItem(key, JSON.stringify(data));
  });
  await openPreview(page);
  const field = page.getByRole('textbox', { name: 'Liczba sztuk', exact: true });
  await field.fill('21');
  await expect(page.getByText('Maksymalna wartość: 20.', { exact: true })).toBeVisible();
  await page.locator('[data-publish]').click();
  await expect(page.locator('[data-offer-feedback]')).toContainText('Liczba sztuk');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('[data-save]').click();
  await expect(page.locator('[data-save-state]')).toContainText('Zapisano w lokalnym podglądzie');
  await field.fill('10');
  await expect(page.getByText('Maksymalna wartość: 20.', { exact: true })).toHaveCount(0);
  await page.locator('[data-publish]').click();
  await page.getByRole('dialog').getByRole('button', {name:'Anuluj'}).click();
});

async function publishPreview(page: import('@playwright/test').Page) {
  await openPreview(page);
  await page.locator('[data-offer-cards]').evaluate(el => el.scrollIntoView({ block: 'end' }));
  await page.getByRole('button', { name: 'Wystaw oferty', exact: true }).click();
  await page.getByRole('button', { name: 'Potwierdź', exact: true }).click();
}

async function mockPublication(page: import('@playwright/test').Page, accepted: boolean) {
  await page.route('**/src/lib/local-preview.ts*', route => {
    if (route.request().url().includes('original-preview')) return route.continue();
    return route.fulfill({ contentType: 'application/javascript', body: `
      import { previewRequest as original } from '/src/lib/local-preview.ts?original-preview';
      export function previewRequest(url, init) {
        if (init?.method === 'POST' && url.includes('action=publish')) {
          window.publicationAttempts = (window.publicationAttempts || 0) + 1;
          if (${accepted}) return Response.json({ job: { id: 'job-123', status: 'queued' } }, { status: 202 });
          return Response.json({ error: 'Opis nadal zawiera znacznik <table> (także zapisany jako &lt;table&gt;).' }, { status: 400 });
        }
        return original(url, init);
      }
    ` });
  });
}

test('queued publication shows a visible confirmation and links to jobs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPublication(page, true);
  await publishPreview(page);
  const alert = page.locator('[data-feedback] .ant-alert-success');
  await expect(alert).toContainText('Zlecono publikację oferty');
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expect(alert.getByRole('link', { name: 'Centrum zadań' })).toHaveAttribute('href', '/admin/zadania');
  await expect(page.getByText('ID zadania: job-123', { exact: false })).toHaveCount(0);
});

for (const width of [1440, 390]) test('table error above the offer form at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await mockPublication(page, false);
  await publishPreview(page);
  const alert = page.locator('[data-offer-feedback].ant-alert-error');
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expect.poll(() => alert.evaluate(el => el.getBoundingClientRect().bottom <=
    document.querySelector('[data-publish]')!.closest('.ant-card')!.getBoundingClientRect().top)).toBe(true);
  await expect(alert).toContainText('Usuń całą tabelę');
  await alert.getByText('Szczegóły błędu').click();
  await expect(alert).toContainText('znacznik <table>');
  await expect(alert.locator('table')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).publicationAttempts)).toBe(1);
});

test('missing previous offer requires a separate confirmation and reports the new ID', async ({ page }) => {
  await publishPreview(page);
  await expect(page.locator('[data-offer-feedback]')).toContainText('19203702604');
  await expect(page.locator('[data-save-state]')).toContainText('Nowe publikacje: 0');
  await expect(page.getByRole('button', { name: 'Utwórz nową ofertę', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/allegro-republication.png', fullPage: true });
  await page.getByRole('button', { name: 'Utwórz nową ofertę', exact: true }).click();
  await page.getByRole('button', { name: 'Potwierdź', exact: true }).click();
  await expect(page.locator('[data-offer-feedback]')).toContainText('Nowa oferta przekazana do publikacji · Allegro ID: 22222222222');
});
