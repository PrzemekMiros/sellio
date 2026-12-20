import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  test(`reply inputs keep their geometry on hover and focus in ${theme}`, async ({ page }) => {
    await page.goto('/demo/wiadomosci/ebay');
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await page.getByRole('button', { name: 'Wstaw odpowiedź', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
    const translated = page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania' });
    await expect(translated).toHaveValue(/Thank you/);
    for (const field of [page.locator('#ebay-reply'), translated]) {
      await page.mouse.move(0, 0);
      const geometry = () => field.evaluate(element => {
        const style = getComputedStyle(element);
        return { height: element.getBoundingClientRect().height, lineHeight: style.lineHeight, padding: style.padding, background: style.backgroundColor };
      });
      const before = await geometry();
      await field.hover();
      expect(await geometry()).toEqual(before);
      await field.focus();
      expect(await geometry()).toEqual(before);
      await expect.poll(() => field.evaluate(element => getComputedStyle(element).boxShadow)).not.toBe('none');
      await field.evaluate(element => (element as HTMLTextAreaElement).blur());
    }
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByRole('tab', { name: 'Allegro', exact: true }).click();
    expect(await page.locator('#am-reply').evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(180);
  });
}
