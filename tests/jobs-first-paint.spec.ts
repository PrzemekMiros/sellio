import { test, expect } from '@playwright/test';

for (const path of ['/demo/zadania', '/admin/zadania']) {
  test(`job center has styles without hydration: ${path}`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(path);
    for (const mode of ['dark', 'light']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
      for (const width of [1920, 1024, 768, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        const metrics = await page.locator('.jobs-center').evaluate(root => {
          const head = root.querySelector('.ant-card-head-wrapper')!;
          const body = root.querySelector('.ant-card-body')!;
          const row = root.querySelector('.ant-table-measure-row');
          const probe = document.createElement('span');
          probe.style.color = 'var(--text)';
          root.append(probe);
          const expectedColor = getComputedStyle(probe).color;
          probe.remove();
          return {
            headDisplay: getComputedStyle(head).display,
            padding: parseFloat(getComputedStyle(body).paddingLeft),
            measureHeight: row?.getBoundingClientRect().height || 0,
            headers: root.querySelectorAll('thead').length,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            color: getComputedStyle(root).color,
            expectedColor,
          };
        });
        expect(metrics.headDisplay).toBe('flex');
        expect(metrics.padding).toBeGreaterThan(0);
        expect(metrics.measureHeight).toBeLessThanOrEqual(1);
        expect(metrics.headers).toBe(1);
        expect(metrics.overflow).toBeLessThanOrEqual(1);
        expect(metrics.color).toBe(metrics.expectedColor);
      }
    }
    await context.close();
  });
}

test('hydrated job center keeps one styled table in both themes and on mobile', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/demo/zadania');
  const root = page.locator('.jobs-center');
  await expect(root).toHaveAttribute('aria-busy', 'false');
  await expect(root.getByText('Brak zadań', { exact: true })).toBeVisible();
  await expect(root.getByRole('alert')).toHaveCount(0);
  for (const mode of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
    for (const width of [1920, 1024, 768, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => root.evaluate(element => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text)'; element.append(probe);
        const matches = getComputedStyle(element).color === getComputedStyle(probe).color;
        probe.remove(); return matches;
      })).toBe(true);
      expect(await root.locator('thead').count()).toBe(1);
      expect(await root.locator('.ant-table-measure-row').evaluateAll(rows => rows.every(row => row.getBoundingClientRect().height <= 1))).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      if (width === 1920 || width === 320) await page.screenshot({ path: `test-results/jobs-center-${mode}-${width}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});
