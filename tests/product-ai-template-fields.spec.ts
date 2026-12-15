import { test, expect } from '@playwright/test';

test('AI fills all selected template descriptions and persists them', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const patched = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/, `$1
      if (String(input).endsWith('/allegro/templates')) return Response.json({templates:[{id:'default',name:'Domyślny szablon',status:'active',isDefault:true,sections:[]},{id:'grid',name:'Siatka x4',status:'active',sections:[1,2,3].map(i=>({id:String(i),type:'text',content:'[opis_dodatkowy_'+i+']',width:'full'}))}]});
      if (String(input).endsWith('/ai/settings')) return Response.json({configured:true,serverReady:true,model:'fixture',prompt:'Test'});
      if (String(input).endsWith('/ai/product-descriptions')) {
        const fields=JSON.parse(init.body).additionalFields;
        if (JSON.stringify(fields)!==JSON.stringify(['opis_dodatkowy_1','opis_dodatkowy_2','opis_dodatkowy_3'])) return Response.json({error:'Wrong template fields'},{status:400});
        return Response.json({shortDescription:'<p>Short generated</p>',description:'<p>Main generated</p>',additionalDescriptions:Object.fromEntries(fields.map((f,i)=>[f,'<p>Additional '+(i+1)+'</p>']))});
      }
    `);
    expect(patched).not.toBe(source);
    await route.fulfill({ response, body: patched });
  });
  await page.goto('/demo/produkty/lista/');
  await page.locator('.ant-table-tbody button:visible').first().click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.locator('[data-information-template]').click();
  await page.getByText('Siatka x4', { exact: true }).click();
  await expect(page.locator('[data-rich-editor="description_additional_3"]')).toBeAttached();
  const short = page.locator('[data-rich-editor="short_description"] [data-editor-html]');
  await page.locator('[data-ai-description-open]').click();
  const modal = page.locator('.product-ai-modal');
  await modal.getByRole('button', { name: 'Generuj', exact: true }).click();
  await expect(modal.locator('[data-ai-additional-preview]')).toHaveCount(3);
  await expect(modal.locator('[data-ai-short-preview]')).toHaveText('Short generated');
  await modal.getByRole('button', { name: 'Zastosuj w edytorze' }).click();
  for (let i=1;i<=3;i++) await expect(page.locator(`[data-rich-editor="description_additional_${i}"] [data-editor-html]`)).toHaveValue(`<p>Additional ${i}</p>`);
  await expect(short).toHaveValue('<p>Short generated</p>');
  await expect(page.locator('[data-rich-editor="description"] [data-editor-html]')).toHaveValue('<p>Main generated</p>');
  await page.locator('.product-editor-ant-modal').getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sellnexo-public-demo-v2'))).toContain('Additional 3');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sellnexo-public-demo-v2'))).toContain('Short generated');
  await page.reload();
  await page.locator('.ant-table-tbody button:visible').first().click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await expect(page.locator('[data-information-template]')).toContainText('Siatka x4');
  await expect(page.locator('input[name="allegro_template_id"]')).toHaveValue('grid');
  await expect(page.locator('[data-rich-editor="description_additional_3"] [data-editor-html]')).toHaveValue('<p>Additional 3</p>');
});
