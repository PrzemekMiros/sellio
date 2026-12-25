import { test, expect } from '@playwright/test';

test('admin connects to sandbox and confirms the selected quote before creating a shipment', async ({page}) => {
  const user = { id: 'fixture-user', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });

  let connected = false;
  let orders = 0;
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.hostname !== 'localhost') return route.abort();
    if (url.pathname === '/v1/admin/integrations/polkurier') {
      if (req.method() === 'PUT') {
        expect(req.postDataJSON()).toEqual({login:'48219',sandbox:true,token:'test-token'});
        connected = true;
      }
      if (req.method() === 'POST') {
        const input = req.postDataJSON();
        expect(input.sandbox).toBe(true);
        if (input.action === 'list') return route.fulfill({json:{total:0,rows:[]}});
        if (input.action === 'quote') return route.fulfill({json:{prices:[{name:'DPD',code:'DPD',gross:21.86}]}});
        expect(input).toMatchObject({action:'create',reference:'ABC-1',code:'DPD',gross:21.86,confirm:true});
        orders++;
        return route.fulfill({json:{number:'1-1',gross:21.86,paid:true}});
      }
      return route.fulfill({ json: { connected, canManage:true, ...(connected && {sandbox:true,login:'48219'}) } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({json:[]});
    return route.continue();
  });
  await page.goto('/admin/integracje');
  await page.getByRole('button', {name:/Dodaj integrację/}).click();
  await page.locator('[data-integration-choice=polkurier]').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('ID konta Polkurier').fill('48219');
  await dialog.getByLabel('Token API', {exact:true}).fill('test-token');
  await dialog.getByText('Sprawdź i połącz').click();
  await dialog.getByText('Otwórz przesyłki').click();
  await page.getByRole('button',{name:/Nowa przesyłka/}).click();
  for (const [id,value] of Object.entries({reference:'ABC-1',description:'Paczka',length:'20',width:'20',height:'10',weight:'5'}))
    await dialog.locator('#'+id).fill(value);
  for (const side of ['sender','recipient']) {
    for (const [id,value] of Object.entries({person:'Test',street:'Testowa',housenumber:'1',postcode:'60-001',city:'Poznań',email:'test@example.invalid',phone:'123456789'}))
      await dialog.locator('#'+side+'_'+id).fill(value);
  }
  await dialog.getByText('Wyceń przesyłkę').click();
  await dialog.getByText('Wybierz', {exact:true}).click();
  expect(orders).toBe(0);
  await page.getByRole('button',{name:'Utwórz',exact:true}).click();
  await expect(page.getByText(/Utworzono zlecenie 1-1/)).toBeVisible();
  expect(orders).toBe(1);
});
