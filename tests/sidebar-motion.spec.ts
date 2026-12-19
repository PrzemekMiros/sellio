import { test, expect } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`sidebar width, interrupted toggles and mobile labels: ${reducedMotion}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await page.goto('/demo/zamowienia/lista/');
    await expect(page.locator('astro-island[component-url*="SidebarNav"][ssr]')).toHaveCount(0);
    const button = page.locator('#sidebar-collapse');
    const submenu = page.locator('[data-nav-group="zamowienia"] > ul');
    await expect(submenu).toBeVisible();
    for (const expanded of [false, true]) {
      const frames = await page.evaluate(async () => {
        const samples: { width: number; left: number; overflow: boolean }[] = [];
        const sidebar = document.querySelector('#sidebar')!;
        const shell = document.querySelector('.page-shell')!;
        (document.querySelector('#sidebar-collapse') as HTMLButtonElement).click();
        const start = performance.now();
        while (performance.now() - start < 550) {
          samples.push({ width: sidebar.getBoundingClientRect().width, left: shell.getBoundingClientRect().left,
            overflow: document.documentElement.scrollWidth > innerWidth });
          await new Promise(requestAnimationFrame);
        }
        return samples;
      });
      await expect(button).toHaveAttribute('aria-expanded', String(expanded));
      await expect(submenu).toBeVisible({ visible: expanded });
      expect(frames.every(frame => Math.abs(frame.width - frame.left) < 1 && !frame.overflow)).toBe(true);
      const widths = new Set(frames.map(frame => Math.round(frame.width)));
      if (reducedMotion === 'reduce') expect(widths.size).toBe(1);
      else expect(widths.size).toBeGreaterThan(3);
      const fits = await button.evaluate(el => {
        const box = el.getBoundingClientRect();
        const parent = document.querySelector('#sidebar')!.getBoundingClientRect();
        const symbol = document.querySelector('#sidebar .brand-symbol')!.getBoundingClientRect();
        return box.left >= symbol.right && box.right <= parent.right;
      });
      expect(fits).toBe(true);
    }
    // Reverse the running transition twice; the final click must own the state.
    await button.click();
    await page.waitForTimeout(70);
    await button.click();
    await page.waitForTimeout(70);
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.locator('#sidebar').evaluate(el => el.getBoundingClientRect().width)).toBe(80);
    await expect(submenu).toBeHidden();
    // An icon-only group expands the sidebar and opens the requested submenu.
    await page.locator('[data-nav-group="produkty"] > .ant-menu-submenu-title').click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-nav-group="produkty"] > ul')).toBeVisible();
    await button.click();
    await page.waitForTimeout(450);
    for (const width of [768, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('#menu-open').click();
      const label = page.locator('[data-nav-group="produkty"] > .ant-menu-submenu-title .ant-menu-title-content');
      await expect(label).toHaveCSS('opacity', '1');
      await expect(page.locator('[data-nav-group="produkty"] > ul')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator('#menu-close').click();
    }
  });
}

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
    if (reducedMotion === 'reduce') {
      expect(intermediate).toHaveLength(0);
    } else {
      expect(intermediate.length).toBeGreaterThan(1);
      expect(intermediate.every((frame: any) => frame.display !== 'none')).toBe(true);
      expect(intermediate.some((frame: any) => frame.duration.includes('0.28s'))).toBe(true);
    }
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
    const intermediate = samples.filter(height => height > 1 && height < full - 1);
    if (reducedMotion === 'reduce') expect(intermediate).toHaveLength(0);
    else expect(intermediate.length).toBeGreaterThan(1);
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
