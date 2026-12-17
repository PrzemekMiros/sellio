import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  for (const collapsed of [false, true]) {
    test(`sidebar keeps its server DOM during navigation: ${theme}, collapsed=${collapsed}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(({ theme, collapsed }) => {
        localStorage.setItem('sellio-admin-theme', theme);
        localStorage.setItem('sellio-sidebar-collapsed', String(collapsed));
        // Stale storage must not alter React's server-rendered tree.
        sessionStorage.setItem('sellnexo-sidebar-navigation', JSON.stringify({ groups: { ustawienia: true }, scrollTop: 0 }));
        const state = { first: null as Element | null, replaced: false, heights: [] as number[], count: 0 };
        (window as any).__sidebarHydration = state;
        const sample = () => {
          const menu = document.querySelector('[data-sidebar-ant-nav]');
          if (menu && document.querySelector('#sidebar .sidebar-bottom')) {
            state.first ||= menu;
            state.replaced ||= menu !== state.first;
            state.count = Math.max(state.count, document.querySelectorAll('[data-sidebar-ant-nav]').length);
            state.heights.push(menu.getBoundingClientRect().height);
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }, { theme, collapsed });
      await page.route('**/SidebarNav.tsx*', async route => {
        await new Promise(resolve => setTimeout(resolve, 600));
        await route.continue();
      });
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (/hydration|did not match|Expected server HTML/i.test(message.text())) errors.push(message.text());
      });
      await page.goto('/demo/produkty/lista');
      for (const destination of ['/demo/produkty/import-eksport', '/demo/historia-i-logi']) {
        await expect(page.locator('astro-island[component-url*="SidebarNav"][ssr]')).toHaveCount(0);
        const link = page.locator(`#sidebar a[href="${destination}"]`).first();
        if (collapsed) await link.evaluate(element => (element as HTMLAnchorElement).click());
        else await link.click();
        await expect(page).toHaveURL(new RegExp(`${destination}$`));
        await expect(page.locator('astro-island[component-url*="SidebarNav"][ssr]')).toHaveCount(0);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const state = await page.evaluate(() => {
          const { replaced, count, heights } = (window as any).__sidebarHydration;
          return { replaced, count, heights };
        });
        expect(state.replaced).toBe(false);
        expect(state.count).toBe(1);
        expect(state.heights.length).toBeGreaterThan(1);
        expect(Math.max(...state.heights) - Math.min(...state.heights)).toBeLessThan(1);
      }
      expect(errors).toEqual([]);
    });
  }
}
