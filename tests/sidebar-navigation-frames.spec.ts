import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

for (const theme of ['light', 'dark']) {
  for (const destination of ['allegro/szablony-ofert', 'model-opisow-ai', 'integracje']) {
    test(`sidebar stays painted during a slow navigation to ${destination} (${theme})`, async ({ page }, testInfo) => {
      const target = `/demo/${destination}`;
      let streamedDocument = false;
      // Unlike route.fulfill(), a streamed response exercises the outgoing
      // snapshot while the incoming document has not finished parsing yet.
      const server = createServer(async (req, res) => {
        try {
          const response = await fetch(`http://localhost:4321${req.url}`);
          const body = Buffer.from(await response.arrayBuffer());
          if (streamedDocument && req.url === '/logo-sellnexo-light.png') {
            await new Promise(resolve => setTimeout(resolve, 1500));
          }
          res.statusCode = response.status;
          res.setHeader('content-type', response.headers.get('content-type') || 'text/plain');
          const menuStart = body.indexOf('<nav aria-label=');
          if (req.url === target && menuStart >= 0) {
            streamedDocument = true;
            // Stop after the brand, before the menu. A background-only pixel
            // assertion missed this exact blank-menu frame in the old test.
            const end = menuStart;
            res.write(body.subarray(0, end));
            setTimeout(() => res.end(body.subarray(end)), 700);
          } else res.end(body);
        } catch { res.statusCode = 502; res.end('Test proxy could not reach the local dev server.'); }
      });
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const cdp = await page.context().newCDPSession(page);
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.addInitScript(theme => localStorage.setItem('sellio-admin-theme', theme), theme);
        await page.goto(`${origin}/demo/allegro/oferty`);
        await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
        await expect(page.locator('astro-island[component-url*="SidebarNav"][ssr]')).toHaveCount(0);
        if (destination !== 'allegro/szablony-ofert') {
          await page.locator('[data-nav-group="ustawienia"] > .ant-menu-submenu-title').click();
        }
        const link = page.locator(`#sidebar a[href="${target}"]`);
        await link.scrollIntoViewIfNeeded();
        const previousScroll = await page.locator('#sidebar').evaluate(el => el.scrollTop);
        // The templates link is low enough to scroll the logo out of view.
        const logoInView = await page.locator('.brand-word').evaluate(el => el.getBoundingClientRect().top >= 0);
        if (destination === 'integracje') expect(logoInView).toBe(true);
        const background = await page.locator('#sidebar').evaluate(el =>
          getComputedStyle(el).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number));
        const frames: string[] = [];
        cdp.on('Page.screencastFrame', event => {
          frames.push(event.data);
          void cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
        });
        await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
        await link.click();
        await expect(page).toHaveURL(`${origin}${target}`);
        await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
        // Include the end of the 150ms content transition in the recording.
        await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)));
        await cdp.send('Page.stopScreencast');
        expect(streamedDocument).toBe(true);
        expect(frames.length).toBeGreaterThan(2);
        expect(await page.locator('#sidebar').evaluate(el => el.scrollTop)).toBeCloseTo(previousScroll, 0);
        await expect(page.locator('[data-page-loading]')).toBeHidden();
        const colors = await page.evaluate(async images => {
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d')!;
          const colors: { background: number[]; menuPixels: number; logoPixels: number }[] = [];
          for (const encoded of images) {
            const image = new Image();
            image.src = `data:image/png;base64,${encoded}`;
            await image.decode();
            canvas.width = image.width;
            canvas.height = image.height;
            context.drawImage(image, 0, 0);
            // Empty strip inside the sidebar, away from links and the loader.
            const pixels = context.getImageData(16, 100, 240, 450).data;
            let menuPixels = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              if (pixels[i] > 70 && pixels[i + 1] > 70 && pixels[i + 2] > 70) menuPixels++;
            }
            // Count the white wordmark separately from the orange symbol and collapse button.
            const logo = context.getImageData(68, 20, 118, 48).data;
            let logoPixels = 0;
            for (let i = 0; i < logo.length; i += 4) {
              if (logo[i] > 180 && logo[i + 1] > 180 && logo[i + 2] > 180) logoPixels++;
            }
            colors.push({ background: Array.from(context.getImageData(3, 450, 1, 1).data).slice(0, 3), menuPixels, logoPixels });
          }
          return colors;
        }, frames);
        for (let i = 0; i < frames.length; i++) {
          if (colors[i].background.join(',') !== background.join(',') || colors[i].menuPixels < 300 || (logoInView && colors[i].logoPixels <= 300)) {
            await testInfo.attach(`sidebar-flash-${i}`, {
              body: Buffer.from(frames[i], 'base64'), contentType: 'image/png',
            });
          }
          expect(colors[i].background, `sidebar background in compositor frame ${i}`).toEqual(background);
          expect(colors[i].menuPixels, `visible menu text/icons in compositor frame ${i}`).toBeGreaterThan(300);
          if (logoInView) expect(colors[i].logoPixels, `visible Sellnexo wordmark in compositor frame ${i}`).toBeGreaterThan(300);
        }
      } finally {
        await cdp.detach();
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    });
  }
}
