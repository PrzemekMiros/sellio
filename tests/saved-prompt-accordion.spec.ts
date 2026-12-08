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
  const cards = page.locator('.saved-prompt');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.saved-prompt[open]')).toHaveCount(0);
  await cards.first().locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(cards.first()).toHaveAttribute('open', '');
  await cards.first().getByLabel('Nazwa promptu').fill('Nowa nazwa');
  await cards.first().getByLabel('Treść promptu').fill('Zmieniona treść');
  await expect(cards.first().locator('summary')).toHaveText('Nowa nazwa');
  await cards.nth(1).locator('summary').click();
  await expect(cards.first()).not.toHaveAttribute('open', '');
  await expect(cards.first().getByLabel('Treść promptu')).toHaveValue('Zmieniona treść');
  await page.getByRole('button', { name: 'Dodaj prompt', exact: true }).click();
  await expect(cards).toHaveCount(3);
  await expect(cards.last().getByLabel('Nazwa promptu')).toBeFocused();
  await cards.last().getByLabel('Nazwa promptu').fill('Nowy wariant');
  await cards.last().getByLabel('Treść promptu').fill('Nowa treść');
  await page.getByRole('button', { name: 'Zapisz konfigurację' }).click();
  await expect(page.locator('[data-ai-feedback]')).toContainText('zapisana');
  await cards.first().locator('summary').click();
  await expect(cards.first().getByLabel('Treść promptu')).toHaveValue('Zmieniona treść');
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await cards.first().evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
  }
  await cards.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/saved-prompt-accordion.png' });
});
