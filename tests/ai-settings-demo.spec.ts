import { test, expect } from '@playwright/test';

test('demo AI preferences survive repeated saves and reload without API credentials or requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (/\/(v1|api|rest\/v1|auth\/v1)\//.test(new URL(request.url()).pathname)) requests.push(request.url());
  });
  await page.goto('/demo/model-opisow-ai');
  const save = page.getByRole('button', { name: 'Zapisz konfigurację' });
  await expect(save).toBeEnabled();
  await expect(page.getByLabel('Klucz API OpenAI')).toBeDisabled();
  await expect(page.getByText('Podgląd demo', { exact: true })).toBeVisible();
  await page.getByLabel('Model', { exact: true }).fill('test-model');
  await page.getByLabel('Domyślny prompt', { exact: true }).fill('Opis testowy po polsku.');
  await page.getByRole('button', { name: /Dodaj prompt$/ }).click();
  await save.click();
  await expect(page.locator('[data-ai-feedback]')).toContainText('Nazwa promptu nr 1 jest wymagana');
  await page.getByLabel('Nazwa promptu', { exact: true }).fill('Wariant testowy');
  await page.getByLabel('Treść promptu', { exact: true }).fill('Opisz parametry produktu.');
  await save.click();
  await expect(page.locator('[data-ai-feedback]')).toContainText('Konfiguracja demo została zapisana');
  await expect(save).toBeEnabled();
  await page.getByLabel('Model', { exact: true }).fill('test-model-2');
  await save.click();
  await expect(page.locator('[data-ai-feedback]')).toContainText('Konfiguracja demo została zapisana');
  await page.reload();
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('test-model-2');
  await expect(page.getByLabel('Domyślny prompt', { exact: true })).toHaveValue('Opis testowy po polsku.');
  await page.getByText('Wariant testowy', { exact: true }).click();
  await expect(page.getByLabel('Treść promptu', { exact: true })).toHaveValue('Opisz parametry produktu.');
  await page.getByRole('button', { name: /Usuń prompt$/ }).click();
  await page.locator('.ant-popconfirm').getByRole('button', { name: /Usuń prompt$/ }).click();
  await save.click();
  await expect(page.locator('[data-ai-feedback]')).toContainText('Konfiguracja demo została zapisana');
  await page.reload();
  await expect(page.getByText('Nie masz jeszcze zapisanych promptów.')).toBeVisible();
  const result = await page.evaluate(async () => {
    // Exercise the real preview adapter, including clients that send an API key.
    const modulePath = '/src/lib/local-preview.ts';
    const { previewRequest } = await import(modulePath);
    const response = await previewRequest('/v1/admin/ai/settings', {
      method: 'PUT', body: JSON.stringify({ model: 'test-model', prompt: 'Test', apiKey: 'fixture-secret-never-store' }),
    });
    const generation = await previewRequest('/v1/admin/ai/product-descriptions', { method: 'POST', body: '{}' });
    return { settings: await response.json(), storage: JSON.stringify(localStorage), generationStatus: generation.status };
  });
  expect(result.settings).toMatchObject({ serverReady: true, configured: false, preview: true });
  expect(result.storage).not.toContain('fixture-secret-never-store');
  expect(result.generationStatus).toBe(403);
  expect(requests).toEqual([]);
});
