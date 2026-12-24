import { test, expect } from "@playwright/test";

test("Cennik dopasowuje kartę i cenę na granicach limitów", async ({
  page,
}) => {
  await page.goto("/cennik/");
  const consent = page.getByText("Odmów opcjonalnych");
  if (await consent.isVisible()) await consent.click();
  const input = page.locator("#orders");
  const current = page.locator(".pricing-card[aria-current=true]");
  const link = page.locator("#show-plan");
  const tiers = [
    ["starter", 1, 100, 29],
    ["basic", 101, 500, 89],
    ["professional", 501, 2000, 199],
    ["business", 2001, 5000, 399],
    ["enterprise", 5001, 15000, 699],
  ] as const;
  for (const [plan, min, max, price] of tiers) {
    await input.fill(String(min));
    await expect(current).toHaveAttribute("id", plan);
    await expect(page.locator("#monthly")).toContainText(price + " zł");
    await page.locator('[data-count="' + max + '"]').click();
    await expect(input).toHaveValue(String(max));
    await expect(link).toHaveAttribute("href", "#" + plan);
  }
  for (const value of ["15001", "0", "", "0.5"]) {
    await input.fill(value);
    await expect(current).toHaveCount(0);
    await expect(page.locator("#monthly")).toBeHidden();
    await expect(link).toHaveAttribute("href", "#pakiety");
  }
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator("#volume").press("Home");
    await expect(input).toHaveValue("1");
    await page.locator("#volume").press("End");
    await expect(input).toHaveValue("15000");
    await expect(current).toHaveAttribute("id", "enterprise");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await link.click();
  await expect(current).toBeInViewport();
  await expect(current.locator("a")).toHaveAttribute("href", "/demo/");
});
