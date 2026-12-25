import { test, expect } from '@playwright/test';

test('job center shows rejected parameter names and IDs without guessing for old jobs', async ({page}) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url) {
      const base = {kind:'allegro.offer.publish',status:'failed',error_code:'offer_invalid_parameters',attempts:1,max_attempts:8,progress:0};
      return Response.json(url.endsWith('/jobs') ? {jobs:[
        {...base,id:'new-job',invalidParameters:[{id:'45',name:'Producent części'},{id:'98',name:'Rozmiar'}]},
        {...base,id:'old-job'}
      ]} : []);
    }
  ` }));
  await page.goto('/admin/zadania');
  const row = page.getByRole('row', {name:/new-job/});
  await expect(row.getByText('Producent części')).toBeVisible();
  await expect(row.getByText('ID 45')).toBeVisible();
  await expect(row.getByText('Rozmiar')).toBeVisible();
  await expect(page.getByRole('row', {name:/old-job/})).toContainText('nie zapisano, którego parametru');
});

test('job center survives reload and only allows safe retry', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    const rows = [
      {id:'10000000-0000-4000-8000-000000000001',kind:'orders.allegro.import',status:'failed',progress:12,attempts:8,max_attempts:8,canRetry:true},
      {id:'10000000-0000-4000-8000-000000000002',kind:'allegro.offer.publish',status:'unknown',progress:0,attempts:1,max_attempts:8,canRetry:false,canReconcile:true,needsOfferId:true,error_code:'provider_result_unknown'},
      {id:'10000000-0000-4000-8000-000000000003',kind:'allegro.offer.sync',status:'retry_wait',progress:0,attempts:2,max_attempts:8,canRetry:false,canReconcile:false,error_code:'provider_result_unknown',next_attempt_at:'2026-12-25T17:00:00Z'}
    ];
    export async function previewRequest(input, init = {}) {
      if (String(input).endsWith('/retry')) { sessionStorage.setItem('retried-job','yes'); return Response.json({accepted:true}); }
      if (String(input).endsWith('/reconcile')) { sessionStorage.setItem('reconciliation',init.body); return Response.json({accepted:true}); }
      if (String(input).endsWith('/jobs')) return Response.json({jobs:rows.map((row,index)=>index===0 && sessionStorage.getItem('retried-job')?{...row,status:'queued',canRetry:false}:row)});
      return Response.json([]);
    }
  ` }));
  await page.goto('/admin/zadania');
  await expect(page.getByText('Wymaga rozstrzygnięcia', { exact: true })).toBeVisible();
  const verifying = page.getByRole('row', { name: /10000000-0000-4000-8000-000000000003/ });
  await expect(verifying).toContainText('System automatycznie ponowi odczyt statusu oferty');
  await expect(verifying).toContainText('nie wyśle ponownie zmian');
  await expect(verifying.getByRole('button', { name: /Ponów bezpiecznie|Sprawdź wynik/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ponów bezpiecznie' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Ponów bezpiecznie' }).click();
  await expect(page.getByText('W kolejce', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('W kolejce', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ponów bezpiecznie' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sprawdź wynik', exact: true }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByRole('button', { name: 'Sprawdź wynik', exact: true })).toBeDisabled();
  await modal.getByRole('textbox', { name: 'Numer oferty Allegro' }).fill('12345');
  await modal.getByRole('button', { name: 'Sprawdź wynik', exact: true }).click();
  await expect(modal).not.toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('reconciliation') || '{}'))).toEqual({ offerId: '12345' });
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});
