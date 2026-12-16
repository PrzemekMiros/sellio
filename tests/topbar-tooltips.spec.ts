import { test, expect } from '@playwright/test';

test('topbar icons and compact tooltips support hover and keyboard focus', async ({ page }) => {
  await page.goto('/demo/ustawienia/dane-konta/');
  const assistant = page.getByRole('button', { name: 'Asystent AI', exact: true });
  await expect(assistant.locator('.anticon')).toHaveCSS('font-size', '15px');
  await assistant.hover();
  const tooltip = page.locator('.admin-topbar-tooltip .ant-tooltip-inner:visible');
  await expect(tooltip).toHaveText('Asystent AI');
  await expect(tooltip).toHaveCSS('font-size', '12px');
  expect((await tooltip.boundingBox())!.height).toBeLessThanOrEqual(32);
  await page.mouse.move(0, 0);
  await assistant.blur();
  await expect(page.getByRole('tooltip', { name: 'Asystent AI', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Powiadomienia', exact: true }).focus();
  await expect(page.getByRole('tooltip', { name: 'Powiadomienia', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Włącz tryb ciemny' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('tooltip', { name: 'Tryb jasny', exact: true })).toBeVisible();
  await expect(page.getByRole('tooltip', { name: 'Tryb jasny', exact: true })).toHaveCSS('font-size', '12px');
});
