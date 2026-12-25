import { test, expect, type Page } from "@playwright/test";
const visit = async (page: Page, section: string) => {
  await page.goto("/demo/zamowienia/" + section + "/");
  await expect(page.locator("[data-order-office]")).toHaveAttribute(
    "aria-busy",
    "false",
    { timeout: 15000 },
  );
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function order(page: Page) {
  await page.locator(".ant-modal .ant-select").first().click();
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: "TEST-101" })
    .first()
    .click();
}
test("order selection opens the corresponding invoice and status forms", async ({
  page,
}) => {
  test.setTimeout(80000);
  for (const action of ["Wystaw faktury", "Zmień status"]) {
    await page.goto("/demo/zamowienia/lista/");
    await expect(page.locator("[data-orders-sync]")).toBeHidden();
    await page
      .locator(".ant-table-row")
      .filter({ hasText: "TEST-101" })
      .getByRole("checkbox")
      .check();
    await page.locator(".orders-table-toolbar .ant-select").first().click();
    await page
      .locator(".ant-select-item-option")
      .filter({ hasText: action })
      .click();
    await expect(page.locator(".ant-modal")).toContainText("TEST-101", {
      timeout: 15000,
    });
  }
});
test("invoice, correction, payment and return persist", async ({ page }) => {
  await visit(page, "faktury");
  await button(page, "Nowa faktura").click();
  await order(page);
  await page.getByLabel("Sprzedawca").fill("Sprzedawca Demo");
  await button(page, "Zapisz fakturę").click();
  await expect(page.locator(".ant-table-row")).toContainText("264,00");
  await button(page, "Oznacz opłaconą").click();
  await expect(button(page, "Cofnij płatność")).toBeVisible();
  await button(page, "Korekta").click();
  await page.getByLabel(/Zmniejszenie/).fill("20");
  await page.getByLabel("W tym VAT").fill("3");
  await page.getByLabel("Powód").fill("Uszkodzenie");
  await button(page, "Zapisz korektę").click();
  await expect(page.locator(".ant-table-row")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".ant-table-row").first()).toContainText("-20,00");
  await visit(page, "zwroty");
  await button(page, "Nowe zgłoszenie").click();
  await order(page);
  await page.getByLabel("Zwracane sztuki").fill("1");
  await page.getByLabel(/Kwota do rozliczenia/).fill("20");
  await page.getByLabel("Powód").fill("Uszkodzenie");
  await button(page, "Zapisz zgłoszenie").click();
  await page.getByRole("button", { name: /RMA\// }).click();
  await page.locator(".ant-modal .ant-select").click();
  await page.getByText("Zaakceptowany", { exact: true }).last().click();
  await page.getByText(/Potwierdzam rozliczenie/).click();
  await button(page, "Zapisz zmiany").click();
  await expect(page.locator(".ant-table-row")).toContainText("Rozliczono");
  await page.reload();
  await expect(page.locator(".ant-table-row")).toContainText("Zaakceptowany");
});
test("client card keeps its title and actions visible while history scrolls", async ({ page }) => {
  await visit(page, "klienci");
  await button(page, "Klient Testowy").click();
  const dialog = page.getByRole("dialog", { name: "Karta klienta" });
  const body = dialog.locator(".ant-modal-body");
  for (const [width, height] of [[1400, 760], [320, 568]]) {
    await page.setViewportSize({ width, height });
    for (const bottom of [false, true]) {
      await body.evaluate((el, end) => { el.scrollTop = end ? el.scrollHeight : 0 }, bottom);
      await expect(dialog.locator(".ant-modal-title")).toBeInViewport({ ratio: 1 });
      await expect(dialog.locator(".ant-modal-close")).toBeInViewport({ ratio: 1 });
      await expect(button(page, "Zapisz klienta")).toBeInViewport({ ratio: 1 });
      await expect(button(page, "Anuluj")).toBeInViewport({ ratio: 1 });
      if (bottom) await expect(body.locator(".ant-pagination")).toBeInViewport();
    }
  }
});

test("client history and internal order status", async ({ page }) => {
  await visit(page, "klienci");
  await button(page, "Klient Testowy").click();
  await expect(page.locator(".ant-modal")).toContainText("TEST-101");
  await page.getByLabel("Grupa").fill("Hurt");
  await button(page, "Zapisz klienta").click();
  await expect(page.locator(".ant-table-row").first()).toContainText("Hurt");
  await page.reload();
  await expect(page.locator(".ant-table-row").first()).toContainText("Hurt");
  await visit(page, "statusy");
  await button(page, "Nowy status").click();
  await page.getByLabel("Nazwa statusu").fill("Do weryfikacji");
  await button(page, "Zapisz status").click();
  await page
    .locator(".ant-table-row")
    .filter({ hasText: "Do weryfikacji" })
    .getByText("Przypisz")
    .click();
  await page.locator(".ant-modal .ant-select").last().click();
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: "TEST-101" })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await button(page, "Zastosuj").click();
  await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
  await page.goto("/demo/zamowienia/lista/");
  await expect(page.getByTitle("Status SellNexo")).toHaveText("Do weryfikacji");
});
test("initial layout stays in place on mobile before JS", async ({ page }) => {
  test.setTimeout(80000);
  await page.setViewportSize({ width: 375, height: 900 });
  for (const section of ["faktury", "zwroty", "klienci", "statusy"]) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const re = /\/OrderOffice\.tsx/;
    await page.route(re, async (r) => {
      await gate;
      await r.continue();
    });
    await page.goto("/demo/zamowienia/" + section + "/", {
      waitUntil: "commit",
    });
    const table = page.locator("[data-order-office] .ant-table");
    try {
      await expect(table).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const top = await table.evaluate((el) => el.getBoundingClientRect().top);
      release();
      await expect(page.locator("[data-order-office]")).toHaveAttribute(
        "aria-busy",
        "false",
        { timeout: 15000 },
      );
      expect(
        await table.evaluate((el) => el.getBoundingClientRect().top),
      ).toBeCloseTo(top, 0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(375);
    } finally {
      release();
      await page.unroute(re);
    }
  }
});
