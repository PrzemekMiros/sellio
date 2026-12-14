import { test, expect } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`sidebar nesting motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/demo/ustawienia/dane-konta/');
    await expect(page.getByLabel('Imię i nazwisko', { exact: true })).toHaveValue('Podgląd lokalny');
    const group = page.locator('[data-nav-group="produkty"]');
    const toggle = group.locator(':scope > .ant-menu-submenu-title');
    const children = group.locator(':scope > ul');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => {
      (window as any).menuHeights = [];
      const sample = () => {
        const element = document.querySelector('[data-nav-group="produkty"] > ul');
        (window as any).menuHeights.push(element?.getBoundingClientRect().height || 0);
        (window as any).menuFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(children.getByRole('link', { name: 'Lista produktów', exact: true })).toBeVisible();
    await page.waitForTimeout(400);
    const samples: number[] = await page.evaluate(() => {
      cancelAnimationFrame((window as any).menuFrame);
      return (window as any).menuHeights;
    });
    const full = Math.max(...samples);
    expect(full).toBeGreaterThan(0);
    expect(samples.some(height => height > 1 && height < full - 1)).toBe(reducedMotion === 'no-preference');
    await toggle.focus();
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(children).toBeHidden();
    await toggle.click();
    await page.locator('[data-nav-group="zamowienia"] > .ant-menu-submenu-title').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-nav-group="zamowienia"] > .ant-menu-submenu-title')).toHaveAttribute('aria-expanded', 'true');
  });
}
