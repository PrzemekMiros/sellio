import { test, expect } from '@playwright/test';

test('long product form scrolls without hiding the save button', async ({ page }) => {
  await page.goto('/demo/produkty/lista/');
  await page.locator('.ant-table-tbody button:visible').first().click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  const content = page.locator('.product-editor-content');
  // Exercise the long-form layout independently of external template services.
  await content.evaluate(el => {
    const section = document.createElement('section');
    section.style.height = '2400px';
    section.style.display = 'flex';
    section.style.alignItems = 'flex-end';
    const input = document.createElement('textarea');
    input.setAttribute('aria-label', 'Last additional description fixture');
    section.append(input);
    el.append(section);
  });
  for (const viewport of [{ width: 1600, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await content.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.getByLabel('Last additional description fixture').fill('Reachable');
    await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    const save = page.locator('.product-editor-ant-modal').getByRole('button', { name: 'Zapisz', exact: true });
    await expect(save).toBeInViewport();
    await save.click({ trial: true });
  }
});
