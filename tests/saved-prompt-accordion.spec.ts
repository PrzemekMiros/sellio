import { test, expect } from '@playwright/test';

test('saved prompts expand exclusively, preserve edits and open new entries', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    let settings = {configured:true,serverReady:true,model:'test',prompt:'Domyślny',prompts:[{id:'one',name:'Sklep Offroad',prompt:'Pierwszy prompt'},{id:'two',name:'Krzesła',prompt:'Drugi prompt'}]};
    export async function previewRequest(url, init = {}) {
      if (init.method === 'PUT') settings = {...settings,...JSON.parse(init.body)};
      return Response.json(settings);
    }
  ` }));
  await page.goto('/admin/model-opisow-ai/');
  const cards = page.locator('.ai-prompts-card .ant-collapse-item');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.ai-prompts-card [aria-expanded="true"]')).toHaveCount(0);
  await cards.first().locator('.ant-collapse-header').focus();
  await page.keyboard.press('Enter');
  await expect(cards.first().locator('.ant-collapse-header')).toHaveAttribute('aria-expanded', 'true');
  await cards.first().getByLabel('Nazwa promptu').fill('Nowa nazwa');
  await cards.first().getByLabel('Treść promptu').fill('Zmieniona treść');
  await expect(cards.first().locator('.ant-collapse-header')).toContainText('Nowa nazwa');
  await cards.nth(1).locator('.ant-collapse-header').click();
  await expect(cards.first().locator('.ant-collapse-header')).toHaveAttribute('aria-expanded', 'false');
  await expect(cards.first().getByLabel('Treść promptu')).toHaveValue('Zmieniona treść');
  await page.getByRole('button', { name: 'Dodaj prompt' }).click();
  await expect(cards).toHaveCount(3);
  await expect(cards.last().getByLabel('Nazwa promptu')).toBeFocused();
  await cards.last().getByLabel('Nazwa promptu').fill('Nowy wariant');
  await cards.last().getByLabel('Treść promptu').fill('Nowa treść');
  await page.getByRole('button', { name: 'Zapisz konfigurację' }).click();
  await expect(page.locator('[data-ai-feedback]')).toContainText('zapisana');
  await cards.first().locator('.ant-collapse-header').click();
  await expect(cards.first().getByLabel('Treść promptu')).toHaveValue('Zmieniona treść');
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await cards.first().evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await cards.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/saved-prompt-accordion.png' });
  await cards.first().getByRole('button', { name: 'Usuń prompt' }).click();
  await page.getByRole('button', { name: 'Anuluj', exact: true }).click();
  await expect(cards).toHaveCount(3);
  await cards.first().getByRole('button', { name: 'Usuń prompt' }).click();
  await page.locator('.ant-popconfirm').getByRole('button', { name: 'Usuń prompt', exact: true }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.locator('[data-ai-feedback]')).toContainText('niezapisane zmiany');
});
