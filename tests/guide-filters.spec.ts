import { expect, test } from '@playwright/test';

for (const width of [390, 1440]) {
  test(`guide filters keep the featured article above the archive at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('sellnexo-consent-v1', JSON.stringify({
      version: 1, savedAt: Date.now(), preferences: false, analytics: false, marketing: false,
    })));
    await page.goto('/poradnik/');
    const filters = page.getByRole('group', { name: 'Filtruj według kategorii' });
    const articles = page.locator('.guide-latest .guide-card:visible');
    const featured = page.locator('.guide-featured');
    await expect(featured).toHaveAttribute('href', '/poradnik/alternatywy-dla-baselinkera');
    const pinnedCard = page.locator('.guide-latest .guide-card[href="/poradnik/alternatywy-dla-baselinkera"]');
    const archive = await page.locator('#guide-results .guide-card').evaluateAll(items => items.map(item => ({
      href: item.getAttribute('href'),
      category: item.querySelector('.guide-category')!.textContent!,
    })));
    const nav = page.getByRole('navigation', { name: 'Strony poradnika' });
    const previous = nav.getByRole('button', { name: 'Poprzednia strona' });
    const next = nav.getByRole('button', { name: 'Następna strona' });
    await expect(previous).toBeDisabled();
    const visibleLinks = () => articles.evaluateAll(items => items.map(item => item.getAttribute('href')));
    const pageSize = 9;
    for (let start = 0; start < archive.length; start += pageSize) {
      if (start) await next.click();
      expect(await visibleLinks()).toEqual(archive.slice(start, start + pageSize).map(item => item.href));
    }
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(page).toHaveURL(/strona=2/);
    await page.reload();
    await expect(nav.locator('[aria-current]')).toHaveText('2');
    await page.goBack();
    await expect(next).toBeDisabled();
    const categories = new Set(archive.map(item => item.category));
    await expect(filters.getByRole('button')).toHaveCount(categories.size + 1);
    for (const name of categories) {
      const button = filters.getByRole('button', { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      const expected = archive.filter(item => item.category === name);
      await expect(page.locator('.guide-section-heading strong')).toHaveText(String(expected.length));
      await expect(featured).toBeVisible();
      await expect(page).not.toHaveURL(/strona=/);
      if (name === 'Systemy i integracje') await expect(pinnedCard).toBeVisible();
      if (expected.length <= pageSize) await expect(nav).toBeHidden();
      expect(await articles.evaluateAll(items => items.map(item => item.getAttribute('href')).sort()))
        .toEqual(expected.slice(0, pageSize).map(item => item.href).sort());
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.reload();
    await expect(featured).toBeVisible();
    await expect(filters.getByRole('button', { pressed: true })).not.toHaveText('Wszystkie');
    await filters.getByRole('button', { name: 'Wszystkie' }).click();
    await expect(page.locator('.guide-featured')).toBeVisible();
    await expect(articles).toHaveCount(pageSize);
    await expect(previous).toBeDisabled();
    await expect(page).not.toHaveURL(/kategoria=/);
  });
}
