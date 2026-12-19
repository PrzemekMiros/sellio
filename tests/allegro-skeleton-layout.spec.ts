import { test, expect } from '@playwright/test';

test('listing skeleton matches product and numeric columns', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin/allegro/wystawianie/');
  const table = page.locator('[data-allegro-table]');
  await expect(table).toHaveAttribute('aria-busy', 'false');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('allegro:table-update', {
    detail: { rows: [], selected: [], loading: true, busy: false, page: 1, pageSize: 50, total: 0 },
  })));
  const row = table.locator('[data-products-skeleton-row]').first();
  const cells = row.locator('td');
  await expect(cells).toHaveCount(6);
  await expect(cells.nth(1).locator('.al-thumb')).toBeVisible();
  await expect(cells.nth(2).locator('.al-thumb')).toHaveCount(0);
  await expect(cells.nth(1).locator('.products-skeleton-shimmer')).toHaveCount(3);
  for (const index of [3, 4, 5]) {
    const { gap, padding } = await cells.nth(index).evaluate(cell => {
      const shape = cell.querySelector('.products-skeleton-shimmer')!;
      return {
        gap: cell.getBoundingClientRect().right - shape.getBoundingClientRect().right,
        padding: parseFloat(getComputedStyle(cell).paddingRight),
      };
    });
    expect(gap).toBeCloseTo(padding, 1);
  }
  const animation = await cells.nth(1).locator('.al-thumb').evaluate(el =>
    getComputedStyle(el, '::after').animationName);
  expect(animation).not.toBe('none');
  await page.screenshot({path:'test-results/allegro-skeleton-layout.png'});
});
