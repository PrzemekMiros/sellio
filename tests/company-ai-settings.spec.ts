import { test, expect } from '@playwright/test';

for (const canManage of [false, true]) test(`company AI forms: owner editing ${canManage}`, async ({ page }) => {
  const user = { id: 'fixture-user', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname.startsWith('/v1/admin/ai/')) return route.fulfill({ json: { canManage, configured: true, serverReady: true, model: 'fixture-model', keyHint: 'masked', prompt: 'Style', history: 'Archive', examples: [], prompts: [] } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    return route.continue();
  });
  for (const slug of ['email-responder', 'model-opisow-ai']) {
    await page.goto(`/admin/${slug}`);
    await expect(page.getByRole('textbox', { name: /Model/ })).toHaveValue('fixture-model');
    const key = page.locator('input[type="password"]');
    const save = page.getByRole('button', { name: /Zapisz konfigurację/ });
    if (canManage) { await expect(key).toBeEnabled(); await expect(save).toBeEnabled(); }
    else {
      await expect(page.getByText('Wspólna konfiguracja firmy', { exact: true })).toBeVisible();
      await expect(key).toBeDisabled(); await expect(save).toBeDisabled();
      await expect(page.getByRole('button', { name: slug === 'email-responder' ? /Wczytaj plik/ : /Dodaj prompt/ })).toBeDisabled();
    }
    await expect(key).toHaveValue('');
  }
});
