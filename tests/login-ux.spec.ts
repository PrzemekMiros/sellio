import { test, expect } from '@playwright/test';

test.describe('login UX', () => {
  test('a revoked cached session stays on login without visiting the panel', async ({ page }) => {
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: 'revoked-user', email: 'seller@example.com', aud: 'authenticated', role: 'authenticated' };
    const access_token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp: expires_at, sub: user.id })).toString('base64url')}.signature`;
    await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), {
      access_token, refresh_token: 'revoked-refresh', expires_at, expires_in: 3600, token_type: 'bearer', user,
    });
    await page.route('**/auth/v1/user', route => route.fulfill({ status: 401, json: { message: 'Session revoked' } }));
    await page.route('**/auth/v1/logout**', route => route.fulfill({ status: 204 }));
    const panelRequests: string[] = [];
    page.on('request', request => {
      if (request.isNavigationRequest() && new URL(request.url()).pathname.startsWith('/admin')) panelRequests.push(request.url());
    });
    await page.goto('/logowanie/');
    await expect(page.locator('.auth-card')).toBeVisible();
    await expect(page).toHaveURL(/\/logowanie\/$/);
    expect(panelRequests).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('sellio-auth-session'))).toBeNull();
  });

  test('first entry to the panel keeps its sidebar hidden before auth runs', async ({ page }) => {
    await page.route('**/*', route => route.request().resourceType() === 'script' ? route.abort() : route.continue());
    await page.goto('/admin/');
    await expect(page.locator('body')).toHaveClass(/auth-pending/);
    await expect(page.locator('#sidebar')).toBeHidden();
    await expect(page.locator('.page-shell')).toBeHidden();
  });

  test('keyboard tabs, password visibility and responsive layout', async ({ page }) => {
    await page.goto('/logowanie');
    const login = page.getByRole('tab', { name: 'Logowanie' });
    const register = page.getByRole('tab', { name: 'Załóż konto' });
    await login.focus();
    await login.press('ArrowRight');
    await expect(register).toBeFocused();
    await expect(register).toHaveAttribute('aria-selected', 'true');
    await expect(login).toHaveAttribute('tabindex', '-1');
    await register.press('Home');
    const password = page.locator('#login-password');
    await password.fill('haslo-testowe');
    const toggle = page.locator('[aria-controls="login-password"]');
    await toggle.click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(password).toHaveValue('haslo-testowe');
    await toggle.click();
    await expect(password).toHaveAttribute('type', 'password');
    await password.fill('');
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const tab of [login, register]) {
        await tab.click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const input = page.locator('[data-auth-panel]:visible input[name="email"]');
        expect(await input.evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
        await page.screenshot({ path: `${process.env.TEMP}/login-ux-${width}-${await tab.getAttribute('data-auth-tab')}.png`, fullPage: true });
      }
    }
  });

  test('login failure is translated and a pending request cannot be submitted twice', async ({ page }) => {
    let count = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => release = resolve);
    await page.route('**/auth/v1/token?grant_type=password', async route => {
      count++;
      expect(route.request().postDataJSON().email).toBe('seller@example.com');
      await gate;
      await route.fulfill({ status: 400, json: { code: 'invalid_credentials', msg: 'Invalid login credentials' } });
    });
    await page.goto('/logowanie');
    await page.locator('#login-panel input[name="email"]').fill('seller@example.com');
    // Login must accept existing passwords independently of signup constraints.
    await page.locator('#login-password').fill('short');
    await page.getByRole('button', { name: 'Zaloguj się', exact: true }).click();
    await expect.poll(() => count).toBe(1);
    await expect(page.getByRole('button', { name: 'Logowanie…', exact: true })).toBeDisabled();
    await expect(page.getByRole('tab', { name: 'Załóż konto' })).toBeDisabled();
    await page.locator('#login-password').press('Enter');
    release();
    const feedback = page.locator('[data-auth-feedback]');
    await expect(feedback).toContainText('Nieprawidłowy e-mail lub hasło');
    await expect(feedback).toHaveAttribute('data-kind', 'error');
    await expect(feedback).toBeFocused();
    await expect(page.getByRole('button', { name: 'Zaloguj się', exact: true })).toBeEnabled();
    expect(count).toBe(1);
    await expect(page.locator('#login-password')).toHaveValue('short');
  });

  test('password recovery keeps email and shows a neutral confirmation', async ({ page }) => {
    let email = '';
    await page.route('**/auth/v1/recover**', route => {
      email = route.request().postDataJSON().email;
      return route.fulfill({ json: {} });
    });
    await page.goto('/logowanie');
    await page.locator('#login-panel input[name="email"]').fill('seller@example.com');
    await page.getByRole('link', { name: 'Nie pamiętasz hasła?' }).click();
    await expect(page.getByRole('heading', { name: 'Nie pamiętasz hasła?' })).toBeFocused();
    await expect(page.locator('[data-reset-form] input')).toHaveValue('seller@example.com');
    await page.getByRole('button', { name: 'Wyślij link do zmiany hasła' }).click();
    await expect(page.locator('[data-auth-feedback]')).toHaveAttribute('data-kind', 'success');
    await expect(page.locator('[data-auth-feedback]')).toContainText('Jeśli konto istnieje');
    expect(email).toBe('seller@example.com');
    await page.getByRole('link', { name: 'Wróć do logowania' }).click();
    await expect(page.locator('#login-panel')).toBeVisible();
    await expect(page.locator('[data-auth-feedback]')).toBeEmpty();
  });

  test('registration confirms email delivery without entering the panel', async ({ page }) => {
    await page.route('**/auth/v1/signup**', route => route.fulfill({ json: { user: { id: 'test-user', email: 'seller@example.com' }, session: null } }));
    await page.goto('/logowanie#register');
    await page.locator('#register-panel input[name="email"]').fill('seller@example.com');
    await page.locator('#register-password').fill('test-password-123');
    await page.locator('#register-panel input[type="checkbox"]').check();
    await page.getByRole('button', { name: 'Załóż konto', exact: true }).click();
    await expect(page.locator('[data-auth-feedback]')).toContainText('potwierdź adres');
    await expect(page.locator('[data-auth-feedback]')).toHaveAttribute('data-kind', 'success');
    await expect(page).toHaveURL(/logowanie#register/);
  });

  test('network errors let the user retry', async ({ page }) => {
    await page.route('**/auth/v1/token?grant_type=password', route => route.abort('failed'));
    await page.goto('/logowanie');
    await page.locator('#login-panel input[name="email"]').fill('seller@example.com');
    await page.locator('#login-password').fill('test-password');
    await page.getByRole('button', { name: 'Zaloguj się', exact: true }).click();
    await expect(page.locator('[data-auth-feedback]')).toContainText('Sprawdź połączenie z internetem');
    await expect(page.getByRole('button', { name: 'Zaloguj się', exact: true })).toBeEnabled();
  });

  test('returning from Google restores an usable login form', async ({ page }) => {
    await page.route('**/auth/v1/authorize**', route => route.fulfill({ contentType: 'text/html', body: '<p>Test OAuth provider</p>' }));
    await page.goto('/logowanie');
    await page.getByRole('button', { name: 'Kontynuuj z Google' }).click();
    await page.waitForURL('**/auth/v1/authorize**');
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Kontynuuj z Google' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Zaloguj się', exact: true })).toBeEnabled();
  });
});
