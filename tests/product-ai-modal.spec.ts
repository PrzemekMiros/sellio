import { test, expect } from '@playwright/test';

test('Ant AI generator selects prompts, previews and applies both descriptions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const patched = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/, `$1
      if (String(input).endsWith('/ai/settings')) { await new Promise(resolve => window.addEventListener('test:ai-settings-ready', resolve, {once:true})); return Response.json({configured:true,serverReady:true,model:'test',keyHint:'test',prompt:'# Domyślny',prompts:[{id:'p1',name:'Zapisany testowy',prompt:'# Wybrany prompt'}]}); }
      if (String(input).endsWith('/ai/product-descriptions')) {
        if (JSON.parse(init.body).prompt !== '# Własny prompt') return Response.json({error:'Nie wysłano własnego promptu'}, {status:400});
        return Response.json({shortDescription:'<p>Nowy krótki opis</p>',description:'<p>Nowy pełny opis</p>'});
      }
    `);
    expect(patched).not.toBe(source);
    await route.fulfill({ response, body: patched });
  });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Zestaw mebli ogrodowych Verona', exact: true }).click();
  const productName = page.locator('.product-editor-ant-host input[name="name"]:visible');
  await productName.fill('Niezapisana nazwa produktu');
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.getByRole('button', { name: 'Generuj opis z AI', exact: true }).click();
  const modal = page.locator('.product-ai-modal');
  await expect(modal).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.locator('.ant-modal-mask:visible')).toHaveCount(1);
  await expect(page.getByRole('dialog').locator('.product-ai-modal')).toBeVisible();
  await expect(modal.getByRole('status')).toHaveText('Ładowanie konfiguracji generatora opisów AI');
  await expect(modal.getByRole('button', { name: 'Generuj', exact: true })).toBeDisabled();
  const skeleton = modal.locator('[data-ai-prompt-skeleton]');
  await expect(skeleton).toBeVisible();
  await expect.poll(() => modal.evaluate(node => getComputedStyle(node).transform)).toBe('none');
  const loadingBounds = await skeleton.boundingBox();
  const loadingCard = await modal.locator('.ant-card').first().boundingBox();
  await page.screenshot({ path: 'test-results/ai-generator-skeleton.png' });
  await page.evaluate(() => window.dispatchEvent(new Event('test:ai-settings-ready')));
  await expect(skeleton).toHaveCount(0);
  const loadedBounds = await modal.getByRole('textbox', { name: 'Prompt dla tego produktu' }).boundingBox();
  const loadedCard = await modal.locator('.ant-card').first().boundingBox();
  for (const dimension of ['width', 'height'] as const) {
    expect(Math.abs(loadingBounds![dimension] - loadedBounds![dimension])).toBeLessThanOrEqual(1);
    expect(Math.abs(loadingCard![dimension] - loadedCard![dimension])).toBeLessThanOrEqual(1);
  }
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
  const shortCard = modal.locator('[data-ai-short-preview]').locator('..').locator('..');
  const longCard = modal.locator('[data-ai-long-preview]').locator('..').locator('..');
  const shortBox = await shortCard.boundingBox();
  const longBox = await longCard.boundingBox();
  const previewBox = await modal.locator('[data-ai-preview]').boundingBox();
  expect(longBox!.y).toBeGreaterThanOrEqual(shortBox!.y + shortBox!.height);
  expect(Math.abs(shortBox!.width - longBox!.width)).toBeLessThanOrEqual(1);
  expect(longBox!.width).toBeGreaterThan(previewBox!.width * 0.9);
  await page.screenshot({ path: 'test-results/ai-single-window-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(modal.locator('[data-ai-long-preview]')).toBeVisible();
  expect(await modal.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await modal.getByText('Ustawienia', { exact: true }).click();
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toBeVisible();
  await modal.getByText('Wynik', { exact: true }).first().click();
  await expect(modal.locator('[data-ai-long-preview]')).toBeVisible();
  await page.screenshot({ path: 'test-results/ai-single-window-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await modal.getByRole('button', { name: 'Wróć do produktu', exact: true }).click();
  await expect(modal).not.toBeVisible();
  const reopen = page.getByRole('button', { name: 'Generuj opis z AI', exact: true });
  await expect(reopen).toBeFocused();
  await expect(page.locator('.product-editor-ant-host input[name="name"]').last()).toHaveValue('Niezapisana nazwa produktu');
  await reopen.click();
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toHaveValue('# Własny prompt');
  await expect(modal.locator('[data-ai-long-preview]')).toHaveText('Nowy pełny opis');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await modal.getByRole('button', { name: 'Zastosuj opis' }).click();
  await expect(modal).not.toBeVisible();
  await expect(page.locator('[data-rich-editor="description"] [data-editor-visual]')).toHaveText('Nowy pełny opis');
  await expect(page.locator('[data-rich-editor="short_description"] [data-editor-visual]')).toHaveText('Nowy krótki opis');
  expect(errors).toEqual([]);
});

test('AI settings failure disables generation and permits closing', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const patched = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/,
      `$1 if (String(input).endsWith('/ai/settings')) return Response.json({error:'Nie udało się pobrać konfiguracji'}, {status:503});`);
    expect(patched).not.toBe(source);
    await route.fulfill({ response, body: patched });
  });
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Zestaw mebli ogrodowych Verona', exact: true }).click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.getByRole('button', { name: 'Generuj opis z AI', exact: true }).click();
  const modal = page.locator('.product-ai-modal');
  await expect(modal.getByRole('alert')).toContainText('Nie udało się pobrać konfiguracji');
  await modal.getByRole('textbox', { name: 'Prompt dla tego produktu' }).fill('Własny prompt bez zapisanego szablonu');
  await expect(modal.getByRole('textbox', { name: 'Prompt dla tego produktu' })).toHaveValue('Własny prompt bez zapisanego szablonu');
  await expect(modal.getByRole('button', { name: 'Generuj', exact: true })).toBeDisabled();
  await expect(modal.getByRole('button', { name: 'Zastosuj opis' })).toBeDisabled();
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
  await modal.getByRole('button', { name: 'Wróć bez zastosowania', exact: true }).click();
  await expect(modal).not.toBeVisible();
});
