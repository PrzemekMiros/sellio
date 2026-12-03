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
      await expect(page.locator('[data-current-integrations]')).toContainText('Nie udało się odczytać statusu Allegro');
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
