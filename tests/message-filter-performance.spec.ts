import { test, expect } from '@playwright/test';

test('filter switches reuse mailbox pages and reply status without repeated requests', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const threads = Array.from({ length: 240 }, (_, i) => ({ id: `t${i}`, interlocutor: { login: `buyer_${i}` }, read: i % 3 !== 0 }));
  let requests = 0;
  let holdNextPage = false;
  let releasePage: (() => void) | undefined;
  const offsets: number[] = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname.includes('/allegro/messaging/threads')) {
      requests++;
      await new Promise(resolve => setTimeout(resolve, 25));
      const id = url.pathname.match(/threads\/t(\d+)\/messages/)?.[1];
      if (id !== undefined) return route.fulfill({ json: { messages: [{ id: `m${id}`, text: 'Dziękuję za wiadomość.', author: { login: Number(id) % 3 === 0 ? `buyer_${id}` : 'seller' }, createdAt: '2026-12-22T10:00:00Z' }] } });
      const offset = Number(url.searchParams.get('offset'));
      offsets.push(offset);
      if (holdNextPage && offset === 20) {
        holdNextPage = false;
        await new Promise<void>(resolve => { releasePage = resolve; });
      }
      return route.fulfill({ json: { threads: threads.slice(offset, offset + 20) } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: {} });
    if (url.origin === 'http://localhost:4326') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/allegro');
  await expect(page.locator('#am-reply')).toBeEnabled();
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  await expect(drawer.getByText('Status odpowiedzi nieznany', { exact: true })).toHaveCount(0);
  const measurements = [];
  for (const label of ['Odpowiedz', 'Wszystkie', 'Nieprzeczytane', 'Wszystkie', 'Odpowiedz', 'Wszystkie']) {
    const before = requests;
    const start = Date.now();
    await drawer.getByText(label, { exact: true }).click();
    await expect(drawer.getByRole('radio', { name: label, exact: true })).toBeChecked();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    measurements.push({ label, ms: Date.now() - start, requests: requests - before });
  }
  console.log(JSON.stringify({ requests, measurements }));
  if (!process.env.PERF_BASELINE) {
    for (const result of measurements.slice(1)) {
      expect(result.requests, result.label).toBe(0);
      expect(result.ms, result.label).toBeLessThan(1000);
    }
    expect(requests).toBeLessThan(90);

    // Explicit refresh bypasses cache; a slow old filter cannot block or replace a new choice.
    const beforeRefresh = requests;
    await drawer.getByRole('button', { name: 'Odśwież listę rozmów' }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    expect(requests).toBeGreaterThan(beforeRefresh);
    holdNextPage = true;
    await drawer.getByText('Odpowiedz', { exact: true }).click();
    await expect.poll(() => !!releasePage).toBe(true);
    await expect(drawer.getByRole('radio', { name: 'Odpowiedz', exact: true })).toBeChecked();
    await drawer.getByText('Wszystkie', { exact: true }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    const pagesBeforeRelease = offsets.length;
    releasePage!();
    await page.waitForTimeout(300);
    await expect(drawer.getByRole('radio', { name: 'Wszystkie', exact: true })).toBeChecked();
    await expect(drawer.locator('.am-thread').last()).toContainText('buyer_19');
    expect(offsets.length).toBe(pagesBeforeRelease);

    // Expiration invalidates both provider pages and the filtered-page cache.
    const beforeExpiry = requests;
    await page.clock.setFixedTime(new Date(Date.now() + 61_000));
    await drawer.getByText('Odpowiedz', { exact: true }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    expect(requests).toBeGreaterThan(beforeExpiry);
    await expect(drawer.locator('.am-thread')).toHaveCount(20);
  }
});
