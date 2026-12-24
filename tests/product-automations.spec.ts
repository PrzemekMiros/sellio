import { test, expect } from "@playwright/test";
test("Reguła magazynowa od konfiguracji po podgląd, zapis i historię", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const dialog = page.getByRole("dialog");
  const click = (name: RegExp) => page.getByRole("button", { name }).click();
  await page.goto("/demo/produkty/automatyczne-akcje");
  await click(/Dodaj akcję/);
  await dialog.getByLabel("Nazwa akcji").fill("Niski stan magazynowy");
  await click(/Dodaj warunek/);
  await dialog.getByLabel("Warunek 1 – wartość").fill("3");
  await dialog.getByLabel("Działanie 1 – wartość").fill("B-2");
  await click(/Zapisz akcję/);
  await expect(page.getByText("Aktywne: 1 / 1")).toBeVisible();
  await page.reload();
  await click(/Duplikuj/);
  await click(/Zapisz akcję/);
  await expect(page.getByText("Aktywne: 1 / 2")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Przenieś wyżej" }).last().click();
  await expect(
    page.locator("tbody tr").filter({ hasText: "(kopia)" }),
  ).toContainText("1. Niski");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/demo/produkty/lista");
  await page
    .getByRole("button", { name: /Akcje produktu/ })
    .first()
    .click();
  await page.getByText("Dane katalogowe", { exact: true }).click();
  await dialog.getByLabel("Stan (szt.)").fill("3");
  await click(/Sprawdź akcje bez zapisywania/);
  await expect(dialog).toContainText("B-2");
  await expect(dialog.getByLabel("Lokalizacja")).toHaveValue("");
  await click(/Zapisz dane katalogowe/);
  await expect(dialog.getByLabel("Lokalizacja")).toHaveValue("B-2");
  await dialog.getByText("Historia automatycznych akcji").click();
  await expect(dialog.locator("details")).toContainText(
    "Niski stan magazynowy",
  );
  expect(errors).toEqual([]);
});

test("Ręczna zmiana ceny z mnożnikiem dziesiętnym", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  const choose = async (name: string, text: string) => {
    await dialog
      .locator(".ant-select")
      .filter({
        has: page.getByRole("combobox", { name, exact: true }),
      })
      .click({ timeout: 5000 });
    await page
      .locator(".ant-select-item-option:visible")
      .filter({ hasText: text })
      .first()
      .click();
  };
  await page.goto("/demo/produkty/automatyczne-akcje");
  await page.getByRole("button", { name: /Dodaj akcję/ }).click();
  await dialog.getByLabel("Nazwa akcji").fill("Podwyżka 10%");
  await choose("Zdarzenie", "Uruchomienie ręczne");
  await choose("Działanie 1 – pole", "Cena podstawowa");
  await choose("Działanie 1 – operacja", "Pomnóż cenę");
  await dialog.getByLabel("Działanie 1 – wartość").fill("1,1");
  await dialog.getByText("Zapisz akcję").click();
  await expect(page.getByText("Aktywne: 1 / 1")).toBeVisible();
  await page.goto("/demo/produkty/lista");
  await page
    .getByRole("button", { name: /Akcje produktu/ })
    .first()
    .click();
  await page.getByText("Dane katalogowe", { exact: true }).click();
  const price = dialog.getByLabel("Cena podstawowa (PLN)");
  await price.fill("10,05");
  await choose("Akcja ręczna", "Podwyżka 10%");
  await dialog.getByText("Zapisz dane katalogowe").click();
  await expect(price).toHaveValue("11,06");
});

test("Edycja, wyszukiwanie, wstrzymanie i usunięcie reguły", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const button = (name: RegExp) => page.getByRole("button", { name });
  await page.goto("/demo/produkty/automatyczne-akcje");
  await button(/Dodaj akcję/).click();
  await dialog.getByLabel("Nazwa akcji").fill("Kompletacja");
  await dialog.getByLabel("Grupa").fill("Magazyn B");
  await expect(button(/Zapisz akcję/)).toBeDisabled();
  await dialog.getByLabel("Działanie 1 – wartość").fill("B-5");
  await button(/Zapisz akcję/).click();
  await button(/^Edytuj$/).click();
  await dialog.getByLabel("Działanie 1 – wartość").fill("B-6");
  await button(/Zapisz akcję/).click();
  await expect(page.locator("tbody")).toContainText("B-6");
  const search = page.getByLabel("Szukaj reguły");
  await search.fill("Magazyn A");
  await expect(page.getByText("Brak pasujących reguł")).toBeVisible();
  await search.fill("Magazyn B");
  await page.getByRole("switch", { name: "Aktywna: Kompletacja" }).click();
  await expect(page.getByText("Aktywne: 0 / 1")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Aktywne: 0 / 1")).toBeVisible();
  await button(/^Usuń$/).click();
  await page
    .locator(".ant-popconfirm")
    .getByRole("button", { name: "Usuń" })
    .click();
  await expect(page.getByText("Aktywne: 0 / 0")).toBeVisible();
});
