import { test, expect, type Page } from '@playwright/test';

// Set SIDEBAR_BASE_URL to an astro preview URL to exercise built assets.
const baseURL = process.env.SIDEBAR_BASE_URL || 'http://localhost:4321';

async function prepare(page: Page, theme: string) {
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'test@example.com', user_metadata: { full_name: 'Test' }, aud: 'authenticated', role: 'authenticated' };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(({ saved, theme }) => {
    localStorage.setItem('sellio-auth-session', JSON.stringify(saved));
    localStorage.setItem('sellio-admin-theme', theme);
    const state = { frames: [] as any[], transition: false, ready: false, animations: [] as string[] };
    (window as any).__sidebarPaint = state;
    window.addEventListener('pagereveal', (event: any) => {
      state.transition = Boolean(event.viewTransition);
      if (event.viewTransition) event.viewTransition.ready.then(() => {
        state.animations = document.getAnimations().map(animation => (animation as CSSAnimation).animationName);
        state.ready = true;
      }).catch(() => { state.ready = true; });
      else state.ready = true;
    });
    const sample = () => {
      const sidebar = document.querySelector<HTMLElement>('#sidebar');
      if (sidebar) {
        const style = getComputedStyle(sidebar);
        state.frames.push({ background: style.backgroundColor, width: style.width,
          visibility: style.visibility, opacity: style.opacity, scrollTop: sidebar.scrollTop,
          brand: sidebar.querySelector('.brand')?.getBoundingClientRect().height });
      }
      if (performance.now() < 2000) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, { theme, saved: { access_token: token, refresh_token: 'test', expires_at: exp, expires_in: 3600, token_type: 'bearer', user } });
  await page.route('**/auth/v1/user', route => route.fulfill({ json: user }));
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/v1/admin/**', route => route.fulfill({ json: [] }));
}

for (const theme of ['light', 'dark']) {
  test(`all sidebar destinations have stable first frames (${theme})`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page, theme);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${baseURL}/admin/produkty/lista`);
    const destinations = await page.locator('#sidebar a[href]').evaluateAll(links =>
      [...new Set(links.map(link => link.getAttribute('href')!))]);
    const paths = ['/admin/model-opisow-ai', ...destinations.filter(path => path !== '/admin/model-opisow-ai')];
    for (const path of paths) {
      await test.step(path, async () => {
        const link = page.locator(`#sidebar a[href="${path}"]`).first();
        await link.evaluate(el => { const group = el.closest('details'); if (group) group.open = true; });
        await link.scrollIntoViewIfNeeded();
        const previousScroll = await page.locator('#sidebar').evaluate(el => el.scrollTop);
        await link.click();
        await expect(page).toHaveURL(`${baseURL}${path}`);
        await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
        await expect.poll(() => page.evaluate(() => (window as any).__sidebarPaint.ready)).toBe(true);
        await expect.poll(() => page.evaluate(() => (window as any).__sidebarPaint.frames.length)).toBeGreaterThan(1);
        const state = await page.evaluate(() => (window as any).__sidebarPaint);
        expect(state.transition, `${path}: exercise the real cross-document transition`).toBe(true);
        for (const frame of state.frames) {
          expect(frame, `${path}: first-frame sidebar style/position`).toEqual(state.frames.at(-1));
          expect(frame.visibility).toBe('visible');
          expect(frame.opacity).toBe('1');
          expect(frame.scrollTop).toBeCloseTo(previousScroll, 0);
        }
        expect(await page.locator('html').evaluate(el => getComputedStyle(el).viewTransitionName)).toBe('none');
        expect(state.animations).not.toContain('-ua-view-transition-group-anim-root');
        await expect(page.locator('[data-page-loading]')).toBeHidden();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        if (path === '/admin/model-opisow-ai') await page.screenshot({ path: `test-results/sidebar-ai-${theme}.png` });
      });
    }
    console.log(`Checked ${paths.length} sidebar destinations in ${theme} theme.`);
    expect(errors).toEqual([]);
  });
}
