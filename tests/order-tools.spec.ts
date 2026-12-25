import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
test.setTimeout(90000);
const goto = async (p: Page, view: string) => {
  await p.goto("/demo/zamowienia/" + view + "/");
  await expect(p.locator("[data-order-tools]")).toHaveAttribute(
    "aria-busy",
    "false",
    { timeout: 15000 },
  );
};
const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
test("rule is saved, previewed, executed and recorded on the order list", async ({
  page,
}) => {
  await goto(page, "automatyczne-akcje");
  await btn(page, "Dodaj regułę").click();
  await page.getByLabel("Nazwa reguły").fill("Obsługa kuriera");
  await page.getByLabel("Metoda dostawy zawiera").fill("Kurier");
  await page.getByLabel("Dodaj tag").fill("Pilne");
  await btn(page, "Zapisz regułę").click();
  await expect(page.locator(".ant-table-row")).toContainText("Obsługa kuriera");
  await page.reload();
  await btn(page, "Testuj").click();
  await page
    .locator(".ant-modal .ant-table-row")
    .filter({ hasText: "TEST-101" })
    .getByRole("checkbox")
    .check();
  await btn(page, "Uruchom dla zaznaczonych (1)").click();
  await expect(page.locator(".ant-modal")).toHaveCount(0);
  await page.getByRole("tab", { name: "Historia wykonań" }).click();
  await expect(page.locator(".ant-table-row:visible")).toContainText(
    "TEST-101",
  );
  await page.goto("/demo/zamowienia/lista/");
  await expect(page.getByText("#Pilne", { exact: true })).toHaveCount(1);
});
test("scanner settings persist, selection reaches a CSV export and only chosen orders download", async ({
  page,
}) => {
  await goto(page, "ustawienia");
  await page.getByText("Pokaż pole skanera na liście zamówień").click();
  await page.getByLabel("Nagłówek firmy").fill("Test firmy");
  await btn(page, "Zapisz ustawienia").click();
  await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Nagłówek firmy")).toHaveValue("Test firmy");
  await page.goto("/demo/zamowienia/lista/");
  const row = page.locator(".ant-table-row").filter({ hasText: "TEST-101" });
  await expect(row).toBeVisible({ timeout: 15000 });
  await page.getByLabel("Skaner zamówień").fill("TEST-101");
  await page.getByLabel("Skaner zamówień").press("Enter");
  await expect(page.locator("[data-order-dialog]")).toBeVisible();
  await btn(page, "Zamknij").click();
  await expect(page.locator("[data-order-dialog]")).toBeHidden();
  await row.getByRole("checkbox").check();
  await page.locator(".orders-table-toolbar .ant-select").first().click();
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: "Wydruki i eksporty" })
    .click();
  await btn(page, "Podgląd (1)").click();
  await expect(page.locator(".ant-modal")).toContainText("Test firmy");
  await btn(page, "Zamknij").last().click();
  await page.locator("[data-order-tools] .ant-select").first().click();
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: "Raport sprzedaży" })
    .click();
  await btn(page, "Podgląd (1)").click();
  const download = page.waitForEvent("download");
  await btn(page, "Pobierz CSV").click();
  const text = await readFile(await (await download).path(), "utf8");
  expect(text).toContain("TEST-101");
  expect(text).not.toContain("TEST-102");
});
test("custom template persists and prints selected records as plain text", async ({
  page,
}) => {
  await goto(page, "wydruki-i-eksporty");
  const templates = page.getByRole("tab", { name: "Szablony" });
  await templates.click();
  await btn(page, "Dodaj szablon").click();
  await page.getByLabel("Nazwa szablonu").fill("Kontrola wysyłki");
  await page.getByLabel("Stopka wydruku").fill("Weryfikacja <b>test</b>");
  await btn(page, "Zapisz szablon").click();
  const row = page
    .locator(".ant-table-row")
    .filter({ hasText: "Kontrola wysyłki" });
  await expect(row).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/src/lib/local-preview.ts*", async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await page.reload({ waitUntil: "commit" });
    await page
      .locator("astro-island:not([ssr]) [data-order-tools]")
      .waitFor({ timeout: 15000 });
    await templates.click({ timeout: 10000 });
    await expect(page.locator("[data-order-tools]")).toHaveAttribute(
      "aria-busy",
      "true",
    );
  } finally {
    release();
  }
  await expect(row).toBeVisible({ timeout: 15000 });
  await row.getByText("Użyj").click();
  await page
    .locator(".ant-table-row")
    .filter({ hasText: "TEST-101" })
    .getByRole("checkbox")
    .check();
  await btn(page, "Podgląd (1)").click();
  const opened = page.waitForEvent("popup", { timeout: 10000 });
  await btn(page, "Drukuj / PDF").click();
  const print = await opened;
  await expect(print.locator("body")).toContainText("TEST-101");
  await expect(print.locator("body")).not.toContainText("TEST-102");
  await expect(print.locator("body")).toContainText("Weryfikacja <b>test</b>");
  await print.close();
});
test("new views fit mobile before and after JS", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  for (const section of [
    "automatyczne-akcje",
    "wydruki-i-eksporty",
    "ustawienia",
  ]) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const re = /\/OrderTools\.(tsx|[^/]+\.js)/;
    await page.route(re, async (r) => {
      await gate;
      await r.continue();
    });
    try {
      await page.goto("/demo/zamowienia/" + section + "/", {
        waitUntil: "commit",
      });
      await expect(page.locator("body:not(.auth-pending)")).toBeAttached({
        timeout: 15000,
      });
      await expect(page.locator("[inert] [data-order-tools]")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      release();
      await expect(page.locator("[data-order-tools]")).toHaveAttribute(
        "aria-busy",
        "false",
        { timeout: 15000 },
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
  }
});
