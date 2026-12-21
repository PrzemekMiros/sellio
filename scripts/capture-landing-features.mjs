// Run with the local demo server: node scripts/capture-landing-features.mjs
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const origin = process.argv[2] || 'http://localhost:4321';
const output = new URL('../public/images/landing/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1560, height: 1000 }, deviceScaleFactor: 2 });
  await page.addInitScript(() => localStorage.setItem('sellio-admin-theme', 'light'));
  for (const [name, route, ready] of [
    ['orders', 'zamowienia/lista', 'TEST-101'],
    ['inventory', 'produkty/lista', 'DEMO-013'],
    ['templates', 'allegro/szablony-ofert', 'Nazwa szablonu'],
    ['shipping', 'pakowanie', '#SN-1043'],
  ]) {
    await page.goto(`${origin}/demo/${route}`);
    await page.getByText(ready, { exact: false }).first().waitFor();
    if (name === 'templates') {
      await page.getByRole('textbox', { name: 'Nazwa szablonu', exact: true }).fill('Produkty ogrodowe');
      await page.getByRole('textbox', { name: 'Treść', exact: true }).fill('[opis]\n\nPoznaj najważniejsze cechy produktu:\n[parametry]');
      await page.getByRole('textbox', { name: 'Treść', exact: true }).blur();
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await page.mouse.move(0, 0);
    const shell = await page.locator('.page-shell').boundingBox();
    const image = await page.screenshot({ clip: { x: shell.x, y: 0, width: shell.width, height: 900 }, animations: 'disabled' });
    await sharp(image).webp({ quality: 88 }).toFile(fileURLToPath(new URL(`sellnexo-${name}.webp`, output)));
    console.log(`Captured ${route}`);
  }
} finally {
  await browser.close();
}
