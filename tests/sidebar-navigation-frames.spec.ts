import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

for (const theme of ['light', 'dark']) {
  for (const destination of ['allegro/szablony-ofert', 'model-opisow-ai', 'integracje']) {
    test(`sidebar stays painted during a slow navigation to ${destination} (${theme})`, async ({ page }, testInfo) => {
      const target = `/admin/${destination}`;
      let streamedDocument = false;
      // Unlike route.fulfill(), a streamed response exercises the outgoing
      // snapshot while the incoming document has not finished parsing yet.
      const server = createServer(async (req, res) => {
        try {
          const response = await fetch(`http://localhost:4321${req.url}`);
          const body = Buffer.from(await response.arrayBuffer());
          res.statusCode = response.status;
          res.setHeader('content-type', response.headers.get('content-type') || 'text/plain');
          const sidebarEnd = body.indexOf('</aside>');
          if (req.url === target && sidebarEnd >= 0) {
            streamedDocument = true;
            const end = sidebarEnd + '</aside>'.length;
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
        await page.goto(`${origin}/admin/allegro/oferty`);
        await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
        await page.locator('#sidebar details').evaluateAll(groups =>
          groups.slice(0, 3).forEach(group => (group as HTMLDetailsElement).open = true));
        const link = page.locator(`#sidebar a[href="${target}"]`);
        await link.scrollIntoViewIfNeeded();
        const previousScroll = await page.locator('#sidebar').evaluate(el => el.scrollTop);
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
          const colors: number[][] = [];
          for (const encoded of images) {
            const image = new Image();
            image.src = `data:image/png;base64,${encoded}`;
            await image.decode();
            canvas.width = image.width;
            canvas.height = image.height;
            context.drawImage(image, 0, 0);
            // Empty strip inside the sidebar, away from links and the loader.
            colors.push(Array.from(context.getImageData(3, 450, 1, 1).data).slice(0, 3));
          }
          return colors;
        }, frames);
        for (let i = 0; i < frames.length; i++) {
          if (colors[i].join(',') !== '11,14,20') {
            await testInfo.attach(`sidebar-flash-${i}`, {
              body: Buffer.from(frames[i], 'base64'), contentType: 'image/png',
            });
          }
          expect(colors[i], `sidebar background in compositor frame ${i}`).toEqual([11, 14, 20]);
        }
      } finally {
        await cdp.detach();
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    });
  }
}
