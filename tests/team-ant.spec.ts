import { test, expect } from '@playwright/test';

test('Ant team management preserves workflows and responsive layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    let members = [{user_id:'owner',email:'owner@example.com',role:'owner',profiles:{full_name:'Właściciel'},last_sign_in_at:'2026-01-01',canManage:false},{user_id:'member',email:'jan@example.com',role:'member',profiles:{full_name:'Jan Kowalski'},canManage:true}];
    export async function previewRequest(url, init={}) {
      if (!String(url).includes('/api/team')) return Response.json({});
      const input=JSON.parse(init.body||'{}');
      if(init.method==='DELETE') members=members.filter(m=>m.user_id!==input.user_id);
      if(init.method==='PATCH') members=members.map(m=>m.user_id===input.user_id?{...m,role:input.role}:m);
      if(init.method==='POST' && !members.some(m=>m.email===input.email)) members.push({user_id:'new',email:input.email,profiles:{full_name:input.full_name},role:input.role,canManage:true});
      return Response.json({members,message:'Operacja zakończona.'});
    }
  ` }));
  await page.goto('/demo/uzytkownicy');
  const rows = page.locator('.team-ant-member');
  await expect(rows).toHaveCount(2);
  await expect(page.getByLabel('Imię i nazwisko', { exact: true })).toHaveCSS('min-height', '42px');
  await expect(page.locator('.team-ant-actions .ant-select').first()).toHaveCSS('height', '42px');
  await expect(rows.first().getByRole('button', { name: /Usuń/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Wyślij zaproszenie' }).click();
  await expect(page.getByText('Podaj poprawny adres e-mail.')).toBeVisible();
  await page.getByLabel('Imię i nazwisko', { exact: true }).fill('Anna Nowak');
  await page.getByLabel('Adres e-mail', { exact: true }).fill('anna@example.com');
  await page.getByRole('button', { name: 'Wyślij zaproszenie' }).click();
  await expect(rows).toHaveCount(3);
  await rows.nth(1).getByRole('button', { name: 'Wyślij ponownie' }).click();
  await expect(page.locator('[data-team-feedback]')).toContainText('Operacja zakończona');
  await page.getByRole('combobox', { name: 'Rola użytkownika Jan Kowalski' }).press('ArrowDown');
  await page.getByTitle('Administrator', { exact: true }).click();
  await rows.nth(1).getByRole('button', { name: 'Anuluj', exact: true }).click();
  await expect(rows.nth(1).locator('.ant-select-selection-item')).toHaveText('Współpracownik');
  await page.getByRole('combobox', { name: 'Rola użytkownika Jan Kowalski' }).press('ArrowDown');
  await page.getByTitle('Administrator', { exact: true }).click();
  await rows.nth(1).getByRole('button', { name: 'Zapisz rolę', exact: true }).click();
  await expect(rows.nth(1).locator('.ant-select-selection-item')).toHaveText('Administrator');
  for (const width of [320,768,1024,1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(400); // Let the shared shell's responsive transition finish.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await page.screenshot({path:'test-results/team-ant.png', fullPage:true});
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await page.waitForTimeout(500); // Wait for the shared theme transition and Ant token update.
  await page.screenshot({path:'test-results/team-ant-dark.png', fullPage:true});
  await page.getByRole('button', {name:'Usuń użytkownika Jan Kowalski',exact:true}).click();
  await page.getByRole('button', {name:'Anuluj',exact:true}).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', {name:'Usuń użytkownika Jan Kowalski',exact:true}).click();
  await page.locator('.ant-popconfirm').getByRole('button',{name:'Usuń użytkownika',exact:true}).click();
  await expect(rows).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('demo displays blocked operations honestly', async ({page}) => {
  await page.goto('/demo/uzytkownicy');
  await expect(page.locator('.team-ant .ant-alert')).toContainText('To wersja demo');
  await page.getByRole('button',{name:'Odśwież listę członków'}).click();
  await expect(page.locator('.team-ant .ant-alert')).toContainText('To wersja demo');
});

test('team form is styled before hydration', async ({browser, baseURL}) => {
  const context = await browser.newContext({javaScriptEnabled:false, baseURL});
  const page = await context.newPage();
  await page.goto('/demo/uzytkownicy');
  await expect(page.locator('.team-ant .ant-card').first()).toHaveCSS('border-top-style','solid');
  await expect(page.locator('.team-ant input').first()).toHaveCSS('border-top-width','1px');
  await context.close();
});
