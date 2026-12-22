import { test, expect } from '@playwright/test';

test('demo history includes all team members, supports author search and keeps clear state', async ({ page }) => {
  await page.goto('/demo/historia-i-logi');
  const rows = page.locator('.activity-history-ant-list .ant-table-tbody tr.ant-table-row');
  await expect(rows).toHaveCount(6);
  for (const author of ['anna', 'michal', 'przemek']) {
    await expect(rows.filter({ hasText: `${author}@example.invalid` })).toHaveCount(2);
  }
  await page.getByRole('searchbox', { name: 'Szukaj w historii' }).fill('michal@example.invalid');
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(rows).toHaveCount(6);
  await page.getByRole('button', { name: 'Wyczyść historię', exact: true }).click();
  await expect(rows).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Brak zarejestrowanych działań', { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(0);
});
