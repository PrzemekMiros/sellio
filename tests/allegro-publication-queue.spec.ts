import { test, expect } from '@playwright/test';

test('accepted publication appears in queue, survives reload and refreshes to active without another write', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(input, init = {}) {
      const url = new URL(String(input), location.origin);
      if (url.pathname.endsWith('/activate')) {
        sessionStorage.setItem('queue-test-status', 'ACTIVATING');
        sessionStorage.setItem('queue-test-writes', String(Number(sessionStorage.getItem('queue-test-writes') || 0) + 1));
        return Response.json({pending:true,operation:'op-1'});
      }
      const status = sessionStorage.getItem('queue-test-status') || 'INACTIVE';
      const matches = url.searchParams.get('status') === status;
      return Response.json({offers:matches ? [{id:'123',name:'Szkic testowy',publication:{status},stock:{available:1},sellingMode:{price:{amount:'10',currency:'PLN'}}}] : [],totalCount:matches ? 1 : 0,
        statusCounts:Object.fromEntries(['ACTIVE','INACTIVE','ACTIVATING','ENDED','ERROR'].map(value=>[value,value===status ? 1 : 0]))});
    }
  ` }));
  await page.goto('/admin/allegro/oferty/');
  await page.getByRole('button', { name: 'Pokaż oferty: Szkice (1)', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Zaznacz ofertę Szkic testowy' }).check();
  await page.getByRole('button', { name: 'Akcje', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Wystaw szkice', exact: true }).click();
  await expect(page.locator('[data-update-popup-results] [data-state=pending]')).toContainText('W kolejce');
  await page.getByRole('button', { name: 'Rozumiem', exact: true }).click();
  await page.getByRole('button', { name: 'Pokaż oferty: W kolejce (1)', exact: true }).click();
  await expect(page.locator('[data-row-key="123"]')).toContainText('Szkic testowy');
  await page.reload();
  await expect(page.locator('[data-row-key="123"]')).toContainText('Szkic testowy');
  await page.evaluate(() => sessionStorage.setItem('queue-test-status', 'ACTIVE'));
  await expect(page.getByRole('button', { name: 'Pokaż oferty: Trwające (1)', exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.ant-table-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pokaż oferty: Trwające (1)', exact: true }).click();
  await expect(page.locator('[data-row-key="123"]')).toContainText('Szkic testowy');
  expect(await page.evaluate(() => sessionStorage.getItem('queue-test-writes'))).toBe('1');
});
