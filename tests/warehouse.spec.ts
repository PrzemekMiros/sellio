import { test, expect } from "@playwright/test";

for (const width of [375, 1360]) {
  test(`warehouse keeps its first frame while JS and data load at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem(
        "sellio-admin-theme",
        innerWidth < 700 ? "light" : "dark",
      );
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          sources: { node: Element }[];
        })[]) {
          if (
            entry.value > 0.01 &&
            entry.sources.some((source) =>
              source.node?.closest?.("[data-warehouse]"),
            )
          ) {
            document.documentElement.dataset.warehouseShift = String(
              entry.value,
            );
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (/did not match|hydration failed/i.test(m.text()))
        errors.push(m.text());
    });
    let resumeScript!: () => void, resumeData!: () => void;
    const script = new Promise<void>((resolve) => {
      resumeScript = resolve;
    });
    const data = new Promise<void>((resolve) => {
      resumeData = resolve;
    });
    await page.route(/\/Warehouse\.(tsx|[^/]+\.js)/, async (route) => {
      await script;
      await route.continue();
    });
    await page.route(/\/local-preview[.\-]/, async (route) => {
      await data;
      await route.continue();
    });
    const panel = page.locator("[data-warehouse]");
    const positions = () =>
      panel.evaluate((el) =>
        [".ant-tabs", ".ant-statistic", ".ant-table"].map((selector) =>
          Math.round(el.querySelector(selector)!.getBoundingClientRect().top),
        ),
      );
    try {
      await page.goto("/demo/produkty/kontrola-magazynu/", {
        waitUntil: "commit",
      });
      await expect(panel.locator(".ant-table")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(panel.locator(".ant-statistic-content")).toHaveText([
        "—",
        "—",
        "—",
      ]);
      const first = await positions();
      resumeScript();
      await expect(page.locator("[inert] [data-warehouse]")).toHaveCount(0);
      await expect(panel).toHaveAttribute("aria-busy", "true");
      expect(await positions()).toEqual(first);
      resumeData();
      await expect(panel).toHaveAttribute("aria-busy", "false");
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      expect(await positions()).toEqual(first);
      expect(
        await page.locator("html").getAttribute("data-warehouse-shift"),
      ).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      resumeScript();
      resumeData();
    }
  });
}

test("warehouse receives actual quantities, reconciles and persists in demo", async ({
  page,
}) => {
  await page.goto("/demo/produkty/kontrola-magazynu/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await tab("Dostawy").click();
  await button("Nowa dostawa").click();
  await page.getByLabel("Dostawca").fill("Test");
  await page.locator(".ant-modal .ant-select").click();
  await page.locator(".ant-select-item-option").first().click();
  await page.getByLabel("Ilość", { exact: true }).fill("5");
  await page.getByLabel("Cena zakupu", { exact: true }).fill("25");
  await button("Zapisz plan").click();
  await button("Przyjmij").click();
  await page.getByLabel("Faktycznie").fill("4");
  await button("Przyjmij i wystaw PZ").click();
  await expect(page.getByText(/Zapisano PZ/)).toBeVisible();
  await tab("Inwentaryzacje").click();
  await button("Nowa inwentaryzacja").click();
  await page.getByRole("button", { name: /Wczytaj wszystkie/ }).click();
  await button("Zapisz plan").click();
  await button("Przelicz").click();
  await page.getByLabel("Faktycznie").fill("3");
  await button("Zatwierdź spis").click();
  await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("3 szt.")).toBeVisible();
  await expect(page.locator(".ant-table-row")).toContainText("75,00");
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBeTruthy();
  }
});
