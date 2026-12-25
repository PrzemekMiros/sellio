import { test, expect } from '@playwright/test';

test('Slack demo saves selected events, previews locally and disconnects', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', req => { if (/hooks\.slack\.com|integrations\/slack/.test(req.url())) calls.push(req.url()); });
  await page.goto('/demo/integracje');
  await page.getByRole('button', { name: /Dodaj integrację/ }).click();
  await page.locator('[data-integration-choice=slack]:visible').first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Slack · Powiadomienia' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[type=password]')).toHaveCount(0);
  await dialog.getByText('Import zamówień Allegro').click();
  await dialog.getByText('Zapisz ustawienia').click();
  await dialog.getByText('Podgląd testu').click();
  await expect(dialog.getByText(/Powiadomienie testowe/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator('[data-integration-configure=slack]').click();
  await expect(dialog.getByRole('checkbox', { name: 'Import zamówień Allegro' })).toBeChecked();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByText('Odłącz Slack').click();
  await page.getByRole('button', { name: 'Odłącz', exact: true }).click();
  await expect(page.locator('[data-integration-configure=slack]')).toHaveCount(0);
  expect(calls).toEqual([]);
});
