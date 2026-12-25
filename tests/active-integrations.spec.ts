import { test, expect } from '@playwright/test';

for (const failed of [false, true]) {
  test(`mapa integracji: Allegro ${failed ? 'błąd odczytu' : 'aktywne'}`, async ({ page }) => {
    await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
      export async function previewDatabase() { return Response.json([]); }
      export async function previewRequest(url) {
        if (String(url).endsWith('/integrations/stores')) return Response.json([]);
        if (String(url).endsWith('/allegro/status')) return ${failed ? 'new Response(null, {status: 503})' : "Response.json({configured: true, connected: true, account: {login: 'Moje Allegro'}})"};
        return Response.json({configured: true, connected: false});
      }
    ` }));
    await page.goto('/admin/integracje');
    const nodes = page.locator('[data-current-integration-nodes]');
    await expect(nodes.locator('.woo-node, .prestashop-node')).toHaveCount(0);
    if (failed) {
      await expect(page.getByText('Nie udało się odczytać statusu Allegro.')).toBeVisible();
      await expect(nodes).not.toContainText('Brak aktywnych integracji');
    } else {
      await expect(nodes.locator('.allegro-node')).toContainText('Moje Allegro');
      await expect(page.locator('[data-current-integrations]')).toContainText('Moje Allegro');
      await page.reload();
      await expect(nodes.locator('.allegro-node')).toContainText('Moje Allegro');
      await page.screenshot({path: 'test-results/active-integrations.png'});
    }
  });
}

test('existing Subiekt connection shows its sync status and connector download', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    let connected = true;
    export async function previewDatabase() { return Response.json([]); }
    export async function previewRequest(url, init = {}) {
      const path = new URL(String(url), location.origin).pathname;
      if (path === '/v1/admin/integrations/stores') return Response.json(connected ? [{id:'subiekt-row',external_id:'sgt_fixture',provider:'subiekt',name:'Firma testowa — Magazyn główny',site_url:'subiekt://sgt_fixture'}] : []);
      if (path === '/v1/admin/subiekt/stores/sgt_fixture' && init.method === 'DELETE') { connected = false; return Response.json({deleted:true}); }
      if (path === '/v1/admin/subiekt/stores/sgt_fixture') return Response.json({store_id:'sgt_fixture',name:'Firma testowa — Magazyn główny',version:'1.89 SP1 HF1',can_delete:true,last_received_at:'2026-12-25T21:00:00Z',received:37});
      return Response.json({configured:true,connected:false});
    }
  ` }));
  await page.goto('/admin/integracje');
  await expect(page.locator('[data-current-integrations]')).toContainText('Firma testowa — Magazyn główny');
  await page.locator('[data-integration-configure="subiekt"]').click();
  const dialog = page.getByRole('dialog', { name: /Subiekt GT/ });
  await expect(dialog).toContainText('37 produktów');
  await expect(dialog).toContainText('2026');
  await expect(dialog).not.toContainText('api_token');
  await expect(dialog.getByRole('link', { name: 'Pobierz konektor Windows (.zip)' })).toHaveAttribute('href', '/connectors/subiekt-gt.zip');
  await dialog.getByRole('button', { name: 'Usuń integrację' }).click();
  await page.getByRole('button', { name: 'Usuń integrację' }).last().click();
  await expect(page.locator('[data-current-integrations]')).not.toContainText('Firma testowa — Magazyn główny');
});

test('Subiekt setup creates a one-time token and offers the Windows connector', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    let store;
    export async function previewDatabase() { return Response.json([]); }
    export async function previewRequest(url, init = {}) {
      const path = new URL(String(url), location.origin).pathname;
      if (path === '/v1/admin/integrations/stores') return Response.json(store ? [store] : []);
      if (path === '/v1/admin/subiekt/stores' && init.method === 'POST') {
        store = {id:'subiekt-row',external_id:'sgt_fixture',provider:'subiekt',name:JSON.parse(String(init.body)).name,site_url:'subiekt://sgt_fixture'};
        return Response.json({store_id:'sgt_fixture',api_token:'one-time-test-token'}, {status:201});
      }
      return Response.json({configured:true,connected:false});
    }
  ` }));
  await page.goto('/admin/integracje');
  await page.getByRole('button', { name: 'Dodaj integrację' }).click();
  await page.locator('[data-integration-choice="subiekt"]').click();
  const dialog = page.getByRole('dialog', { name: /Subiekt GT/ });
  await dialog.getByLabel('Nazwa podmiotu i magazynu').fill('Firma testowa — Magazyn główny');
  await dialog.getByRole('button', { name: 'Utwórz integrację' }).click();
  await expect(dialog).toContainText('one-time-test-token');
  await expect(dialog).toContainText('Zapisz token');
  await expect(dialog.getByRole('link', { name: 'Pobierz konektor Windows (.zip)' })).toHaveAttribute('href', '/connectors/subiekt-gt.zip');
});
