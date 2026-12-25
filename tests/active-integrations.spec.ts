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
    let writeback = false;
    const inventory = [
      {id:'1001',item_id:'10000000-0000-4000-8000-000000000001',sku:'SKU-1',name:'Item central',on_hand:12,reserved:0,safety_stock:0,available:12,version:3,last_synced_stock:12,last_subiekt_stock:12,status:'synced'},
      {id:'1002',item_id:'10000000-0000-4000-8000-000000000002',sku:'SKU-2',name:'Item conflict',on_hand:7,reserved:0,safety_stock:0,available:7,version:1,last_synced_stock:5,last_subiekt_stock:9,status:'conflict',conflict_subiekt:9,conflict_sellnexo:7}
    ];
    export async function previewDatabase() { return Response.json([]); }
    export async function previewRequest(url, init = {}) {
      const path = new URL(String(url), location.origin).pathname;
      if (path === '/v1/admin/integrations/stores') return Response.json(connected ? [{id:'subiekt-row',external_id:'sgt_fixture',provider:'subiekt',name:'Firma testowa — Magazyn główny',site_url:'subiekt://sgt_fixture'}] : []);
      if (path === '/v1/admin/subiekt/stores/sgt_fixture' && init.method === 'DELETE') { connected = false; return Response.json({deleted:true}); }
      if (path === '/v1/admin/subiekt/stores/sgt_fixture' && init.method === 'PATCH') { writeback = JSON.parse(String(init.body)).stock_writeback_enabled; return Response.json({stock_writeback_enabled:writeback}); }
      if (path === '/v1/admin/subiekt/stores/sgt_fixture') return Response.json({store_id:'sgt_fixture',name:'Firma testowa — Magazyn główny',version:'1.89 SP1 HF1',can_delete:true,can_manage_stock_sync:true,stock_writeback_enabled:writeback,last_received_at:'2026-12-25T21:00:00Z',received:37});
      if (path === '/v1/admin/subiekt/stores/sgt_fixture/stock') return Response.json({items:inventory,total:inventory.length});
      if (path.endsWith('/adjust')) { const body=JSON.parse(String(init.body)); const item=inventory.find(row=>path.includes(row.item_id)); Object.assign(item,{on_hand:body.on_hand,available:body.on_hand,version:item.version+1,status:'pending_to_subiekt'}); return Response.json(item); }
      if (path.endsWith('/resolve')) { const body=JSON.parse(String(init.body)); const item=inventory.find(row=>path.includes(row.item_id)); if (body.winner==='sellnexo') item.status='pending_to_subiekt'; else { item.on_hand=item.conflict_subiekt; item.available=item.conflict_subiekt; item.status='synced'; } return Response.json(item); }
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
  await expect(dialog).toContainText('Centralny zapas');
  await expect(dialog).toContainText('Item central');
  await dialog.getByRole('switch').click();
  await expect(dialog).toContainText('PW/RW jest włączony');
  const centralRow = dialog.getByRole('row', { name: /Item central/ });
  await centralRow.getByRole('spinbutton').fill('13');
  await centralRow.getByRole('button', { name: 'Zapisz' }).click();
  await expect(centralRow).toContainText('13');
  const conflictRow = dialog.getByRole('row', { name: /Item conflict/ });
  await conflictRow.getByRole('button', { name: 'SellNexo' }).click();
  await page.getByRole('button', { name: 'Użyj SellNexo' }).click();
  await expect(conflictRow).toContainText('Oczekuje na PW/RW');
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

test('five connected integration cards align on desktop and fit a two-column mobile grid', async ({ page }) => {
  await page.setViewportSize({ width: 1486, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('sellnexo-demo-slack-v1', JSON.stringify({ events: [], channel: '#general' }));
    localStorage.setItem('sellnexo-polkurier-demo', '1');
  });
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewDatabase() { return Response.json([]); }
    export async function previewRequest(url) {
      const path = new URL(String(url), location.origin).pathname;
      if (path === '/v1/admin/integrations/stores') return Response.json([
        {id:'woo',external_id:'woo',provider:'woocommerce',name:'WooCommerce',site_url:'https://shop.example.test'},
        {id:'presta',external_id:'presta',provider:'prestashop',name:'Presta Shop',site_url:'https://presta.example.test'}
      ]);
      if (path === '/v1/admin/ebay/status') return Response.json({configured:true,connected:true,account:{username:'przemi-0'}});
      return Response.json({configured:true,connected:false});
    }
  ` }));
  await page.goto('/admin/integracje');
  const nodes = page.locator('[data-current-integration-nodes]');
  const cards = nodes.locator('.integration-node');
  await expect(cards).toHaveCount(5);
  const desktop = await cards.evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, brandHeight: element.querySelector('.integration-node-brand')?.getBoundingClientRect().height };
  }));
  expect(Math.max(...desktop.map(card => card.width)) - Math.min(...desktop.map(card => card.width))).toBeLessThan(1);
  expect(Math.max(...desktop.map(card => card.y)) - Math.min(...desktop.map(card => card.y))).toBeLessThan(1);
  expect(desktop.every(card => card.width >= 190 && card.height >= 184 && card.brandHeight === 72)).toBe(true);
  const mapLeft = await page.locator('[data-integration-map]').evaluate(element => element.getBoundingClientRect().left);
  const branches = page.locator('[data-integration-wires] path[data-wire-kind="branch"]');
  await expect(branches).toHaveCount(5);
  const wireCenters = await branches.evaluateAll(elements => elements.map(element => Number(element.getAttribute('data-wire-center-x'))));
  expect(wireCenters).toHaveLength(5);
  expect(wireCenters.every((center, index) => Math.abs(center - (desktop[index].x + desktop[index].width / 2 - mapLeft)) < 1)).toBe(true);
  await page.screenshot({ path: 'test-results/integration-cards-desktop.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator('.sidebar').evaluate(element => element.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  const mobile = await nodes.evaluate(root => {
    const rootRect = root.getBoundingClientRect();
    const sidebarRect = document.querySelector('.sidebar')?.getBoundingClientRect();
    const boxes = [...root.querySelectorAll('.integration-node')].map(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top };
    });
    return { rootLeft: rootRect.left, rootRight: rootRect.right, sidebarRight: sidebarRect?.right ?? 0, boxes };
  });
  expect(mobile.boxes).toHaveLength(5);
  expect(mobile.sidebarRight).toBeLessThanOrEqual(0);
  expect(mobile.boxes.every(box => box.left >= 0 && box.right <= 390)).toBe(true);
  expect(mobile.boxes[0].top).toBe(mobile.boxes[1].top);
  expect(mobile.boxes[2].top).toBe(mobile.boxes[3].top);
  await page.screenshot({ path: 'test-results/integration-cards-mobile.png' });
});
