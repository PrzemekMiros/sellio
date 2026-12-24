import { test, expect, type Page } from '@playwright/test';

test('server fallback shows Ant progress before the table module loads', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/src/components/products/ProductsTable.tsx*', async route => { await gate; await route.continue(); });
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url) {
      if (String(url).endsWith('/integrations/stores')) {
        await new Promise(resolve => { window.releaseCatalog = resolve; });
      }
      return Response.json([]);
    }
  ` }));
  await page.goto('/admin/produkty/lista', { waitUntil: 'domcontentloaded' });
  const progress = page.locator('[data-products-boot-progress]');
  await expect(progress).toBeVisible();
  const skeleton = page.locator('[data-products-skeleton-row]');
  await expect(skeleton).toHaveCount(6);
  await expect(skeleton.first()).toBeVisible();
  await expect(page.locator('[data-products-table]')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-products-filters]')).toBeVisible();
  await expect(page.locator('[data-products-actions]')).toBeVisible();
  const header = page.getByRole('columnheader', { name: 'Produkt', exact: true });
  await expect(header).toBeVisible();
  const checkProgressPosition = async () => {
    await expect.poll(() => page.evaluate(() => {
      const head = document.querySelector('[data-products-table] .ant-table-thead')?.getBoundingClientRect();
      const table = document.querySelector('[data-products-table]')?.getBoundingClientRect();
      const bar = document.querySelector('[data-products-boot-progress]')?.getBoundingClientRect();
      return !!head?.height && !!table && bar?.height === 1
        && bar.y < head.y && Math.abs(bar.y + bar.height - head.y) <= 1
        && Math.abs(bar.x - table.x) <= 1 && Math.abs(bar.width - table.width) <= 2;
    })).toBe(true);
    await expect(progress).toHaveCSS('position', 'absolute');
    await expect(progress.locator('.ant-progress-bg')).toHaveCSS('height', '1px');
  };
  await checkProgressPosition();
  await expect(page.getByLabel('Filtruj produkty', { exact: true })).toBeDisabled();
  await expect(progress.locator('.ant-progress-bg')).toBeVisible();
  const movingBar = progress.locator('[aria-hidden]').first();
  await expect(movingBar).toHaveCSS('animation-name', 'loading-slide');
  const initialTransform = await movingBar.evaluate(el => getComputedStyle(el).transform);
  await expect.poll(() => movingBar.evaluate(el => getComputedStyle(el).transform)).not.toBe(initialTransform);
  await expect(page.getByText('Ładowanie listy produktów…', { exact: true })).toHaveCount(0);
  const typography = () => page.evaluate(() => {
    const selectors = [
      '[data-products-filters] .ant-input',
      '[data-products-filters] .ant-select-selection-item',
      '[data-products-actions] > [role="status"]',
      '[data-products-actions] .ant-btn',
      '[data-products-actions] [aria-current="page"]',
      '[data-products-table] .ant-table-thead th:nth-child(2)',
    ];
    return selectors.map(selector => {
      const style = getComputedStyle(document.querySelector(selector)!);
      return { selector, family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, lineHeight: style.lineHeight };
    });
  });
  const initialTypography = await typography();
  const panelFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(initialTypography.every(item => item.family === panelFont)).toBe(true);
  await page.screenshot({ path: 'test-results/products-boot-progress.png' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(page.locator('.ant-input-affix-wrapper')).toHaveCSS('background-color', 'rgb(28, 31, 38)');
  await page.screenshot({ path: 'test-results/products-boot-progress-dark.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await checkProgressPosition();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await progress.locator('[aria-hidden]').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  release();
  await page.waitForFunction(() => typeof (window as any).releaseCatalog === 'function');
  await expect(page.locator('astro-island[component-export="default"][ssr]')).toHaveCount(0, { timeout: 15000 });
  await expect(progress).toBeVisible();
  await expect(skeleton).toHaveCount(6);
  await expect(skeleton.first()).toBeVisible();
  await expect(page.getByLabel('Filtruj produkty', { exact: true })).toBeDisabled();
  await checkProgressPosition();
  await page.screenshot({ path: 'test-results/products-loading-hydrated.png' });
  await page.evaluate(() => (window as any).releaseCatalog());
  await expect(progress).toHaveCount(0, { timeout: 15000 });
  await expect(skeleton).toHaveCount(0);
  await expect(page.locator('[data-products-table]')).toBeVisible();
  await expect(page.getByLabel('Filtruj produkty', { exact: true })).toBeEnabled();
  await expect.poll(typography).toEqual(initialTypography);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await expect.poll(typography).toEqual(initialTypography);
});

test('advanced filters combine ranges and SKU, survive collapse and reset', async ({ page }) => {
  // Use the paginated local catalog. The static two-store fixture ignores filters.
  await page.addInitScript(() => {
    const products = Array.from({ length: 52 }, (_, i) => ({
      id: 'filter-' + i, name: i === 1 ? 'Kurtka B' : 'Produkt ' + i,
      sku: i === 0 ? 'KURTKA-A' : 'SKU-' + i, price: i === 1 ? 12000 : 100, status: 'publish',
    }));
    localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep', credentials: {} }, products,
    }));
  });
  await page.goto('/admin/produkty/lista');
  const toggle = page.getByRole('button', { name: /^Filtry/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('spinbutton', { name: 'Cena od', exact: true }).fill('11000');
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Kurtka B', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'SKU', exact: true }).fill('KURTKA-A');
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(0);
  const tags = page.locator('#products-advanced-filters .ant-tag-red');
  await expect(tags).toHaveText(['SKU: KURTKA-A', 'Cena od: 11000']);
  await toggle.click();
  await expect(page.getByRole('region', { name: 'Filtry zaawansowane' })).toBeHidden();
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(0);
  await toggle.click();
  await tags.filter({ hasText: 'SKU: KURTKA-A' }).locator('.ant-tag-close-icon').click();
  await expect(tags).toHaveText(['Cena od: 11000']);
  await expect(page.getByRole('textbox', { name: 'SKU', exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Kurtka B', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Wyczyść filtry zaawansowane' }).click();
  await expect(tags).toHaveCount(0);
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(50);
  await page.getByRole('spinbutton', { name: 'Waga do', exact: true }).fill('0');
  await expect(tags).toHaveText(['Waga do: 0']);
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Wyczyść filtry zaawansowane' }).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.getByRole('textbox', { name: 'SKU', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/product-filters-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  const background = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--control-background)';
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  await expect(page.locator('#products-advanced-filters .ant-input-affix-wrapper').first()).toHaveCSS('background-color', background);
  await expect(page.locator('#products-advanced-filters .ant-select-selector').filter({ has: page.locator('#product-filter-issue') })).toHaveCSS('background-color', background);
  await page.screenshot({ path: 'test-results/product-filters-dark.png' });
});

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

test('price and stock sorting works across pages and resets', async ({ page }) => {
  await fixture(page);
  const firstProduct = page.locator('.ant-table-tbody .ant-table-row').first().locator('.ant-btn-link');
  const priceHeader = page.getByRole('columnheader', { name: 'Cena', exact: true });
  await priceHeader.click();
  await expect(priceHeader).toHaveAttribute('aria-sort', 'ascending');
  await expect(firstProduct).toHaveText('Produkt 02');
  await priceHeader.click();
  await expect(priceHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(firstProduct).toHaveText('Kurtka B');
  await priceHeader.click();
  await expect(firstProduct).toHaveText('Kurtka A');
  const stockHeader = page.getByRole('columnheader', { name: 'Stan', exact: true });
  await stockHeader.click();
  await expect(firstProduct).toHaveText('Produkt 02');
  await stockHeader.click();
  await expect(stockHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(firstProduct).toHaveText('Kurtka A');
});

test('live filters, selection across pages and responsive containment', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await fixture(page);
  await expect(page.locator('nav[aria-label="Strony produktów"]')).toHaveCount(1);
  await expect(page.locator('[data-products-actions] nav[aria-label="Strony produktów"]')).toBeVisible();
  await expect(page.locator('.ant-pro-table-list-toolbar-setting-items')).toHaveCount(0);
  await expect(page.locator('.ant-table-thead .ant-table-filter-trigger')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Stan', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Status', exact: true })).toBeVisible();
  await expect(page.locator('[data-products-actions] input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator('[data-products-actions] > [role="status"]')).toHaveCount(1);
  await expect(page.locator('[data-products-actions] > :first-child')).toHaveText('0 zaznaczonych');
  await page.locator('.ant-table-thead input[type="checkbox"]').check();
  await expect(page.getByText('50 zaznaczonych', {exact:true})).toBeVisible();
  await page.locator('.ant-table-thead input[type="checkbox"]').uncheck();
  await expect(page.getByText('0 zaznaczonych', {exact:true})).toBeVisible();
  await page.getByRole('combobox', {name:'rozmiar strony'}).press('ArrowDown');
  await page.getByTitle('20', {exact:true}).click();
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(20);
  await page.getByRole('combobox', {name:'rozmiar strony'}).press('ArrowDown');
  await page.getByTitle('50', {exact:true}).click();
  await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(50);
  await page.getByLabel('Zaznacz Kurtka A', {exact:true}).check();
  await page.getByRole('button', { name: 'Następna strona' }).click();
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
  await page.getByRole('button', {name:'Akcje',exact:true}).click();
  await page.getByRole('menuitem', {name:'Usuń zaznaczone',exact:true}).click();
  const confirmation = page.getByRole('dialog', { name: 'Usunąć z katalogu Sellio?', exact: true });
  await expect(confirmation).toBeVisible();
  await expect.poll(async () => {
    const dialog = await confirmation.boundingBox();
    const shell = await page.locator('.page-shell').boundingBox();
    return Math.abs((dialog!.x + dialog!.width / 2) - (shell!.x + shell!.width / 2));
  }).toBeLessThan(2);
  expect(await page.evaluate(() => (window as any).catalogCalls.length)).toBe(0);
  await confirmation.getByRole('button', { name: 'Anuluj', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).catalogCalls.length)).toBe(0);
  await page.getByRole('button', {name:'Akcje',exact:true}).click();
  await page.getByRole('menuitem', {name:'Usuń zaznaczone',exact:true}).click();
  await confirmation.getByRole('button', { name: 'Usuń z katalogu', exact: true }).click();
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

test('advanced inputs keep focus while earlier catalog requests are pending', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/(async function previewRequest\([^)]*\)\s*\{)/, `$1
      if (String(input).includes('/catalog/products')) {
        const filters = JSON.parse(new URL(input, location.origin).searchParams.get('filters') || '{}');
        if (filters.sku === 'D' || filters.price_min === 3) {
          window.waitingForFilter = true;
          await new Promise(resolve => window.addEventListener('release-filter', resolve, { once: true }));
          window.waitingForFilter = false;
        }
      }`);
    await route.fulfill({ response, body });
  });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: /^Filtry/ }).click();
  for (const [field, first, rest, expectedRows] of [
    [page.getByRole('textbox', { name: 'SKU', exact: true }), 'D', 'EMO-001', 2],
    [page.getByRole('spinbutton', { name: 'Cena od', exact: true }), '3', '00', 1],
  ] as const) {
    await field.click();
    await page.keyboard.type(first);
    await page.waitForFunction(() => (window as any).waitingForFilter);
    await expect(field).toBeEnabled();
    await expect(field).toBeFocused();
    await page.keyboard.type(rest);
    await expect(field).toHaveValue(first + rest);
    await expect(page.locator('[data-products-table]')).toHaveAttribute('aria-busy', 'false');
    await page.evaluate(() => window.dispatchEvent(new Event('release-filter')));
    await page.waitForFunction(() => !(window as any).waitingForFilter);
    await expect(field).toBeFocused();
    await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(expectedRows);
  }
});
