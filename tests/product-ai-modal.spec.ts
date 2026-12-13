import { test, expect } from '@playwright/test';

test('Ant AI generator selects prompts, previews and applies both descriptions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const patched = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/, `$1
      if (String(input).endsWith('/ai/settings')) return Response.json({configured:true,serverReady:true,model:'test',keyHint:'test',prompt:'# Domyślny',prompts:[{id:'p1',name:'Zapisany testowy',prompt:'# Wybrany prompt'}]});
      if (String(input).endsWith('/ai/product-descriptions')) {
        if (JSON.parse(init.body).prompt !== '# Własny prompt') return Response.json({error:'Nie wysłano własnego promptu'}, {status:400});
        return Response.json({shortDescription:'<p>Nowy krótki opis</p>',description:'<p>Nowy pełny opis</p>'});
      }
    `);
    expect(patched).not.toBe(source);
    await route.fulfill({ response, body: patched });
  });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.getByRole('button', { name: 'Generuj opis z AI', exact: true }).click();
  const modal = page.locator('.product-ai-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toHaveValue('# Domyślny');
  await modal.locator('.ant-select-selector').click();
  await page.getByText('Zapisany testowy', { exact: true }).last().click();
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toHaveValue('# Wybrany prompt');
  await modal.getByRole('textbox', { name: 'Prompt dla tego produktu' }).fill('# Własny prompt');
  await modal.getByText('Podgląd Markdown', { exact: true }).click();
  await expect(modal.locator('[data-prompt-markdown]')).toContainText('Własny prompt');
  const preview = modal.locator('[data-prompt-markdown]');
  const backgrounds: string[] = [];
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await expect.poll(() => preview.evaluate(node => {
      const style = getComputedStyle(node);
      return style.backgroundColor === getComputedStyle(node.closest('.ant-card')!).backgroundColor
        && style.paddingTop === style.getPropertyValue('--ai-space').trim();
    })).toBe(true);
    backgrounds.push(await preview.evaluate(node => getComputedStyle(node).backgroundColor));
  }
  expect(backgrounds[0]).not.toBe(backgrounds[1]);
  await expect(modal.locator('.ai-prompt-markdown, .ai-preview')).toHaveCount(0);
  await modal.getByText('Edycja', { exact: true }).click();
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toHaveValue('# Własny prompt');
  await modal.getByRole('button', { name: 'Generuj', exact: true }).click();
  await expect(modal.locator('[data-ai-long-preview]')).toHaveText('Nowy pełny opis');
  await modal.getByRole('button', { name: 'Zastosuj w edytorze' }).click();
  await expect(modal).not.toBeVisible();
  await expect(page.locator('[data-rich-editor="description"] [data-editor-visual]')).toHaveText('Nowy pełny opis');
  await expect(page.locator('[data-rich-editor="short_description"] [data-editor-visual]')).toHaveText('Nowy krótki opis');
  expect(errors).toEqual([]);
});

test('AI settings failure disables generation and permits closing', async ({ page }) => {
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.getByRole('button', { name: 'Generuj opis z AI', exact: true }).click();
  const modal = page.locator('.product-ai-modal');
  await expect(modal.getByRole('alert')).toContainText('podgląd lokalny');
  await modal.getByRole('textbox', { name: 'Prompt dla tego produktu' }).fill('Własny prompt bez zapisanego szablonu');
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toHaveValue('Własny prompt bez zapisanego szablonu');
  await expect(modal.getByRole('button', { name: 'Generuj', exact: true })).toBeDisabled();
  await expect(modal.getByRole('button', { name: 'Zastosuj w edytorze' })).toBeDisabled();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const sidebar of ['expanded', 'collapsed']) {
      await page.evaluate(value => { document.documentElement.dataset.sidebar = value; }, sidebar);
      await expect.poll(async () => {
        const shell = await page.locator('.page-shell').boundingBox();
        const box = await modal.boundingBox();
        return !!shell && !!box && box.x >= shell.x && box.x + box.width <= shell.x + shell.width + 1;
      }).toBe(true);
    }
  }
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(modal).toBeVisible();
    const bounds = await modal.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    expect(await modal.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await modal.getByRole('button', { name: 'Anuluj', exact: true }).click();
  await expect(modal).not.toBeVisible();
});
