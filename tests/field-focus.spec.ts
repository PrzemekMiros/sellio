import { test, expect, type Page } from '@playwright/test';

const innerFields = '.ant-input-affix-wrapper > input.ant-input, .ant-input-affix-wrapper > textarea.ant-input, .ant-input-number-input, .ant-select-selection-search-input, .ant-picker-input > input, .ant-mentions > textarea';
async function checkFields(page: Page) {
  const fields = page.locator(innerFields).filter({ visible: true });
  let checked = 0;
  for (const field of await fields.all()) {
    if (!(await field.isEnabled())) continue;
    await field.focus();
    await expect(field).toHaveCSS('outline-style', 'none');
    await expect(field).toHaveCSS('border-top-width', '0px');
    await expect.poll(() => field.evaluate(el => { const shadow = getComputedStyle(el).boxShadow; return shadow === 'none' || (shadow.match(/rgba?\([^)]+\)/g) || []).every(color => color === 'rgba(0, 0, 0, 0)'); })).toBe(true);
    checked++;
    await page.keyboard.press('Escape');
  }
  expect(checked).toBeGreaterThan(0);
}

for (const mode of ['light', 'dark']) {
  test(`compound fields have one outer focus frame in ${mode}`, async ({ page }) => {
    test.setTimeout(90000);
    await page.addInitScript(mode => localStorage.setItem('sellio-admin-theme', mode), mode);
    for (const route of ['/demo/allegro/oferty', '/demo/produkty/lista', '/demo/zamowienia/lista', '/demo/email-responder']) {
      await page.goto(route);
      await expect(page.locator(`${innerFields}`).filter({ visible: true }).first()).toBeEnabled();
      await checkFields(page);
      if (route.includes('/produkty/')) {
        await page.getByRole('button', { name: 'Filtry', exact: true }).click();
        await checkFields(page);
      }
      if (route.includes('/allegro/')) {
        const search = page.locator('.offers-ant-search-inline input').first();
        await search.focus();
        const wrapper = page.locator('.offers-ant-search-inline .ant-input-affix-wrapper');
        await expect(wrapper).toHaveCSS('border-top-width', '1px');
        await expect(wrapper).not.toHaveCSS('box-shadow', 'none');
        await page.screenshot({path:test.info().outputPath(`search-${mode}.png`)});
      }
    }
    await page.goto('/demo/ustawienia/design-system');
    await page.getByRole('tab', {name:'Formularze',exact:true}).click();
    await checkFields(page);
    const standalone = page.locator('input[value="Zawieszenie Tough Dog"]');
    await standalone.focus();
    await expect(standalone).toHaveCSS('border-top-width','1px');
    await expect(standalone).not.toHaveCSS('box-shadow','none');
    await expect(standalone).toHaveCSS('outline-style','none');
  });
}



