import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
await mkdir('tmp/product-settings-paint', { recursive: true });
const browser = await chromium.launch();
for (const width of [1440, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.earlyFrames = [];
    const sample = () => {
      const card = document.querySelector('astro-island[component-url*="/ProductSettings."] .ant-card');
      if (card) {
        const body = card.querySelector('.ant-card-body');
        window.earlyFrames.push({ t: Math.round(performance.now()), border: getComputedStyle(card).borderTopWidth, padding: body && getComputedStyle(body).padding, width: card.getBoundingClientRect().width, font: getComputedStyle(card).fontFamily });
      }
      window.earlyRaf = requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  let release;
  const gate = new Promise(r => release = r);
  await page.route(/\/ProductSettings\.tsx(?:\?|$)/, async route => { await gate; await route.continue(); });
  await page.goto('http://localhost:4321/demo/produkty/ustawienia', { waitUntil: 'commit' });
  const island = page.locator('astro-island[component-url*="/ProductSettings."]');
  await island.locator('table').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `tmp/product-settings-paint/${width}-before.png` });
  await page.evaluate(() => {
    window.paintFrames = [];
    const start = performance.now();
    const sample = () => {
      const island = document.querySelector('astro-island[component-url*="/ProductSettings."]');
      const rect = el => { const r = el?.getBoundingClientRect(); return r && [r.x,r.y,r.width,r.height].map(n => Math.round(n*10)/10); };
      const card = island?.querySelector('.ant-card');
      const table = island?.querySelector('table');
      window.paintFrames.push({ t: Math.round(performance.now()-start), card:rect(card), table:rect(table), columns:[...island.querySelectorAll('th')].map(rect), padding: card && getComputedStyle(card.querySelector('.ant-card-body')).padding, background: card && getComputedStyle(card).backgroundColor, rows: island.querySelectorAll('.ant-table-row').length, overflow: document.documentElement.scrollWidth > innerWidth, ssr:island.hasAttribute('ssr') });
      window.paintRaf = requestAnimationFrame(sample);
    };
    sample();
  });
  release();
  await island.locator('.ant-table-row').waitFor();
  await page.waitForTimeout(1000);
  const frames = await page.evaluate(() => { cancelAnimationFrame(window.paintRaf); return window.paintFrames; });
  await page.screenshot({ path: `tmp/product-settings-paint/${width}-after.png` });
  const early = await page.evaluate(() => { cancelAnimationFrame(window.earlyRaf); return window.earlyFrames; });
  await writeFile(`tmp/product-settings-paint/${width}.json`, JSON.stringify({ errors, frames, early },null,2));
  const unique = [...new Map(frames.map(f => { const {t,...v}=f; return [JSON.stringify(v),f]; })).values()];
  console.log(JSON.stringify({width, errors, frames:frames.length, unique, earlyUnique:[...new Map(early.map(({t,...v})=>[JSON.stringify(v),v])).values()]},null,2));
  await page.close();
}
await browser.close();
