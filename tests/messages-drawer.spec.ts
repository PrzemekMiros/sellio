import { test, expect } from '@playwright/test';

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
    await page.getByRole('button', {name:'Wybierz rozmowę',exact:true}).click();
    const drawer = page.getByRole('dialog', {name:'Rozmowy',exact:true});
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveCSS('width','520px');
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
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      for (const index of [1, 2, 0]) {
        const option = drawer.locator('.ant-segmented-item').nth(index);
        await option.click();
        await expect(option).toHaveClass(/ant-segmented-item-selected/);
        await option.hover();
        await expect(option.locator('.ant-segmented-item-label')).toHaveCSS('color', 'rgb(255, 255, 255)');
      }
      await drawer.screenshot({path:`test-results/${channel}-drawer-${theme}.png`});
    }
    expect(await page.evaluate(() => (window as any).filterChangeColors)).toEqual(Array(6).fill('rgb(255, 255, 255)'));
    await page.evaluate(() => document.documentElement.dataset.theme = 'light');
    await expect(drawer.getByRole('radio',{name:'Szkice',exact:true})).toHaveCount(0);
    await expect(drawer.locator('.am-thread')).toHaveCount(channel === 'allegro' ? 4 : 5);
    await drawer.getByText('Odpowiedz',{exact:true}).click();
    await expect(drawer.locator('.am-thread')).toHaveCount(4);
    // Read messages can still require a reply; the two filters are independent.
    await expect(drawer.getByRole('button',{name: channel === 'allegro' ? /kasia_85/ : /anna_garden_pl/})).toBeVisible();
    const search = drawer.getByRole('textbox',{name:/Szukaj rozmówcy/});
    await search.fill(channel === 'allegro' ? 'alex_uk' : 'garden_fan_uk');
    await expect(drawer.locator('.am-thread')).toHaveCount(1);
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
  expect(await page.evaluate(() => (window as any).drawerAnimations)).toEqual([]);
});
