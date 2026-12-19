import { test, expect } from '@playwright/test';

test('account demo uses Ant forms, validates inputs and blocks real changes', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demo/ustawienia/dane-konta');
  await expect(page.getByLabel('Imię i nazwisko',{exact:true})).toHaveValue('Podgląd lokalny');
  await expect(page.getByLabel('Adres e-mail',{exact:true})).toHaveAttribute('readonly','');
  expect(await page.getByLabel('Imię i nazwisko',{exact:true}).evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(48, 0);
  await page.getByLabel('Imię i nazwisko',{exact:true}).fill('A');
  await page.getByRole('button',{name:'Zapisz dane'}).click();
  await expect(page.getByText('Imię i nazwisko musi mieć od 2 do 120 znaków.')).toBeVisible();
  await page.getByLabel('Imię i nazwisko',{exact:true}).fill('Anna Nowak');
  await page.getByRole('button',{name:'Zapisz dane'}).click();
  await expect(page.locator('[data-profile-feedback]')).toContainText('wyłączone');
  await page.getByLabel('Nowe hasło',{exact:true}).fill('test-password-123');
  await page.getByLabel('Powtórz hasło',{exact:true}).fill('different-password');
  await page.getByRole('button',{name:'Zmień hasło'}).click();
  await expect(page.getByText('Hasła muszą być takie same.')).toBeVisible();
  await page.getByLabel('Powtórz hasło',{exact:true}).fill('test-password-123');
  await page.getByRole('button',{name:'Zmień hasło'}).click();
  await expect(page.locator('[data-password-feedback]')).toContainText('wyłączona');
  await page.getByRole('button',{name:'Przejdź do usuwania konta'}).click();
  await expect(page.locator('[data-delete-account-status]')).toContainText('wyłączone');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.account-ant-danger a')).toHaveAttribute('href','/demo/uzytkownicy/');
  for (const width of [320,768,1024,1440]) {
    await page.setViewportSize({width,height:1000});
    await page.waitForTimeout(400);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await page.reload();
  await expect(page.getByLabel('Imię i nazwisko',{exact:true})).toHaveValue('Podgląd lokalny');
  await page.screenshot({path:'test-results/account-ant.png',fullPage:true});
  expect(errors).toEqual([]);
});

test('account deletion requires confirmation and never automatically retries', async ({page}) => {
  await page.route('**/src/lib/auth.ts*', route => route.fulfill({contentType:'application/javascript',body:`
    export const supabaseUrl='https://fixture.invalid'; export const supabaseKey='fixture';
    export const isDemo=()=>true; export const isLocalPreview=()=>false;
    export const accessToken=async()=> 'fixture-token';
    export const authenticatedFetch=async()=>Response.json({});
    export const databaseFetch=async()=>Response.json({});
    export const authClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:'fixture-token',user:{id:'fixture'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getUser:async()=>({data:{user:{id:'fixture',email:'fixture@example.com',user_metadata:{full_name:'Test User'}}}}),updateUser:async()=>({data:{user:{id:'fixture'}}}),signOut:async()=>({})}});
  `}));
  let deletes=0;
  await page.route('**/api/account', route => {
    if(route.request().method()==='DELETE') {deletes++; return route.fulfill({status:500,json:{error:'Niepewny wynik. Sprawdź stan konta.'}});}
    return route.fulfill({json:{canDelete:true,email:'fixture@example.com'}});
  });
  await page.goto('/demo/ustawienia/dane-konta');
  await expect(page.getByLabel('Imię i nazwisko',{exact:true})).toHaveValue('Test User');
  await page.getByRole('button',{name:'Przejdź do usuwania konta'}).click();
  const modal=page.getByRole('dialog');
  await expect(modal).toBeVisible();
  const submit=modal.getByRole('button',{name:'Trwale usuń konto'});
  await expect(submit).toBeDisabled();
  await modal.getByLabel('Wpisz adres e-mail swojego konta').fill('wrong@example.com');
  await modal.getByRole('checkbox').check();
  await expect(submit).toBeDisabled();
  await modal.getByLabel('Wpisz adres e-mail swojego konta').fill('fixture@example.com');
  await submit.click();
  await expect(modal.getByRole('status')).toContainText('Niepewny wynik');
  await expect(modal.getByRole('checkbox')).not.toBeChecked();
  await expect(submit).toBeDisabled();
  expect(deletes).toBe(1);
  await modal.getByRole('button',{name:'Anuluj',exact:true}).click();
  await expect(modal).not.toBeVisible();
});

test('account initial production HTML has Ant styles',async({browser})=>{
  const context=await browser.newContext({javaScriptEnabled:false});
  const page=await context.newPage();
  await page.goto('http://localhost:4321/demo/ustawienia/dane-konta');
  await expect(page.locator('.account-ant .ant-card').first()).toHaveCSS('border-top-style','solid');
  expect(await page.locator('[data-account-fullname]').evaluate(element => element.getBoundingClientRect().height)).toBeCloseTo(48, 0);
  await context.close();
});
