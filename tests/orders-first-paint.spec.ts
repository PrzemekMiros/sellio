import { test, expect } from '@playwright/test';

test('orders skeleton is fully styled before any client JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/admin/zamowienia/lista/');
  // The authentication gate stays closed without JS; inspect only the static table.
  const metrics = await page.locator('.orders-table-fallback').evaluate(root => {
    const table = root.querySelector('table')!;
    const measure = root.querySelector('.ant-table-measure-row');
    const number = [...root.querySelectorAll('thead th')].find(el => el.textContent === 'Numer')!;
    return {
      layout: getComputedStyle(table).tableLayout,
      measureHeight: measure?.getBoundingClientRect().height ?? 0,
      width: number.getBoundingClientRect().width,
      tableWidth: table.getBoundingClientRect().width,
      headerCount: root.querySelectorAll('thead').length,
      styles: document.querySelectorAll('style[data-css-hash], link[data-panel-ant]').length,
      animation: getComputedStyle(root.querySelector('.orders-skeleton-shimmer .ant-skeleton-input')!).animationName,
    };
  });
  expect(metrics.layout).toBe('fixed');
  expect(metrics.measureHeight).toBeLessThanOrEqual(1);
  expect(metrics.headerCount).toBe(1);
  expect(metrics.styles).toBeGreaterThan(0);
  expect(metrics.width / metrics.tableWidth).toBeCloseTo(0.11, 2);
  expect(metrics.animation).toMatch(/ant-skeleton-loading$/);
  await context.close();
});
