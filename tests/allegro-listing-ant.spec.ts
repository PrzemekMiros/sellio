import { confirmListingSettings } from './allegro-listing-settings';
﻿import { test, expect } from "@playwright/test";
for (const mode of ["light", "dark"]) {
  test(`Ant listing edits, bulk updates and saved drafts work in ${mode}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.addInitScript((mode) => {
      localStorage.setItem("sellio-admin-theme", mode);
      if (!sessionStorage.getItem("listing-ant-seeded")) {
        sessionStorage.setItem("listing-ant-seeded", "true");
        localStorage.setItem(
          "sellnexo-public-demo-v2",
          JSON.stringify({
            store: {
              id: "local-store",
              external_id: "wp_local",
              name: "Sklep testowy",
              credentials: { backend_url: location.origin },
            },
            products: ["lamp", "chair"].map((id, i) => ({
              id,
              name: i ? "Krzesło testowe" : "Lampa testowa",
              sku: id,
              price: "100.00",
              stock_quantity: 5,
              description: "Opis produktu testowego",
              images: [{ url: "https://example.com/product.jpg" }],
              categories: [],
            })),
            allegroDrafts: [],
            allegroCategoryParameters: {
              "123": [
                {
                  id: "44",
                  name: "Kolor",
                  type: "dictionary",
                  required: true,
                  dictionary: [{ id: "red", value: "Czerwony" }],
                },
              ],
            },
          }),
        );
      }
    }, mode);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/demo/allegro/wystawianie");
    await page
      .getByRole("textbox", { name: "Filtruj produkty", exact: true })
      .fill("testow");
    const checks = page.locator('.ant-table-tbody input[type="checkbox"]');
    await expect(checks).toHaveCount(2);
    await checks.nth(0).check();
    await checks.nth(1).check();
    await page
      .getByRole("button", { name: "Wystaw zaznaczone (formularz)" })
      .click();
    await page
      .getByRole("button", { name: "Przejdź do formularza wystawiania" })
      .click();
    await expect(page.locator("[data-product-id]")).toHaveCount(2);
    await page
      .getByRole("button", { name: "Wypełnij parametry w ofertach" })
      .click();
    await page.locator("[data-bulk] [name=category]").fill("123");
    await page.locator("[data-bulk] [name=percent]").fill("10");
    await page
      .locator("[data-bulk]")
      .getByRole("button", { name: "Zastosuj", exact: true })
      .click();
    await expect(
      page.locator("[data-product-id=lamp] input[data-field=price]"),
    ).toHaveValue("110.00");
    const card = page.locator("[data-product-id=lamp]");
    await card.getByText("Parametry i dane oferty", { exact: true }).click();
    await card
      .getByRole("textbox", { name: "Tytuł oferty", exact: true })
      .fill("Nowy tytuł lampy testowej");
    await card.getByRole("combobox", { name: "Kolor", exact: true }).click();
    await page.getByTitle("Czerwony", { exact: true }).click();
    await page
      .getByRole("textbox", {
        name: "Producent odpowiedzialny (GPSR) — wszystkie oferty",
      })
      .fill("Producent testowy");
    await page
      .getByRole("textbox", {
        name: "Informacje o bezpieczeństwie",
        exact: true,
      })
      .fill("Instrukcja bezpieczeństwa");
    await page
      .getByRole("button", { name: "Zapisz szkice", exact: true })
      .click();
    await expect(page.locator("[data-save-state]")).toHaveText(
      "Zapisano w lokalnym podglądzie",
    );
    const saved = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("sellnexo-public-demo-v2")!)
          .allegroDrafts,
    );
    expect(saved).toHaveLength(2);
    expect(saved.find((d: any) => d.productId === "lamp")).toMatchObject({
      title: "Nowy tytuł lampy testowej",
      price: "110.00",
      categoryId: "123",
      responsibleProducerName: "Producent testowy",
      safetyInformation: "Instrukcja bezpieczeństwa",
      parameters: [{ id: "44", valuesIds: ["red"] }],
    });
    await card
      .getByRole("textbox", { name: "Tytuł oferty", exact: true })
      .fill("Druga zmiana tytułu lampy");
    await page
      .getByRole("button", { name: "Zapisz szkice", exact: true })
      .click();
    await expect(page.locator("[data-save-state]")).toHaveText(
      "Zapisano w lokalnym podglądzie",
    );
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`editor-${mode}-${width}.png`),
      });
    }
    await page.reload();
    await page
      .getByRole("textbox", { name: "Filtruj produkty", exact: true })
      .fill("Lampa testowa");
    await page
      .getByRole("button", { name: "Formularz wystawiania", exact: true })
      .first()
      .click();
    await confirmListingSettings(page);
    await page
      .locator("[data-product-id=lamp]")
      .getByText("Parametry i dane oferty", { exact: true })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Tytuł oferty", exact: true }),
    ).toHaveValue("Druga zmiana tytułu lampy");
    await expect(
      page.locator("[data-product-id=lamp] input[data-field=price]"),
    ).toHaveValue("110.00");
    await page
      .getByRole("textbox", { name: "Tytuł oferty", exact: true })
      .fill("Niezapisany tytuł");
    await page
      .getByRole("button", { name: "Wróć do produktów", exact: true })
      .click();
    const confirmation = page
      .getByRole("dialog")
      .filter({ hasText: "Potwierdź operację" });
    await expect(confirmation).toBeVisible();
    await confirmation
      .getByRole("button", { name: "Anuluj", exact: true })
      .click();
    await expect(page.locator("[data-editor]")).toBeVisible();
    await page
      .getByRole("button", { name: "Wróć do produktów", exact: true })
      .click();
    await confirmation
      .getByRole("button", { name: "Potwierdź", exact: true })
      .click();
    await expect(page.locator("[data-catalog]")).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test("cancelling single product settings keeps the catalog and forgets the previous row", async ({ page }) => {
  await page.goto("/demo/allegro/wystawianie");
  const buttons = page.getByRole("button", { name: "Formularz wystawiania", exact: true });
  await buttons.first().click();
  const dialog = page.getByRole("dialog", { name: "Ustawienia wystawiania" });
  await dialog.getByRole("button", { name: "Anuluj" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-allegro-listing] [data-editor]")).toBeHidden();
  const id = await page.locator("[data-allegro-table] tr.ant-table-row").nth(1).getAttribute("data-row-key");
  await buttons.nth(1).click();
  await confirmListingSettings(page);
  await expect(page.locator("[data-offer-cards] [data-product-id]")).toHaveAttribute("data-product-id", id!);
});

test("category search selects by name or ID, loads parameters and saves the ID", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("category-seeded")) return;
    sessionStorage.setItem("category-seeded", "true");
    localStorage.setItem("sellnexo-public-demo-v2", JSON.stringify({
      store: { id: "local-store", external_id: "wp_local", name: "Sklep", credentials: {} }, products: [],
      allegroCategoryParameters: {
        "9876": [{ id: "44", name: "Kolor lampy", type: "string" }],
        "12345": [{ id: "45", name: "Producent części", type: "dictionary", required: true,
          dictionary: [{ id: "45_1", value: "nieznany producent" }, { id: "45_2", value: "Bosch" }] }],
      },
    }));
  });
  await page.goto("/demo/allegro/wystawianie");
  await page.getByRole("button", { name: "Formularz wystawiania", exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByText("Parametry i dane oferty", { exact: true }).click();
  const field = page.getByRole("combobox", { name: "Kategoria Allegro", exact: true });
  await field.fill("lampy");
  await expect(page.getByRole("option", { name: /Lampy/ })).toHaveCount(2);
  await page.getByRole("option", { name: /Lampy ogrodowe/ }).click();
  await expect(page.locator("[data-field=categoryId]")).toContainText("Lampy ogrodowe");
  await expect(page.getByText("Kolor lampy", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await field.fill("12345");
  await page.getByRole("option", { name: /Krzesła ogrodowe/ }).click();
  await expect(page.getByText("Kolor lampy", { exact: true })).toHaveCount(0);
  const manufacturer = page.getByRole("combobox", { name: "Producent części", exact: true });
  await expect(manufacturer).toBeVisible();
  await page.locator("[data-check]").click();
  const feedback = page.locator("[data-offer-feedback]");
  await expect(feedback).toContainText("Producent części — Wybierz wartość z listy.");
  await expect(page.getByText("Wybierz wartość z listy.", { exact: true })).toBeVisible();
  await manufacturer.fill("osc");
  const options = page.locator(".ant-select-dropdown:visible .ant-select-item-option-content");
  await expect(options).toHaveText(["Bosch"]);
  await manufacturer.press("Enter");
  await expect(page.locator('.ant-select[aria-label="Producent części"]')).toContainText("Bosch");
  await page.locator("[data-check]").click();
  await expect(feedback).not.toContainText("Producent części");
  await expect(page.getByText("Wybierz wartość z listy.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Zapisz szkice", exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("sellnexo-public-demo-v2")!).allegroDrafts?.[0]?.categoryId)).toBe("12345");
  await page.reload();
  await page.getByRole("button", { name: "Formularz wystawiania", exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByText("Parametry i dane oferty", { exact: true }).click();
  await expect(page.locator("[data-field=categoryId]")).toContainText("Krzesła ogrodowe");
  await expect(page.locator('.ant-select[aria-label="Producent części"]')).toContainText("Bosch");
});
