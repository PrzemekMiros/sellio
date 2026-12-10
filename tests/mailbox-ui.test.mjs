import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { parseHTML } from 'linkedom';
import ts from 'typescript';

test('mailbox folders, search, safe reader, errors and responsive layout', async () => {
  const { document } = parseHTML(await readFile('dist/admin/wiadomosci/index.html', 'utf8'));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent('<html data-theme="light"><body class="admin-panel" style="padding:24px">' + document.querySelector('[data-mailbox-page]').outerHTML + '</body></html>');
    for (const style of document.querySelectorAll('style')) await page.addStyleTag({ content: style.textContent });
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) {
      await page.addStyleTag({ content: await readFile('dist' + link.getAttribute('href'), 'utf8') });
    }
    const source = (await readFile('src/lib/mailbox-ui.ts', 'utf8')).replace("import { authenticatedFetch } from './auth';", 'const authenticatedFetch = window.mailboxFetch;').replace('export function', 'function');
    await page.evaluate(() => {
      window.mailboxFetch = async (_url, init) => {
        await new Promise(resolve => setTimeout(resolve, 100));
        const input = init?.body ? JSON.parse(init.body) : {};
        if (!input.action && init?.method === 'POST') return Response.json({ error: 'Nieprawidłowe hasło do skrzynki.' }, { status: 400 });
        if (!input.action) return Response.json({ mailbox: { email: 'demo@example.test', provider: 'ovh' }, providers: {} });
        if (input.action === 'folders') return Response.json({ folders: [{ path: 'INBOX', name: 'Odebrane' }, { path: 'Sent', name: 'Wysłane' }] });
        if (input.action === 'messages') return Response.json({ messages: input.folder === 'Sent' ? [] : [
          { id: '1', from: 'Anna Kowalska', subject: 'Potwierdzenie zamówienia', date: '2026-12-10', unread: true },
          { id: '2', from: 'Biuro obsługi klienta', subject: 'Termin dostawy', date: '2026-12-09', unread: false },
        ] });
        return Response.json({ text: 'Dzień dobry,\n\nDziękujemy za zamówienie.\n<img src=x onerror=alert(1)>', to: 'demo@example.test', attachments: [{ filename: 'zamowienie.pdf', size: 1024 }] });
      };
    });
    await page.addScriptTag({ content: ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText + '\ninitMailbox();' });
    assert.equal(await page.locator('[data-mailbox-loading]').isVisible(), true);
    await page.waitForSelector('.mailbox-message');
    assert.equal(await page.locator('[data-mailbox-loading]').isVisible(), false);
    assert.equal(await page.locator('.mailbox-message').count(), 2);
    await page.locator('[data-unread-only]').check();
    assert.equal(await page.locator('.mailbox-message').count(), 1);
    await page.locator('[data-unread-only]').uncheck();
    await page.locator('[data-mailbox-search]').fill('Termin');
    assert.equal(await page.locator('.mailbox-message').count(), 1);
    await page.locator('[data-mailbox-search]').fill('');
    await page.locator('.mailbox-message').first().click();
    await page.waitForFunction(() => document.querySelector('[data-message-body]').textContent.includes('Dziękujemy'));
    assert.equal(await page.locator('[data-message-body] img').count(), 0);
    await mkdir('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/mailbox-desktop.png', fullPage: true });
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator('[data-message-detail]').isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await page.screenshot({ path: 'test-results/mailbox-mobile.png', fullPage: true });
    await page.locator('[data-reader-back]').click();
    await page.getByRole('button', { name: 'Wysłane', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-mailbox-empty]').textContent.includes('pusty'));
    await page.locator('[data-mailbox-settings]').click();
    await page.locator('[name=imapHost]').fill('imap.example.test');
    await page.locator('[name=smtpHost]').fill('smtp.example.test');
    await page.getByRole('button', { name: 'Zapisz i sprawdź' }).click();
    await page.waitForFunction(() => document.querySelector('[data-mailbox-dialog-feedback]').textContent.includes('Nieprawidłowe hasło'));
    assert.equal(await page.locator('[data-mailbox-dialog]').isVisible(), true);
  } finally { await browser.close(); }
});
