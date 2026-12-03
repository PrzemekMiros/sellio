import { test, expect } from '@playwright/test';

for (const path of ['/admin', '/admin/zamowienia/lista', '/admin/allegro/wystawianie']) {
  test(`stary Offroad nie jest odpytywany: ${path}`, async ({ page }) => {
    await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
      const active = {id:'active',external_id:'wp_active',provider:'woocommerce',name:'Nowy sklep',site_url:'https://example.invalid',credentials:{backend_url:location.origin}};
      export async function previewDatabase() { return Response.json([{...active,id:'old',external_id:'wp_old',name:'Sklep Woocommerce Offroad'}, active]); }
      export async function previewRequest(url) {
        window.__requests = [...(window.__requests || []), String(url)];
        if (String(url).endsWith('/integrations/stores')) return Response.json([active]);
        if (String(url).includes('wp_old')) return Response.json({error:'Store not found'}, {status:404});
        return Response.json({orders:[],products:[],total:0,configured:false,connected:false});
      }
    ` }));
    await page.goto(path);
    await expect.poll(() => page.evaluate(() => ((window as any).__requests || []).some((url: string) => url.includes('wp_active')))).toBe(true);
    expect(await page.evaluate(() => ((window as any).__requests || []).some((url: string) => url.includes('wp_old')))).toBe(false);
    await expect(page.locator('main')).not.toContainText('Sklep Woocommerce Offroad');
    if (path === '/admin') await expect(page.locator('main')).toContainText('Wszystko działa poprawnie');
  });
}
