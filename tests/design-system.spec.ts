import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/ustawienia/design-system');
  await expect(page.locator('[data-design-catalog]')).toHaveAttribute('data-initialized','true');
});

test('catalog inventory and table selection across pages, filters and batch retry', async ({ page }) => {
  await page.getByRole('tab',{name:'Tabele',exact:true}).click();
  await expect(page.locator('.ds-section')).toHaveCount(11);
  await expect(page.locator('.ds-icons > div')).toHaveCount(31);
  await page.locator('[data-ds-select-page]').check();
  await expect(page.locator('[data-ds-selected]')).toHaveText('3 zaznaczonych');
  await page.locator('[data-ds-next]').click();
  await expect(page.locator('[data-ds-selected]')).toHaveText('3 zaznaczonych');
  await expect(page.locator('[data-ds-select-page]')).not.toBeChecked();
  await page.locator('[data-ds-select-filtered]').click();
  await expect(page.locator('[data-ds-selected]')).toHaveText('6 zaznaczonych');
  await page.locator('[data-ds-bulk]').click();
  await page.getByRole('button',{name:'Uruchom demo'}).click();
  await expect(page.locator('[data-ds-batch-summary]')).toHaveText('Zakończono: 5 z 6. Błędy: 1.');
  await page.locator('[data-ds-retry]').click();
  await expect(page.locator('[data-ds-batch-summary]')).toHaveText('Zakończono: 6 z 6. Błędy: 0.');
  await expect(page.locator('[data-ds-retry]')).toBeDisabled();
  await page.locator('[data-ds-search]').fill('SNX-001');
  await expect(page.locator('[data-ds-rows] tr')).toHaveCount(1);
  await expect(page.locator('[data-ds-selected]')).toHaveText('0 zaznaczonych');
  await page.locator('[data-ds-store]').selectOption('PrestaShop');
  await expect(page.locator('[data-ds-rows]')).toContainText('Brak wyników');
  await expect(page.locator('[data-ds-select-page]')).toBeDisabled();
});

test('keyboard tabs and modal confirmation restore focus and reset', async ({ page }) => {
  await page.getByRole('tab',{name:'Nawigacja',exact:true}).click();
  const first=page.getByRole('tab',{name:'Produkt',exact:true});
  await first.focus(); await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab',{name:'Sprzedaż i magazyn'})).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Ceny, podatki');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab',{name:'Relacje'})).toBeFocused();
  await page.getByRole('tab',{name:'Okna dialogowe',exact:true}).click();
  const opener=page.getByRole('button',{name:'Potwierdzenie usunięcia',exact:true});
  await opener.click();
  await expect(page.locator('#ds-confirm')).toBeVisible();
  await expect(page.locator('[data-ds-confirm-submit]')).toBeDisabled();
  await page.locator('[data-ds-confirm-check]').check();
  await expect(page.locator('[data-ds-confirm-submit]')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(page.locator('[data-ds-confirm-submit]')).toBeDisabled();
});

test('editor sanitizes HTML, counts prompt and handles template sections', async ({ page }) => {
  await page.getByRole('tab',{name:'Edytory',exact:true}).click();
  await page.locator('[data-ds-mode=html]').click();
  await page.locator('[data-ds-html]').fill('<p onclick="alert(1)">Test</p><script>alert(1)</script><img src=x onerror=alert(1)><h2>Tytuł</h2>');
  await page.locator('[data-ds-mode=visual]').click();
  await expect(page.locator('[data-ds-visual]')).toHaveText('TestTytuł');
  await expect(page.locator('[data-ds-visual] [onclick], [data-ds-visual] img, [data-ds-visual] script')).toHaveCount(0);
  await page.getByRole('button',{name:'Link',exact:true}).click();
  await page.locator('[data-ds-link-url]').fill('javascript:alert(1)');
  await page.getByRole('button',{name:'Wstaw link',exact:true}).click();
  await expect(page.locator('[data-ds-link-error]')).toContainText('Wpisz poprawny adres');
  await page.locator('[data-ds-link-url]').fill('https://example.com');
  await page.getByRole('button',{name:'Wstaw link',exact:true}).click();
  await expect(page.locator('[data-ds-visual] a')).toHaveAttribute('href','https://example.com');
  await page.locator('[data-ds-prompt]').fill('Test');
  await expect(page.locator('[data-ds-prompt-count]')).toHaveText('4 / 20 000 znaków');
  await page.getByRole('button',{name:'+ Zdjęcie',exact:true}).click();
  await expect(page.locator('.ds-template-row')).toHaveCount(2);
  await page.getByRole('button',{name:'Usuń sekcję Zdjęcie',exact:true}).click();
  await expect(page.locator('.ds-template-row')).toHaveCount(1);
});

test('local interactions do not make mutation requests', async ({ page }) => {
  await page.getByRole('tab',{name:'Formularze',exact:true}).click();
  const mutations: string[]=[];
  page.on('request',request => { if (!['GET','HEAD','OPTIONS'].includes(request.method())) mutations.push(request.url()); });
  await page.locator('#ds-controls').getByRole('button',{name:'Zapisz',exact:true}).click();
  await page.getByRole('tab',{name:'Okna dialogowe',exact:true}).click();
  await page.locator('#ds-dialogs').getByRole('button',{name:'Formularz połączenia'}).click();
  await page.locator('#ds-connection').getByRole('button',{name:'Sprawdź formularz'}).click();
  await expect(page.locator('[data-ds-toast]')).toContainText('Połączenie nie zostało zapisane');
  expect(mutations).toEqual([]);
});

test('light/dark and small screens have no document overflow or JS errors', async ({ page }) => {
  const errors: string[]=[]; page.on('pageerror',error => errors.push(error.message));
  await page.reload();
  await expect(page.locator('[data-design-catalog]')).toHaveAttribute('data-initialized','true');
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    for (const theme of ['light','dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme=theme; },theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await expect(page.locator('#ds-foundations')).toBeVisible();
    }
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  expect(await page.locator('.ds-dots i').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(errors).toEqual([]);
});

test('catalog reinitializes once after sidebar navigation', async ({ page }) => {
  for (let i=0;i<2;i++) {
    await page.locator('#sidebar').getByRole('link',{name:'Dane konta',exact:true}).click();
    await expect(page).toHaveURL(/ustawienia\/dane-konta\/?$/);
    await expect(page.locator('[data-design-catalog]')).toHaveCount(0);
    await page.locator('#sidebar').getByRole('link',{name:'Design system',exact:true}).click();
    await expect(page.locator('[data-design-catalog]')).toHaveAttribute('data-initialized','true');
    await page.getByRole('tab',{name:'Edytory',exact:true}).click();
    await page.getByRole('button',{name:'+ Zdjęcie',exact:true}).click();
    await expect(page.locator('.ds-template-row')).toHaveCount(2);
  }
});
