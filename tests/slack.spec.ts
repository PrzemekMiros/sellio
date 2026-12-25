import { test, expect } from '@playwright/test';

test('Slack demo saves selected events, previews locally and disconnects', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', req => { if (/hooks\.slack\.com|integrations\/slack/.test(req.url())) calls.push(req.url()); });
  await page.goto('/demo/integracje');
  await page.getByRole('button', { name: /Dodaj integrację/ }).click();
  await page.locator('[data-integration-choice=slack]:visible').first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Slack · Powiadomienia' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[type=password]')).toHaveCount(0);
  await dialog.locator('.ant-select-selector').click();
  await page.locator('.ant-select-item-option-content').filter({ hasText: '#magazyn' }).click();
  await expect(dialog.getByRole('checkbox', { name: /Allegro/ })).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await dialog.getByText('Synchronizacja katalogu').click();
  await dialog.getByText('Zapisz ustawienia').click();
  await dialog.getByText('Podgląd testu').click();
  await expect(dialog.getByText(/Powiadomienie testowe/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator('[data-integration-configure=slack]').click();
  await expect(dialog.getByText('Demo · #magazyn')).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Synchronizacja katalogu' })).toBeChecked();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByText('Odłącz Slack').click();
  await page.getByRole('button', { name: 'Odłącz', exact: true }).click();
  await expect(page.locator('[data-integration-configure=slack]')).toHaveCount(0);
  expect(calls).toEqual([]);
});

test('Slack closes with motion and discards unsaved edits', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => localStorage.setItem('sellnexo-demo-slack-v1', JSON.stringify({ events: [], channel: '#magazyn' })));
  await page.goto('/demo/integracje');
  const dialog = page.getByRole('dialog');
  for (const method of ['escape', 'button', 'mask']) {
    await page.locator('[data-integration-configure=slack]').click();
    const option = dialog.getByRole('checkbox', { name: 'Synchronizacja katalogu' });
    await expect(option).not.toBeChecked();
    await dialog.getByText('Synchronizacja katalogu', { exact: true }).click();
    await expect(option).toBeChecked();
    await dialog.evaluate(el => {
      document.body.removeAttribute('data-slack-exit');
      el.addEventListener('animationstart', event => {
        if (event instanceof AnimationEvent && event.target === el && /zoomout/i.test(event.animationName)) {
          document.body.setAttribute('data-slack-exit', 'started');
        }
      });
    });
    if (method === 'escape') await page.keyboard.press('Escape');
    else if (method === 'button') await dialog.locator('.ant-modal-close').click();
    else await page.locator('.ant-modal-wrap:visible').click({ position: { x: 5, y: 5 } });
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('body')).toHaveAttribute('data-slack-exit', 'started');
    await expect(page.locator('.ant-modal-mask:visible')).toHaveCount(0);
  }
});

test('rules persist separate Slack channels without contacting Slack in demo', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', req => { if (/slack\.com|integrations\/slack/.test(req.url())) calls.push(req.url()); });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  async function choose(name: string) {
    await dialog.getByRole('combobox', { name: 'Kanał Slack' }).fill(name);
    await page.locator('.ant-select-item-option-content').filter({ hasText: '#' + name }).click();
  }
  await page.goto('/demo/zamowienia/automatyczne-akcje/');
  await button('Dodaj regułę').click();
  await dialog.getByLabel('Nazwa reguły').fill('Obsługa zamówień');
  await choose('general');
  await button('Zapisz regułę').click();
  await expect(page.locator('.ant-table-row')).toContainText('Slack #general');
  await page.reload();
  await expect(page.locator('.ant-table-row')).toContainText('Slack #general');
  await page.goto('/demo/produkty/automatyczne-akcje');
  await page.getByRole('button', { name: /Dodaj akcję/ }).click();
  await dialog.getByLabel('Nazwa akcji').fill('Sprawdź stan');
  await button('Usuń działanie 1').click();
  await choose('magazyn');
  await page.getByRole('button', { name: /Zapisz akcję/ }).click();
  await expect(page.getByText('Slack #magazyn')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Slack #magazyn')).toBeVisible();
  expect(calls).toEqual([]);
});
