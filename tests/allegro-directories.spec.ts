import { test, expect } from "@playwright/test";

test("Allegro: wybór domyślny, powiązanie produktu i nowy szkic", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name }).first();
  page.setDefaultTimeout(4500);
  await page.goto("/admin/allegro/cenniki-wysylek");
  await button("Szczegóły").click();
  await expect(page.getByText("Kurier", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Ustaw jako domyślny").click();
  await expect(page.getByText("Domyślny", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Domyślny", { exact: true })).toBeVisible();
  await page.goto("/admin/allegro/osoby-odpowiedzialne");
  await button("Ustaw jako domyślną").click();
  await expect(page.getByText("Domyślna", { exact: true })).toBeVisible();
  await page.goto("/admin/allegro/powiazania");
  await button("Dodaj powiązanie").click();
  const dialog = page.getByRole("dialog");
  const select = (name: string) =>
    dialog.getByRole("combobox", { name, exact: true });
  await select("Pozycje w magazynie").click();
  await select("Pozycje w magazynie").fill("Verona");
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: "OGROD-DEMO-001" })
    .click();
  await page.keyboard.press("Escape");
  await select("Cennik wysyłki").click();
  await page.getByTitle("Automaty paczkowe", { exact: true }).click();
  await select("Kategoria Allegro").click();
  await select("Kategoria Allegro").fill("12345");
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: "Krzesła ogrodowe" })
    .click();
  await button("Zapisz powiązania").click();
  await expect(dialog).toBeHidden();
  await expect(
    page.locator("tbody").getByText("Automaty paczkowe"),
  ).toBeVisible();
  await page.goto(
    "/admin/allegro/wystawianie?storeId=wp_local&productId=local-product",
  );
  const editor = page.locator('[data-product-id="local-product"]');
  await expect(editor).toContainText("Automaty paczkowe");
  await expect(editor).toContainText("Dom i ogród");
  await page.goto("/admin/allegro/powiazania");
  const row = page.locator("tbody tr").filter({ hasText: "Verona" });
  await row.getByTitle("Usuń").click();
  await page
    .locator(".ant-popconfirm")
    .getByRole("button", { name: "Usuń" })
    .click();
  await expect(row).toHaveCount(0);
  await expect(
    page.locator("tbody").getByText("Dostawa standardowa"),
  ).toBeVisible();
});

test("Allegro: listy mieszczą się na ekranie telefonu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [
    "cenniki-wysylek",
    "osoby-odpowiedzialne",
    "producenci-odpowiedzialni",
    "powiazania",
  ]) {
    await page.goto("/demo/allegro/" + path);
    await expect(
      page.getByText("Konto demonstracyjne", { exact: true }).first(),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    await expect
      .poll(() =>
        page
          .locator(".ant-table-content")
          .first()
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      )
      .toBe(true);
    if (path !== "powiazania") {
      const action = page
        .getByRole("button", { name: /Ustaw jako domyśln/ })
        .first();
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport({ ratio: 1 });
      await action.click();
      await expect(
        page.getByRole("button", { name: /Cofnij wybór/ }),
      ).toBeVisible();
    } else {
      await expect(
        page.getByRole("button", { name: "Edytuj powiązanie" }),
      ).toBeVisible();
    }
  }
});

test("Powiązania kategorii można edytować i filtrować", async ({ page }) => {
  await page.goto("/demo/allegro/powiazania");
  await page.getByRole("button", { name: "Dodaj powiązanie" }).click();
  const dialog = page.getByRole("dialog");
  const select = async (label: string, value: string) => {
    await dialog
      .locator(".ant-select-selector")
      .filter({
        has: page.getByRole("combobox", { name: label, exact: true }),
      })
      .click();
    await page
      .locator(".ant-select-item-option:visible")
      .getByText(value, { exact: true })
      .click();
  };
  await select("Przypisz do", "Kategoria");
  await select("Pozycje w magazynie", "Ogród · local-garden-category");
  await page.keyboard.press("Escape");
  await select("Cennik wysyłki", "Dostawa standardowa");
  await dialog.getByRole("button", { name: "Zapisz powiązania" }).click();
  const row = page.locator("tbody tr").filter({ hasText: "Ogród" });
  await expect(row).toContainText("Dostawa standardowa");
  await row.getByRole("button", { name: "Edytuj powiązanie" }).click();
  await select("Cennik wysyłki", "Automaty paczkowe");
  await dialog.getByRole("button", { name: "Zapisz powiązania" }).click();
  await expect(row).toContainText("Automaty paczkowe");
  await page
    .getByRole("textbox", { name: "Szukaj", exact: true })
    .fill("nieistniejąca");
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(row).toContainText("Automaty paczkowe");
});

test("Allegro: jeden widok ładowania przed hydracją i brak migania przy odświeżaniu", async ({
  page,
}) => {
  let resume!: () => void;
  const hydration = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/AllegroDirectories.tsx*", async (route) => {
    await hydration;
    await route.continue();
  });
  await page.goto("/admin/allegro/cenniki-wysylek", { waitUntil: "commit" });
  const shell = page.getByRole("status", {
    name: "Wczytywanie danych Allegro",
  });
  const search = page.getByPlaceholder("Szukaj cennika");
  let initialPosition;
  try {
    await expect(shell).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Odśwież cenniki/ }),
    ).toBeVisible();
    await expect(page.getByText(/Tryb demonstracyjny\. Zmiany/)).toBeVisible();
    await expect(search).toBeVisible();
    await expect(search).toBeDisabled();
    initialPosition = await search.boundingBox();
    await expect(page.locator(".ant-table")).toHaveCount(0);
    await expect(page.getByText(/Brak danych\. Dodaj/)).toHaveCount(0);
  } finally {
    resume();
  }
  const row = page.getByText("Dostawa standardowa", { exact: true });
  await expect(row).toBeVisible({ timeout: 15000 });
  await expect(shell).toHaveCount(0);
  await expect(search).toBeEnabled();
  expect(await search.boundingBox()).toEqual(initialPosition);
  await row.evaluate((element) =>
    element.setAttribute("data-before-refresh", "true"),
  );
  await page.getByRole("button", { name: /Odśwież cenniki/ }).click();
  await expect(
    page.getByRole("button", { name: /Odśwież cenniki/ }),
  ).toBeEnabled();
  await expect(row).toHaveAttribute("data-before-refresh", "true");
});

test("Kategorie Allegro, ulubione, parametry i przypisanie", async ({
  page,
}) => {
  await page.goto("/demo/allegro/kategorie-i-parametry");
  for (const name of ["Dom i ogród", "Meble ogrodowe"]) {
    await page
      .locator("tbody tr")
      .filter({ hasText: name })
      .getByRole("button", { name: "Podkategorie" })
      .click();
  }
  await page.getByRole("button", { name: "Dodaj do ulubionych" }).click();
  await page.reload();
  await page.getByRole("button", { name: /Ulubione \(1\)/ }).click();
  await page.getByRole("button", { name: "Parametry" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Kolor");
  await dialog.getByLabel("Szukaj parametru").fill("Kolor");
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  await dialog.getByText("Przypisz kategorię").click();
  await expect(dialog).toContainText("Krzesła ogrodowe");
  await dialog.getByRole("button", { name: "Zapisz powiązania" }).click();
  await expect(page.locator("tbody")).toContainText("Krzesła ogrodowe");
});
test("Domyślny producent przechodzi do nowego szkicu", async ({ page }) => {
  await page.goto("/demo/allegro/producenci-odpowiedzialni");
  await page.getByRole("button", { name: "Szczegóły" }).first().click();
  await expect(page.getByRole("dialog")).toContainText(
    "producent1@example.invalid",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Ustaw jako domyślny" })
    .first()
    .click();
  await expect(page.getByText("Domyślny", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Domyślny", { exact: true })).toBeVisible();
  await page.goto(
    "/demo/allegro/wystawianie?storeId=wp_local&productId=local-product",
  );
  await expect(
    page.locator(
      '[data-product-id="local-product"] input[data-field="responsibleProducerName"]',
    ),
  ).toHaveValue("Meble ogrodowe");
});

for (const [path, term, detail] of [
  ["cenniki-wysylek", "PACZKOWE", "Automat paczkowy"],
  ["osoby-odpowiedzialne", "gpsr1@", "Poznań"],
  ["producenci-odpowiedzialni", "Kraków", "Warsztat Demo"],
]) {
  test(
    "Wyszukiwanie, szczegóły i zmiana domyślnego wpisu – " + path,
    async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.goto("/demo/allegro/" + path);
      const search = page.getByRole("textbox", { name: "Szukaj", exact: true });
      const rows = page.locator("tbody tr.ant-table-row");
      await rows.first().getByText("Szczegóły").waitFor();
      await expect(
        page.getByRole("button", {
          name: /Zarządzaj w Allegro|Nowy cennik w Allegro/,
        }),
      ).toBeDisabled();
      await rows
        .first()
        .getByRole("button", { name: /Ustaw jako/ })
        .click();
      await expect(rows.first()).toContainText("Cofnij wybór");
      await search.fill(term);
      await expect(rows).toHaveCount(1);
      await rows.first().getByText("Szczegóły").click();
      await expect(page.getByRole("dialog")).toContainText(detail);
      await page.keyboard.press("Escape");
      await rows
        .first()
        .getByRole("button", { name: /Ustaw jako/ })
        .click();
      await expect(rows.first()).toContainText("Cofnij wybór");
      await search.fill("");
      await expect(page.getByText("Cofnij wybór")).toHaveCount(1);
      await page.getByText("Cofnij wybór").click();
      await expect(page.getByText("Cofnij wybór")).toHaveCount(0);
      await search.fill("name");
      await expect(page.getByText("Brak pasujących wyników")).toBeVisible();
      await page.getByText("Przejdź do powiązań", { exact: false }).click();
      await expect(page.getByText(/Dodaj pierwsze powiązanie/)).toBeVisible();
      expect(errors).toEqual([]);
    },
  );
}

test("Kategorie – wyszukiwanie, filtry wymagań, słownik i usuwanie ulubionych", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo/allegro/kategorie-i-parametry");
  await page.getByText("Motoryzacja", { exact: true }).waitFor();
  const search = page.getByLabel("Szukaj kategorii");
  await search.fill("lampy ogrodowe");
  const rows = page.locator("tbody tr.ant-table-row");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(["Lampy ogrodowe"]);
  await search.fill("12345");
  await expect(rows).toContainText(["Krzesła ogrodowe"]);
  await page.getByLabel("Dodaj do ulubionych").click();
  await page.getByRole("button", { name: "Parametry" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("tbody tr.ant-table-row")).toHaveCount(4);
  for (const [filter, label] of [
    ["Opcjonalne", "Waga"],
    ["Wymagane", "Kolor"],
  ]) {
    await dialog
      .locator(".ant-select")
      .filter({ has: page.getByLabel("Wymagalność") })
      .click();
    await page
      .locator(".ant-select-item-option:visible")
      .getByText(filter, { exact: true })
      .click();
    await expect(dialog.locator("tbody tr.ant-table-row")).toHaveCount(2);
    await expect(dialog).toContainText(label);
  }
  await dialog
    .getByRole("combobox", { name: "Wartości: Kolor" })
    .fill("czarny");
  await expect(page.locator(".ant-select-item-option:visible")).toContainText([
    "Czarny",
  ]);
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Zamknij", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("Usuń z ulubionych").click();
  await page.reload();
  await page.getByRole("button", { name: /Ulubione \(0\)/ }).click();
  await expect(page.getByText(/Oznacz kategorię gwiazdką/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("Dwie karty – ochrona przed nadpisaniem i odświeżenie powiązań", async ({
  page,
  context,
}) => {
  const second = await context.newPage();
  await page.goto("/demo/allegro/cenniki-wysylek");
  const rate = page.getByRole("button", { name: /Ustaw jako/ }).first();
  await expect(rate).toBeVisible();
  await second.goto("/demo/allegro/osoby-odpowiedzialne");
  const person = second.getByRole("button", { name: /Ustaw jako/ }).first();
  await expect(person).toBeVisible();
  await rate.click();
  await expect(page.getByText("Cofnij wybór")).toBeVisible();
  await person.click();
  await expect(second.getByText("Odśwież powiązania.")).toBeVisible();
  await second.getByRole("button", { name: /Odśwież osoby/ }).click();
  await expect(second.getByText("Odśwież powiązania.")).toBeHidden();
  await person.click();
  await expect(second.getByText("Cofnij wybór")).toBeVisible();
  await second.goto("/demo/allegro/powiazania");
  await expect(second.locator("tbody")).toContainText("Dostawa standardowa");
  await expect(second.locator("tbody")).toContainText("Dom i ogród");
});
