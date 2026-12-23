import { test, expect } from '@playwright/test';

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`drawer moves through intermediate positions (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/demo/wiadomosci/allegro');
    await expect(page.locator('#am-reply')).toBeEnabled();
    const sample = async (opening: boolean) => page.evaluate(async (opening) => {
      const positions: number[] = [];
      if (opening) Array.from(document.querySelectorAll('button')).find(button => button.textContent?.trim() === 'Wybierz rozmowę')!.click();
      else (document.querySelector('.am-conversations-overlay .ant-drawer-close') as HTMLElement).click();
      const start = performance.now();
      while (performance.now() - start < 650) {
        await new Promise(requestAnimationFrame);
        const panel = document.querySelector('.am-conversations-overlay .ant-drawer-content-wrapper');
        if (panel && getComputedStyle(panel).display !== 'none') {
          positions.push(panel.getBoundingClientRect().x);
        }
      }
      return positions;
    }, opening);
    for (let cycle = 0; cycle < 2; cycle++) {
      for (const opening of [true, false]) {
        const positions = await sample(opening);
        const edge = page.viewportSize()!.width - 520;
        const intermediate = positions.filter(x => x > edge + 2 && x < edge + 518);
        expect(intermediate.length).toBeGreaterThan(2);
        await expect(page.getByRole('dialog', { name: 'Rozmowy', exact: true })).toBeVisible({ visible: opening });
      }
    }
  });
}

test('conversation drawer preserves drafts when switching conversations and filters', async ({page}) => {
  await page.goto('/demo/wiadomosci/allegro');
  const reply = page.locator('#am-reply');
  await expect(reply).toBeEnabled();
  const open = page.getByRole('button', {name:'Wybierz rozmowę',exact:true});
  const drawer = page.getByRole('dialog', {name:'Rozmowy',exact:true});
  await open.click();
  await drawer.getByRole('button', {name:/anna_kowalska/}).click();
  await reply.fill('Zapisana robocza odpowiedź');
  await open.click();
  await expect(drawer.getByRole('button', {name:/anna_kowalska/})).toContainText('Szkic odpowiedzi');
  await drawer.getByText('Odpowiedz', {exact:true}).click();
  await drawer.getByRole('button', {name:/marek_nowak/}).click();
  await expect(reply).toHaveValue('');
  await open.click();
  await drawer.getByText('Wszystkie', {exact:true}).click();
  await drawer.getByRole('button', {name:/anna_kowalska/}).click();
  await expect(reply).toHaveValue('Zapisana robocza odpowiedź');
});

for (const channel of ['allegro', 'ebay']) {
  test(`${channel}: reply filter uses reply status, search and responsive drawer`, async ({page}) => {
    await page.goto(`/demo/wiadomosci/${channel}`);
    await expect(page.locator(channel === 'allegro' ? '#am-reply' : '#ebay-reply')).toBeEnabled();
    // The inactive channel must already have its own total before opening it.
    await expect(page.locator('.ant-tabs-tab .ant-badge-count[title="4"]')).toHaveCount(2);
    const channelBadge = page.locator(`.ant-tabs-tab[data-node-key="${channel}"] .ant-badge-count`);
    await expect(channelBadge).toHaveAttribute('title', '4');
    await page.getByRole('button', {name:'Wybierz rozmowę',exact:true}).click();
    const drawer = page.getByRole('dialog', {name:'Rozmowy',exact:true});
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS('width','520px');
    const firstThread = drawer.locator('.am-thread').first();
    await expect(firstThread.locator('time')).toHaveAttribute('datetime', /^2026-12-18T/);
    await expect(firstThread.locator('time')).toContainText('18.12.2026');
    await expect(firstThread.locator('.am-thread-preview')).not.toBeEmpty();
    await drawer.evaluate(element => {
      (window as any).filterChangeColors = [];
      element.addEventListener('change', event => {
        const input = event.target as HTMLInputElement;
        if (input.matches('.ant-segmented-item input:checked')) {
          const label = input.closest('.ant-segmented-item')!.querySelector('.ant-segmented-item-label')!;
          (window as any).filterChangeColors.push(getComputedStyle(label).color);
        }
      });
    });
    const expectedFilterColors: string[] = [];
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      const textColor = await drawer.locator('.am-thread strong').first().evaluate(element => getComputedStyle(element).color);
      for (const name of ['Odpowiedz', 'Wszystkie']) {
        const option = drawer.locator('.ant-segmented-item').filter({ has: page.getByRole('radio', { name, exact: true }) });
        await option.click();
        await expect(option).toHaveClass(/ant-segmented-item-selected/);
        await option.hover();
        await expect(option.locator('.ant-segmented-item-label')).toHaveCSS('color', textColor);
        expectedFilterColors.push(textColor);
      }
      await drawer.screenshot({path:`test-results/${channel}-drawer-${theme}.png`});
    }
    expect(await page.evaluate(() => (window as any).filterChangeColors)).toEqual(expectedFilterColors);
    await page.evaluate(() => document.documentElement.dataset.theme = 'light');
    await expect(drawer.getByRole('radio',{name:'Szkice',exact:true})).toHaveCount(0);
    await expect(drawer.locator('.am-thread')).toHaveCount(6);
    await expect(drawer.locator('.am-thread-status').filter({ hasText: 'Odpowiedziano' })).toHaveCount(2);
    await drawer.getByText('Odpowiedz',{exact:true}).click();
    await expect(drawer.locator('.am-thread')).toHaveCount(4);
    await expect(channelBadge).toHaveAttribute('title', '4');
    // Read messages can still require a reply.
    await expect(drawer.getByRole('button',{name: channel === 'allegro' ? /kasia_85/ : /anna_garden_pl/})).toBeVisible();
    const search = drawer.getByRole('textbox',{name:/Szukaj rozmówcy/});
    await search.fill(channel === 'allegro' ? 'alex_uk' : 'garden_fan_uk');
    await expect(drawer.locator('.am-thread')).toHaveCount(1);
    await expect(channelBadge).toHaveAttribute('title', '4');
    await search.fill('');
    await drawer.screenshot({path:`test-results/${channel}-drawer-desktop.png`});
    await page.setViewportSize({width:320,height:800});
    await expect(drawer).toHaveCSS('width','320px');
    expect(await drawer.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await drawer.screenshot({path:`test-results/${channel}-drawer-mobile.png`});
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button',{name:'Wybierz rozmowę',exact:true})).toBeFocused();
  });
}

test('reply disappears from reply filter after sending; drawer animates and respects reduced motion', async ({page}) => {
  await page.goto('/demo/wiadomosci/allegro');
  await expect(page.locator('#am-reply')).toBeEnabled();
  const channelBadge = page.locator('.ant-tabs-tab[data-node-key="allegro"] .ant-badge-count');
  await expect(channelBadge).toHaveAttribute('title', '4');
  await page.evaluate(() => {
    (window as any).drawerAnimations = [];
    document.addEventListener('animationstart', event => {
      if (event.animationName.startsWith('am-conversations-')) (window as any).drawerAnimations.push(event.animationName);
    });
  });
  const open = page.getByRole('button',{name:'Wybierz rozmowę',exact:true});
  await open.click();
  await expect.poll(() => page.evaluate(() => (window as any).drawerAnimations)).toContain('am-conversations-in');
  const drawer = page.getByRole('dialog',{name:'Rozmowy',exact:true});
  await drawer.getByText('Odpowiedz',{exact:true}).click();
  await drawer.getByRole('button',{name:/anna_kowalska/}).click();
  await expect(drawer).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).drawerAnimations)).toContain('am-conversations-out');
  await page.locator('#am-reply').fill('Tak, zamówienie wyślemy dzisiaj.');
  await page.getByRole('button',{name:'Dodaj odpowiedź w demo',exact:true}).click();
  await expect(page.locator('#am-reply')).toHaveValue('');
  await expect(channelBadge).toHaveAttribute('title', '3');
  await open.click();
  await expect(drawer.getByRole('radio',{name:'Odpowiedz',exact:true})).toBeChecked();
  await expect(drawer.locator('.am-thread')).toHaveCount(3);
  await expect(drawer.getByRole('button',{name:/anna_kowalska/})).toHaveCount(0);
  await drawer.getByText('Wszystkie',{exact:true}).click();
  await expect(drawer.getByRole('button',{name:/anna_kowalska/})).toContainText('Odpowiedziano');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(() => { (window as any).drawerAnimations = []; });
  await open.click();
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('..')).toHaveCSS('animation-name','none');
  expect(await page.evaluate(() => (window as any).drawerAnimations)).toEqual(['am-conversations-in']);
});

for (const channel of ['allegro', 'ebay']) {
  test(channel + ': close a conversation without replying and restore it after reload', async ({ page }) => {
    await page.goto('/demo/wiadomosci/' + channel);
    const heading = page.locator('.am-reader-heading');
    const badge = page.locator('[data-node-key="' + channel + '"] .ant-badge-count');
    const close = heading.getByRole('button', { name: 'Wymaga odpowiedzi', exact: true });
    const restore = heading.getByRole('button', { name: 'Zakończona', exact: true });
    await expect(badge).toHaveAttribute('title', '4');
    const count = await page.locator('.am-message').count();
    await close.click();
    await expect(restore).toBeVisible();
    await expect(badge).toHaveAttribute('title', '3');
    await expect(page.locator('.am-message')).toHaveCount(count);
    await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Rozmowy' });
    await expect(drawer.locator('[data-status="closed"]')).toHaveText('Zakończona');
    await drawer.getByText('Odpowiedz', { exact: true }).click();
    await expect(drawer.locator('.am-thread')).toHaveCount(3);
    await expect(drawer.locator('[data-status="closed"]')).toHaveCount(0);
    await page.reload();
    await expect(restore).toBeVisible();
    await expect(badge).toHaveAttribute('title', '3');
    await restore.click();
    await expect(close).toBeVisible();
    await expect(badge).toHaveAttribute('title', '4');
  });
}
