import { test, expect } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
test(`settings opening and closing: ${reducedMotion}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion });
  await page.goto('/demo/ustawienia/dane-konta/');
  await expect(page.getByLabel('Imię i nazwisko', { exact: true })).toHaveValue('Podgląd lokalny');
  const toggle = page.locator('[data-nav-group="ustawienia"] > .ant-menu-submenu-title');
  for (const expanded of ['false', 'true', 'false', 'true']) {
    await page.evaluate(() => {
      (window as any).settingsFrames = [];
      const sample = () => {
        const el = document.querySelector('[data-nav-group="ustawienia"] > ul')!;
        (window as any).settingsFrames.push({ h: el.getBoundingClientRect().height, cls: el.className, display: getComputedStyle(el).display, duration: getComputedStyle(el).transitionDuration });
        (window as any).settingsFrame = requestAnimationFrame(sample);
      };
      sample();
    });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', expanded);
    await page.waitForTimeout(600);
    const frames = await page.evaluate(() => {
      cancelAnimationFrame((window as any).settingsFrame);
      return (window as any).settingsFrames;
    });
    const full = Math.max(...frames.map((frame: any) => frame.h));
    expect(full).toBeGreaterThan(0);
    const intermediate = frames.filter((frame: any) => frame.h > 1 && frame.h < full - 1);
    expect(intermediate.length).toBeGreaterThan(1);
    expect(intermediate.every((frame: any) => frame.display !== 'none')).toBe(true);
    expect(intermediate.some((frame: any) => frame.duration.includes(reducedMotion === 'reduce' ? '0.2s' : '0.42s'))).toBe(true);
    await expect(page.locator('[data-nav-group="ustawienia"] > ul')).toBeVisible({ visible: expanded === 'true' });
  }
});
}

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
    expect(samples.filter(height => height > 1 && height < full - 1).length).toBeGreaterThan(1);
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
