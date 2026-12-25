import { test, expect } from '@playwright/test';

test('Polkurier demo connects without credentials, lists, tracks and quotes locally', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', req => { if (/polkurier\.pl|integrations\/polkurier/.test(req.url())) calls.push(req.url()); });
  await page.goto('/demo/integracje');
  await page.getByRole('button', { name: /Dodaj integrację/ }).click();
  await page.locator('[data-integration-choice=polkurier]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('input[type=password]')).toHaveCount(0);
  await dialog.getByText('Połącz w demo').click();
  await dialog.getByText('Otwórz przesyłki').click();
  await expect(page.getByText('DEMO-101')).toBeVisible();
  await page.getByText('Śledź').first().click();
  await expect(dialog).toContainText('W przewozie');
  await dialog.locator('.ant-modal-close').click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.getByRole('button', { name: /Nowa przesyłka/ }).click();
  await dialog.getByText('Wyceń przesyłkę').click();
  await expect(dialog).toContainText('21,86');
  await expect(dialog.getByText('Wybierz', { exact: true })).toHaveCount(0);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByText('Zamknij', { exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(calls).toEqual([]);
});
