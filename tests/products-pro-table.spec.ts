import { test, expect, type Page } from '@playwright/test';

async function fixture(page: Page) {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url, init = {}) {
      const path = String(url); window.catalogCalls ||= [];
      if (path.endsWith('/integrations/stores')) return Response.json([
        {id:'a',external_id:'store_a',provider:'woocommerce',name:'Sklep A',site_url:location.origin},
        {id:'b',external_id:'store_b',provider:'woocommerce',name:'Sklep B',site_url:location.origin}
      ]);
      if (['PATCH','DELETE'].includes(init.method)) {
        const values = init.body ? JSON.parse(init.body) : null;
        window.catalogCalls.push({path, method:init.method, values});
        if (path.includes('store_b')) return Response.json({error:'Testowy błąd zapisu'}, {status:422});
        return Response.json({product:{...values}});
      }
      if (path.includes('/products')) return Response.json({products: path.includes('store_a') ? [
        {id:'1',name:'Kurtka A',sku:'KURTKA-A',status:'publish',stock_quantity:12,price:'100'},
        ...Array.from({length:50},(_,i)=>({id:String(i+2),name:'Produkt '+String(i+2).padStart(2,'0'),status:'draft',stock_quantity:0,price:'20'}))
      ] : [{id:'1',name:'Kurtka B',sku:'KURTKA-B',status:'draft',stock_quantity:0,price:'150'}],total:path.includes('store_a')?51:1});
      return Response.json([]);
    }
  ` }));
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Kurtka A', exact: true })).toBeVisible();
}

test('live filters, selection across pages and responsive containment', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await fixture(page);
  await expect(page.locator('.ant-pagination')).toHaveCount(1);
  await expect(page.locator('[data-products-actions] .ant-pagination')).toBeVisible();
  await expect(page.locator('.ant-pro-table-list-toolbar-setting-items')).toHaveCount(0);
  await page.getByRole('checkbox', {name:'Zaznacz wszystko',exact:true}).check();
  await expect(page.getByText('52 zaznaczonych', {exact:true})).toBeVisible();
  await page.getByRole('checkbox', {name:'Zaznacz wszystko',exact:true}).uncheck();
  await expect(page.getByText('0 zaznaczonych', {exact:true})).toBeVisible();
  await page.getByRole('combobox', {name:'rozmiar strony'}).press('ArrowDown');
  await page.getByTitle('20', {exact:true}).click();
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(20);
  await page.getByRole('combobox', {name:'rozmiar strony'}).press('ArrowDown');
  await page.getByTitle('50', {exact:true}).click();
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(50);
  await page.getByLabel('Zaznacz Kurtka A', {exact:true}).check();
  await page.locator('.ant-pagination-next button').click();
  await page.getByLabel('Zaznacz Kurtka B', {exact:true}).check();
  await expect(page.getByText('2 zaznaczonych', {exact:true})).toBeVisible();
  await page.getByLabel('Filtruj produkty', {exact:true}).fill('KURTKA');
  await expect(page.getByText('0 zaznaczonych', {exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'Kurtka B', exact:true})).toBeVisible();
  await expect(page.getByRole('combobox', {name:'Sortowanie produktów'})).toHaveCount(0);
  await page.getByRole('button', {name:'Kurtka A',exact:true}).click();
  await page.getByRole('button', {name:'Następny produkt',exact:true}).click();
  await expect(page.locator('[data-editor-title]')).toHaveText('Kurtka B');
  await page.getByRole('button', {name:'Zamknij edycję',exact:true}).click();
  await page.getByRole('combobox', {name:'Wybierz magazyn'}).press('ArrowDown');
  await page.getByText('WooCommerce · Sklep B', {exact:true}).last().click();
  await expect(page.getByRole('button', {name:'Kurtka A', exact:true})).toHaveCount(0);
  await page.getByRole('combobox', {name:'Filtruj status'}).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByTitle('Opublikowany', {exact:true}).click();
  await expect(page.getByText('Brak produktów spełniających filtry.')).toBeVisible();
  await page.getByRole('combobox', {name:'Filtruj status'}).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByTitle('Szkic', {exact:true}).click();
  await expect(page.getByRole('button', {name:'Kurtka B', exact:true})).toBeVisible();
  await page.getByRole('combobox', {name:'Filtruj dostępność'}).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByTitle('W magazynie', {exact:true}).click();
  await expect(page.getByText('Brak produktów spełniających filtry.')).toBeVisible();
  await page.getByRole('combobox', {name:'Filtruj dostępność'}).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByTitle('Brak w magazynie', {exact:true}).click();
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({width,height:900});
    await expect(page.getByRole('button', {name:'Kurtka B', exact:true})).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({path: 'artifacts/products-pro-'+width+'.png',fullPage:true});
  }
  await page.getByRole('button', {name:'Tryb ciemny',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  const surface = await page.locator('.wordpress-products').evaluate(element => getComputedStyle(element).backgroundColor);
  await expect(page.locator('.ant-table')).toHaveCSS('background-color', surface);
  await expect(page.locator('.ant-input-affix-wrapper')).toHaveCSS('background-color', surface);
  await page.screenshot({path:'artifacts/products-pro-dark.png',fullPage:true,animations:'disabled'});
  expect(errors).toEqual([]);
});

test('bulk edit preserves failed selection and isolates identical IDs in different stores', async ({page}) => {
  await fixture(page);
  await page.getByLabel('Filtruj produkty', {exact:true}).fill('Kurtka');
  await page.getByLabel('Zaznacz Kurtka A', {exact:true}).check();
  await page.getByLabel('Zaznacz Kurtka B', {exact:true}).check();
  await page.getByRole('button', {name:'Akcje',exact:true}).click();
  await page.getByRole('menuitem', {name:'Edytuj zbiorczo',exact:true}).click();
  await page.getByLabel('Nowy stan magazynowy', {exact:true}).fill('7');
  await page.getByRole('button', {name:'Zapisz zmiany',exact:true}).click();
  await expect(page.locator('[data-products-feedback]')).toContainText('Zapisano 1 z 2');
  await expect(page.locator('[data-products-feedback]')).toContainText('Testowy błąd zapisu');
  await page.getByRole('button', {name:'Anuluj',exact:true}).click();
  await expect(page.getByLabel('Zaznacz Kurtka A', {exact:true})).not.toBeChecked();
  await expect(page.getByLabel('Zaznacz Kurtka B', {exact:true})).toBeChecked();
  const calls = await page.evaluate(() => (window as any).catalogCalls);
  expect(calls.map((c:any)=>c.path.split('/stores/')[1])).toEqual(['store_a/products/1','store_b/products/1']);
  expect(calls.every((c:any)=>c.method==='PATCH' && c.values.stock_quantity===7)).toBe(true);
  await expect(page.getByRole('row').filter({has:page.getByRole('button',{name:'Kurtka A',exact:true})})).toContainText('7');
});

test('bulk deletion removes only successful products', async ({page}) => {
  await fixture(page);
  await page.getByLabel('Filtruj produkty', {exact:true}).fill('Kurtka');
  await page.getByLabel('Zaznacz Kurtka A', {exact:true}).check();
  await page.getByLabel('Zaznacz Kurtka B', {exact:true}).check();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name:'Akcje',exact:true}).click();
  await page.getByRole('menuitem', {name:'Usuń zaznaczone',exact:true}).click();
  await expect(page.getByRole('button', {name:'Kurtka A',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Kurtka B',exact:true})).toBeVisible();
  await expect(page.getByLabel('Zaznacz Kurtka B', {exact:true})).toBeChecked();
  expect(await page.evaluate(() => (window as any).catalogCalls.map((c:any)=>c.method))).toEqual(['DELETE','DELETE']);
});

test('search focus highlights the entire field without an inner outline', async ({page}) => {
  await fixture(page);
  const search = page.getByRole('textbox', {name:'Filtruj produkty',exact:true});
  const wrapper = page.locator('[data-products-filters] .ant-input-affix-wrapper');
  for (const mode of ['light','dark']) {
    if (mode === 'dark') await page.getByRole('button', {name:'Tryb ciemny',exact:true}).click();
    await search.click();
    await expect(search).toHaveCSS('outline-style','none');
    await expect(wrapper).toHaveClass(/ant-input-affix-wrapper-focused/);
    await expect.poll(() => wrapper.evaluate(el => getComputedStyle(el).boxShadow)).not.toBe('none');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS('outline-style','none');
    await expect(wrapper).toHaveClass(/ant-input-affix-wrapper-focused/);
    await wrapper.screenshot({path:`artifacts/products-search-focus-${mode}.png`,animations:'disabled'});
  }
});
