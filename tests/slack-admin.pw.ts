import { test, expect, type Page } from '@playwright/test';

async function openSlack(page: Page, oauthReady = true) {
  const user = { id: 'fixture-user', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  let events: string[] | undefined;
  let tests = 0;
  let channelAccess = false;
  const fixture = 'https://hooks.slack.com/services/TEST/TEST/fixture';
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.hostname === 'slack.com') return route.fulfill({ status: 302, headers: { location: 'http://localhost:4326/admin/integracje?slack=connected' } });
    if (url.pathname === '/v1/admin/integrations/slack/connect') {
      if (!oauthReady) return route.fulfill({ status: 503, json: { error: 'Administrator serwera musi skonfigurować aplikację Slack.' } });
      channelAccess = req.postDataJSON().channels === true;
      events = req.postDataJSON().events;
      return route.fulfill({ json: { url: 'https://slack.com/oauth/v2/authorize?state=fixture' } });
    }
    if (url.hostname !== 'localhost') return route.abort();
    if (url.pathname === '/v1/admin/integrations/slack') {
      if (req.method() === 'PUT') {
        expect(req.postDataJSON().webhook).toBe(fixture);
        events = req.postDataJSON().events;
      }
      if (req.method() === 'POST') tests++;
      return route.fulfill({ json: { oauthReady, channelAccess, canManage: true, connected: !!events, events: events ?? [] } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    return route.continue();
  });
  await page.goto('/admin/integracje');
  await page.getByRole('button', { name: /Dodaj integrację/ }).click();
  await page.locator('[data-integration-choice=slack]:visible').first().click();
  const connect = page.getByRole('dialog').getByRole('button', { name: 'Połącz', exact: true });
  await expect(connect).toBeVisible();
  return { connect, fixture, testCount: () => tests };
}

test('Połącz opens Slack authorization directly without a webhook or notifications', async ({ page }) => {
  const { connect } = await openSlack(page);
  const request = page.waitForRequest('**/v1/admin/integrations/slack/connect');
  const redirect = page.waitForRequest('https://slack.com/oauth/v2/authorize?state=fixture');
  await connect.click();
  expect((await request).postDataJSON()).toEqual({ events: [] });
  await redirect;
  await expect(page.getByRole('dialog').getByText('Zapisano webhook Slacka')).toBeVisible();
});

test('missing OAuth configuration leaves a manual fallback', async ({ page }) => {
  const { connect } = await openSlack(page, false);
  await connect.click();
  await expect(page.getByText('Administrator serwera musi skonfigurować aplikację Slack.')).toBeVisible();
  await expect(connect).toBeEnabled();
  await expect(page.getByText('Użyj webhooka ręcznie')).toBeVisible();
});

test('admin validates Slack, clears the secret and sends only on explicit test', async ({ page }) => {
  const { fixture, testCount } = await openSlack(page);
  await expect(page.locator('#slack_webhook')).toHaveCount(0);
  await page.getByText('Użyj webhooka ręcznie').click();
  const field = page.getByLabel('Adres Incoming Webhook');
  await field.fill('https://example.invalid');
  await page.getByText('Zapisz ustawienia', { exact: true }).click();
  await expect(page.getByText('Sprawdź adres webhooka Slacka.')).toBeVisible();
  await field.fill(fixture);
  await page.getByText('Zapisz ustawienia', { exact: true }).click();
  await expect(field).toHaveCount(0);
  await page.getByText('Użyj webhooka ręcznie').click();
  await expect(field).toHaveValue('');
  await page.getByText('Ukryj konfigurację ręczną').click();
  expect(testCount()).toBe(0);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(fixture);
  await page.getByText('Wyślij test').click();
  await expect(page.getByText(/Slack potwierdził/)).toBeVisible();
  expect(testCount()).toBe(1);
  await expect(page.getByRole('button', { name: 'Zmień kanał' })).toBeVisible();
  const redirect = page.waitForRequest('https://slack.com/oauth/v2/authorize?state=fixture');
  await page.getByRole('button', { name: 'Zmień kanał' }).click();
  await redirect;
  await page.waitForURL(/slack=connected/);
  await expect(page.getByRole('dialog').getByText('Zapisano webhook Slacka')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/integracje$/);
  const expanded = page.waitForRequest('**/v1/admin/integrations/slack/connect');
  await page.getByRole('button', { name: 'Włącz wybór kanałów w regułach' }).click();
  expect((await expanded).postDataJSON()).toEqual({ events: [], channels: true });
  await expect(page.getByText(/Kanał dla każdej reguły/)).toBeVisible();
});
