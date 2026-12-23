import { createAllegroReplyStatusCache } from '../backend/lib/allegro-reply-status';
import { test, expect } from '@playwright/test';

for (const channel of ['allegro', 'ebay']) test(channel + ': filter switches reuse mailbox pages and reply status without repeated requests', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const statusCache = createAllegroReplyStatusCache();
  const threads = Array.from({ length: 240 }, (_, i) => ({ id: `t${i}`, interlocutor: { login: `buyer_${i}` }, read: i % 2 !== 0, lastMessageDateTime: '2026-12-22T10:00:00Z' }));
  const ebay = channel === 'ebay';
  const pageSize = ebay ? 25 : 20;
  const account = { id: 'shop', username: 'seller' };
  const latest = (i: number) => ({
    id: 'm' + i, text: 'Dziękuję za wiadomość.', createdAt: '2026-12-22T10:00:00Z',
    sender: i % 3 === 0 ? 'buyer_' + i : account.username,
    recipient: i % 3 === 0 ? account.username : 'buyer_' + i, attachments: [], read: true,
  });
  let firstRequest = 0;
  let requests = 0;
  let holdNextPage = false;
  let releasePage: (() => void) | undefined;
  const offsets: number[] = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (ebay ? url.pathname === '/v1/admin/ebay/messages' : url.pathname.includes('/allegro/messaging/threads')) {
      firstRequest ||= Date.now();
      requests++;
      await new Promise(resolve => setTimeout(resolve, 25));
      const id = url.searchParams.get('conversationId') || url.pathname.match(/threads\/(t\d+)\/messages/)?.[1];
      if (id) {
        const message = latest(Number(id.slice(1)));
        if (!ebay) statusCache.remember(user.id, id, [{ ...message, author: { login: message.sender } }]);
        return route.fulfill({ json: ebay ? { account, total: 1, messages: [message] }
          : { messages: [{ ...message, author: { login: message.sender } }] } });
      }
      const offset = Number(url.searchParams.get('offset'));
      offsets.push(offset);
      if (holdNextPage && offset === pageSize) {
        holdNextPage = false;
        await new Promise<void>(resolve => { releasePage = resolve; });
      }
      const batch = threads.slice(offset, offset + pageSize).map(thread => ({ ...thread }));
      if (!ebay) statusCache.apply(user.id, batch);
      return route.fulfill({ json: ebay ? { account, total: threads.length, offset,
        conversations: batch.map(({ id, read }, i) => ({ id, unread: read ? 0 : 1, latest: latest(offset + i) })),
      } : { threads: batch } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: {} });
    if (url.origin === 'http://localhost:4326') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/' + channel);
  await expect(page.locator(ebay ? '#ebay-reply' : '#am-reply')).toBeEnabled();
  const open = Date.now();
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  const buyers = drawer.locator('.am-thread strong');
  const expected = (step: number) => Array.from({ length: pageSize }, (_, i) => 'buyer_' + i * step);
  await expect(drawer.getByRole('radio', { name: 'Wszystkie', exact: true })).toBeChecked();
  await expect(buyers).toHaveText(expected(1));
  const visible = Date.now();
  await expect(drawer.getByText('Status odpowiedzi nieznany', { exact: true })).toHaveCount(0);
  console.log(channel, JSON.stringify({ firstAllMs: visible - firstRequest, drawerMs: visible - open, statusesMs: Date.now() - firstRequest, requests }));
  const measurements = [];
  for (const label of ['Odpowiedz', 'Wszystkie', 'Odpowiedz', 'Wszystkie']) {
    const before = requests;
    const start = Date.now();
    await drawer.getByText(label, { exact: true }).click();
    await expect(drawer.getByRole('radio', { name: label, exact: true })).toBeChecked();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    await expect(buyers).toHaveText(expected(label === 'Odpowiedz' ? 3 : 1));
    measurements.push({ label, ms: Date.now() - start, requests: requests - before });
  }
  console.log(JSON.stringify({ channel, requests, measurements }));
  if (!process.env.PERF_BASELINE) {
    for (const result of measurements.slice(1)) {
      expect(result.requests, result.label).toBe(0);
      expect(result.ms, result.label).toBeLessThan(1000);
    }
    expect(requests).toBeLessThan(ebay ? 6 : 70);

    // Remounting clears browser caches. Only list pages and the selected history should be read.
    const beforeReload = requests;
    await page.reload();
    await expect(page.locator(ebay ? '#ebay-reply' : '#am-reply')).toBeEnabled();
    await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
    await expect(buyers).toHaveText(expected(1));
    const replyStart = Date.now();
    const beforeReply = requests;
    await drawer.getByText('Odpowiedz', { exact: true }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    await expect(buyers).toHaveText(expected(3));
    console.log(channel, JSON.stringify({ reloadReplyMs: Date.now() - replyStart, requests: requests - beforeReply }));
    expect(requests - beforeReload).toBe(5);
    await drawer.getByText('Wszystkie', { exact: true }).click();
    await expect(buyers).toHaveText(expected(1));

    // Explicit refresh bypasses cache; a slow old filter cannot block or replace a new choice.
    const beforeRefresh = requests;
    await drawer.getByRole('button', { name: 'Odśwież listę rozmów' }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    expect(requests).toBeGreaterThan(beforeRefresh);
    holdNextPage = true;
    await drawer.getByText('Odpowiedz', { exact: true }).click();
    await expect.poll(() => !!releasePage).toBe(true);
    await expect(buyers).toHaveText(expected(3).slice(0, Math.ceil(pageSize / 3)));
    await expect(drawer.locator('.am-thread-status:not([data-status=pending])')).toHaveCount(0);
    await expect(drawer.getByText(/z \d+ rozmów na tej stronie/)).toHaveCount(0);
    await expect(drawer.getByRole('radio', { name: 'Odpowiedz', exact: true })).toBeChecked();
    await drawer.getByText('Wszystkie', { exact: true }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    const pagesBeforeRelease = offsets.length;
    releasePage!();
    await page.waitForTimeout(300);
    await expect(drawer.getByRole('radio', { name: 'Wszystkie', exact: true })).toBeChecked();
    await expect(drawer.locator('.am-thread').last()).toContainText('buyer_' + (pageSize - 1));
    expect(offsets.length).toBe(pagesBeforeRelease);

    // Expiration invalidates both provider pages and the filtered-page cache.
    const beforeExpiry = requests;
    holdNextPage = true;
    const previousRelease = releasePage;
    await page.clock.setFixedTime(new Date(Date.now() + 61_000));
    await drawer.getByText('Odpowiedz', { exact: true }).click();
    await expect.poll(() => releasePage !== previousRelease).toBe(true);
    const row = drawer.getByRole('button', { name: /buyer_3\b/ });
    await expect(row).toBeEnabled();
    await row.click();
    await expect(drawer).toBeHidden();
    const reply = page.getByLabel('Odpowiedź do buyer_3', { exact: true });
    await expect(reply).toBeEditable();
    await reply.fill('Dziękuję za wiadomość.');
    await expect(page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'true');
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    releasePage!();
    await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
    await expect(buyers).toHaveText(expected(3));
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await expect(reply).toHaveValue('Dziękuję za wiadomość.');
    expect(requests).toBeGreaterThan(beforeExpiry);
    await expect(drawer.locator('.am-thread')).toHaveCount(pageSize);
  }
});
