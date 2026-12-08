import { test, expect } from '@playwright/test';

test('sidebar retains the dark appearance in both page themes', async ({ page }) => {
  await page.goto('/admin/allegro/oferty/');
  const styles = async (theme: string) => page.evaluate(theme => {
    document.documentElement.dataset.theme = theme;
    return [...document.querySelectorAll('#sidebar, #sidebar *')].map(node => {
      const css = getComputedStyle(node);
      return [node.className, css.color, css.backgroundColor, css.borderColor, css.borderRadius, css.fontSize];
    });
  }, theme);
  for (const state of ['expanded', 'collapsed']) {
    await page.evaluate(state => document.documentElement.dataset.sidebar = state, state);
    expect(await styles('light')).toEqual(await styles('dark'));
  }
  await page.evaluate(() => { document.documentElement.dataset.sidebar = 'expanded'; document.documentElement.dataset.theme = 'light'; });
  await page.screenshot({ path: 'test-results/sidebar-light-page.png' });
});
