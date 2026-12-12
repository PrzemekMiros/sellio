import { test, expect } from '@playwright/test';

test('publication HTML timeout shows uncertainty and never retries the write', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url, init = {}) {
      if (String(url).endsWith('/activate')) {
        window.activationCalls = (window.activationCalls || 0) + 1;
        return new Response('<HTML><TITLE>Inactivity Timeout</TITLE></HTML>', {status:504,headers:{'Content-Type':'text/html'}});
      }
      return Response.json({offers:[{id:'19205960366',name:'Szkic testowy',publication:{status:'INACTIVE'},stock:{available:1},sellingMode:{price:{amount:'10',currency:'PLN'}}}],totalCount:1});
    }
  ` }));
  await page.goto('/admin/allegro/oferty/');
  await page.getByLabel('Zaznacz wszystko', { exact: true }).check();
  await page.getByRole('button', { name: 'Akcje', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Wystaw szkice', exact: true }).click();
  const message = page.locator('[data-list-message]');
  await expect(message).toContainText('Przekroczono czas oczekiwania');
  await expect(message).toContainText('HTTP 504');
  await expect(message).toContainText('Wynik zapisu jest niepewny');
  await expect(message).not.toContainText('JSON.parse');
  await expect(page.getByRole('button', { name: 'Szukaj / odśwież' })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).activationCalls)).toBe(1);
});
