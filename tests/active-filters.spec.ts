import { test, expect } from '@playwright/test';

for (const mode of ['light', 'dark']) {
  test(`active filters keep their hover border after blur in ${mode}`, async ({ page }) => {
    await page.addInitScript(mode => localStorage.setItem('sellio-admin-theme', mode), mode);
    await page.goto('/demo/produkty/lista');
    const select = page.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: 'Filtruj status', exact: true }) });
    await expect(select).not.toHaveClass(/ant-select-disabled/);
    const shell = select.locator('.ant-select-selector');
    await shell.hover();
    await page.waitForTimeout(300);
    const hoverBorder = await shell.evaluate(el => getComputedStyle(el).borderTopColor);
    await select.click();
    await page.getByTitle('Aktywny', { exact: true }).last().click();
    await page.mouse.click(1000, 1);
    await expect(select).toHaveAttribute('data-filter-selected', 'true');
    await expect(shell).toHaveCSS('border-top-color', hoverBorder);
    await page.reload();
    await expect(select).toHaveAttribute('data-filter-selected', 'true');
    await expect(shell).toHaveCSS('border-top-color', hoverBorder);
    await select.hover();
    await select.locator('.ant-select-clear').click();
    await page.mouse.click(1000, 1);
    await expect(select).toHaveAttribute('data-filter-selected', 'false');
    await expect(shell).not.toHaveCSS('border-top-color', hoverBorder);
    const search = page.getByRole('textbox', { name: 'Filtruj produkty', exact: true });
    await search.fill('ogród');
    await page.mouse.click(1000, 1);
    const outer = page.locator('.products-search-ant.ant-input-affix-wrapper');
    await expect(outer).toHaveCSS('border-top-color', hoverBorder);
    await expect(search).toHaveCSS('border-top-width', '0px');
    await search.fill('');
    await page.mouse.click(1000, 1);
    await expect(outer).not.toHaveCSS('border-top-color', hoverBorder);
    await page.screenshot({ path: test.info().outputPath(`filters-${mode}.png`) });
  });
}
