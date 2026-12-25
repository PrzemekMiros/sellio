import { test, expect } from "@playwright/test";
test("Katalog, magazyn, grupa cenowa, pole i tag w danych produktu", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const tab = (name: string) =>
    page.getByRole("tab", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  const row = (name: string) =>
    page.locator("tbody tr").filter({ hasText: name });
  await page.goto("/demo/produkty/ustawienia");
  for (const [name, add, title] of [
    ["Magazyny", "magazyn", "Magazyn B"],
    ["Grupy cenowe", "grupę cenową", "Hurt"],
    ["Pola dodatkowe", "pole dodatkowe", "Kod dostawcy"],
    ["Tagi", "tag", "Wyprzedaż"],
    ["Katalogi", "katalog", "Outlet"],
  ]) {
    await tab(name);
    await page
      .getByRole("button", { name: new RegExp("Dodaj " + add) })
      .click();
    await dialog.getByLabel("Nazwa", { exact: true }).fill(title);
    if (name === "Pola dodatkowe")
      await dialog.getByText("Pole wymagane").click();
    await button("Zapisz").click();
    await expect(row(title)).toBeVisible();
  }
  await row("Outlet").getByText("Ustaw jako domyślny").click();
  await expect(row("Outlet")).toContainText("Domyślny");
  await page.getByText("Przejdź do produktów", { exact: false }).click();
  const open = async () => {
    await page
      .getByRole("button", { name: /Akcje produktu/ })
      .first()
      .click();
    await page.getByText("Dane katalogowe", { exact: true }).click();
    await expect(dialog).toHaveClass(/ant-modal\b/);
    await expect(dialog).toContainText("Outlet");
    await expect(dialog.locator(".ant-modal-footer")).toContainText("Zapisz dane katalogowe");
  };
  await open();
  await button("Zapisz dane katalogowe").click();
  await expect(dialog.getByText("Uzupełnij pole.")).toBeVisible();
  await dialog.getByLabel("Kod dostawcy").fill("KOD-007");
  await dialog.getByLabel("Stan (szt.)").last().fill("0");
  await expect(dialog.getByText("Niski stan")).toBeVisible();
  await dialog.getByLabel("Lokalizacja").last().fill("A-5");
  await dialog.getByLabel("Hurt (PLN)").fill("25,70");
  await dialog.getByRole("combobox", { name: "Tagi" }).click();
  await page.locator(".ant-select-item-option").getByText("Wyprzedaż").click();
  await page.keyboard.press("Escape");
  await button("Zapisz dane katalogowe").click();
  await expect(page.getByText("Zapisano dane katalogowe.")).toBeVisible();
  await page.reload();
  await open();
  await expect(dialog.getByLabel("Kod dostawcy")).toHaveValue("KOD-007");
  await expect(dialog.getByLabel("Lokalizacja").last()).toHaveValue("A-5");
  await expect(dialog.getByLabel("Hurt (PLN)")).toHaveValue("25,70");
  await expect(dialog).toContainText("Wyprzedaż");
  await page.setViewportSize({ width: 390, height: 680 });
  await expect(dialog.getByRole("button", { name: "Anuluj" })).toBeInViewport();
  await expect(button("Zapisz dane katalogowe")).toBeInViewport();
  await button("Anuluj").click();
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("Archiwum i walidacja nazwy na telefonie", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/produkty/ustawienia");
  const add = page.getByRole("button", { name: /Dodaj katalog/ });
  await add.click();
  const name = page.getByRole("dialog").getByLabel("Nazwa", { exact: true });
  await name.fill("katalog główny");
  await page.getByText("Zapisz", { exact: true }).click();
  await expect(page.getByText(/Ta nazwa jest już używana/)).toBeVisible();
  await name.fill("Test");
  await page.getByText("Zapisz", { exact: true }).click();
  await expect(page.locator("tbody")).toContainText("Test");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByText("Archiwizuj", { exact: true }).click();
  await page
    .locator(".ant-popconfirm")
    .getByText("Archiwizuj", { exact: true })
    .click();
  await expect(page.locator("tbody")).not.toContainText("Test");
  await page.getByText("Archiwum", { exact: true }).click();
  await page.getByText("Przywróć").click();
  await expect(page.getByText("Archiwum jest puste")).toBeVisible();
});

test("Ograniczenie katalogu do wybranej grupy cenowej", async ({ page }) => {
  await page.goto("/admin/produkty/ustawienia");
  await page.getByRole("button", { name: "Edytuj", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Wybierz ustawienia dla tego katalogu").click();
  await dialog.getByRole("combobox", { name: "Dostępne ustawienia" }).click();
  await page
    .locator(".ant-select-item-option")
    .getByText("Cena podstawowa")
    .click();
  await page.keyboard.press("Escape");
  await dialog.getByText("Zapisz", { exact: true }).click();
  await expect(page.locator("tbody")).toContainText("Cena podstawowa");
  await page.getByText("Przejdź do produktów", { exact: false }).click();
  await expect(page).toHaveURL(/admin\/produkty\/lista/);
  await page
    .getByRole("button", { name: /Akcje produktu/ })
    .first()
    .click();
  await page.getByText("Dane katalogowe", { exact: true }).click();
  await expect(dialog.getByLabel("Cena podstawowa (PLN)")).toBeVisible();
  await expect(dialog.getByLabel("Stan (szt.)")).toHaveCount(0);
});

for (const width of [1440, 390]) {
  test(`Ustawienia produktów zachowują układ pierwszej klatki przy ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let resume!: () => void;
    const ready = new Promise<void>((resolve) => { resume = resolve; });
    await page.route(/\/ProductSettings\.tsx(?:\?|$)/, async (route) => {
      await ready;
      await route.continue();
    });
    const table = page.locator(".ant-card table").first();
    const layout = () => table.evaluate((el) => ({
      height: Math.round(el.getBoundingClientRect().height),
      columns: Array.from(el.querySelectorAll("th"), (cell) => cell.offsetWidth),
    }));
    try {
      await page.goto("/admin/produkty/ustawienia", { waitUntil: "commit" });
      await expect(table.locator(".ant-table-placeholder")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const first = await layout();
      resume();
      await expect(table.locator(".ant-table-row")).toBeVisible();
      await expect.poll(layout).toEqual(first);
    } finally {
      resume();
    }
  });
}
