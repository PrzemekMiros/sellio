import { test, expect } from '@playwright/test';

for (const failRefresh of [false, true]) {
  test(`Allegro import refreshes silently without reloading shops (failure=${failRefresh})`, async ({ page }) => {
    await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
      const store={id:'shop',external_id:'shop',provider:'woocommerce',name:'Fixture shop',site_url:'https://shop.example.com',credentials:{backend_url:location.origin}};
      window.orderCounts={shop:0,allegro:0,import:0,loading:0};
      window.addEventListener('orders:table-loading',event=>{if(event.detail)window.orderCounts.loading++;});
      const order=(id)=>({id,number:id,created_at:'2026-12-01T10:00:00Z',total:'100',currency:'PLN',status:'NEW',items:[]});
      export async function previewDatabase(){return Response.json([store]);}
      export async function previewRequest(input,init={}){
        const path=new URL(String(input),location.origin).pathname;
        if(path==='/v1/admin/integrations/stores')return Response.json([store]);
        if(path==='/v1/admin/allegro/status')return Response.json({connected:true,account:{id:'seller',login:'Fixture seller'}});
        if(path.endsWith('/orders/import')){window.orderCounts.import++;return Response.json({job:{id:'job'}});}
        if(path.endsWith('/jobs/job'))return Response.json({jobs:[{status:window.releaseImport?'succeeded':'running'}]});
        if(path==='/v1/admin/allegro/orders'){
          window.orderCounts.allegro++;
          if(window.orderCounts.allegro>2 && ${failRefresh})return Response.json({error:'Fixture refresh failure'},{status:400});
          return Response.json({orders:[order(window.orderCounts.allegro>2?'updated-order':'cached-order')]});
        }
        if(path.endsWith('/orders')){window.orderCounts.shop++;return Response.json({orders:[order('shop-order')]});}
        return Response.json({});
      }
    ` }));
    await page.goto('/admin/zamowienia/lista/');
    const table=page.locator('.orders-ant-table');
    await expect(table).toHaveAttribute('aria-busy','false');
    await expect(table.getByText('cached-order',{exact:true})).toBeVisible();
    await table.locator('.ant-table-row').filter({hasText:'shop-order'}).getByRole('checkbox').check();
    expect(await page.evaluate(()=>(window as any).orderCounts.import)).toBe(0);
    await page.locator('[data-orders-sync]').click();
    await page.evaluate(()=>{(window as any).releaseImport=true;});
    if(failRefresh) {
      await expect(page.locator('[data-orders-feedback]')).toHaveText('Fixture refresh failure');
      await expect(table.getByText('cached-order',{exact:true})).toBeVisible();
    } else await expect(table.getByText('updated-order',{exact:true})).toBeVisible();
    await expect(table.getByText('shop-order',{exact:true})).toBeVisible();
    await expect(page.locator('.orders-selection-count')).toHaveText('1 zaznaczonych');
    await expect(table).toHaveAttribute('aria-busy','false');
    expect(await page.evaluate(()=>(window as any).orderCounts)).toEqual({shop:1,allegro:3,import:1,loading:1});
  });
}
