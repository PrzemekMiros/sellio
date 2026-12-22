# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: messages-ux.spec.ts >> failed sends retain the draft and never retry automatically
- Location: tests\messages-ux.spec.ts:112:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByLabel('Odpowiedź do kupujacy')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByLabel('Odpowiedź do kupujacy') with timeout 5000ms
  - waiting for getByLabel('Odpowiedź do kupujacy')

```

```yaml
- link "Przejdź do treści":
  - /url: "#main"
- complementary "Menu panelu":
  - link "Sellnexo - pulpit":
    - /url: /admin
    - text: s sellnexo.
  - button "Zwiń menu boczne" [expanded]
  - navigation "Nawigacja główna":
    - menu:
      - menuitem "appstore Strona główna":
        - img "appstore"
        - link "Strona główna":
          - /url: /admin
      - menuitem "mail Wiadomości":
        - img "mail"
        - link "Wiadomości":
          - /url: /admin/wiadomosci
      - menuitem "shopping Zamówienia":
        - img "shopping"
        - text: Zamówienia
      - menuitem "box-plot Pakowanie":
        - img "box-plot"
        - link "Pakowanie":
          - /url: /admin/pakowanie
      - menuitem "truck Przesyłki":
        - img "truck"
        - link "Przesyłki":
          - /url: /admin/przesylki
      - menuitem "box-plot Produkty":
        - img "box-plot"
        - text: Produkty
      - menuitem "bar-chart Analityka":
        - img "bar-chart"
        - link "Analityka":
          - /url: /admin/analityka
      - menuitem "setting Ustawienia":
        - img "setting"
        - text: Ustawienia
      - menuitem "history Historia i logi":
        - img "history"
        - link "Historia i logi":
          - /url: /admin/historia-i-logi
      - menuitem "history Centrum zadań":
        - img "history"
        - link "Centrum zadań":
          - /url: /admin/zadania
      - menuitem "info-circle Pomoc i kontakt":
        - img "info-circle"
        - link "Pomoc i kontakt":
          - /url: /admin/pomoc-i-kontakt
      - text: Marketplace
      - group:
        - menuitem "tag Allegro":
          - img "tag"
          - text: Allegro
        - menuitem "shop eBay":
          - img "shop"
          - text: eBay
        - menuitem "shop OLX":
          - img "shop"
          - text: OLX
  - link "Użytkownicy — zarządzaj zespołem":
    - /url: /admin/uzytkownicy
    - strong: Użytkownicy
    - text: Zarządzaj zespołem
- banner:
  - text: Przestrzeń robocza / Wiadomości Allegro Wersja demonstracyjna
  - button "Asystent AI":
    - img "robot"
  - button "Powiadomienia":
    - img "bell"
  - superscript
  - button "Włącz tryb ciemny":
    - img "moon"
  - separator
  - text: Podgląd lokalny
  - button "Menu konta": DEV
- main:
  - region "Wiadomości od klientów":
    - tablist:
      - tab "Allegro 3" [selected]:
        - text: Allegro
        - superscript: "3"
      - tab "eBay —":
        - text: eBay
        - superscript: —
    - text: Demo Przykładowe rozmowy. Odpowiedzi nie są wysyłane do klientów.
    - button "Wybierz rozmowę"
    - button "Poprzednia rozmowa" [disabled]:
      - img "left"
    - button "Następna rozmowa"
    - button "Odśwież rozmowę":
      - img "reload"
    - button "Nowa wiadomość": Nowa
    - tabpanel "Allegro 3":
      - region "Wiadomości klientów Allegro":
        - article:
          - text: AN
          - strong: anna_kowalska
          - text: Wymaga odpowiedzi 18 grudnia 2026 anna_kowalska
          - time: 10:30
          - text: PL
          - paragraph: Dzień dobry! Czy zamówienie zostanie wysłane jeszcze dzisiaj?
          - region "Zamówienia i produkty rozmówcy":
            - button "collapsed Zamówienia i produkty":
              - img "collapsed"
              - text: Zamówienia i produkty
          - text: Odpowiedź do anna_kowalska PL
          - combobox "Język rozmowy"
          - text: Rozpoznaj automatycznie
          - textbox "Odpowiedź do anna_kowalska":
            - /placeholder: Wpisz odpowiedź
          - button "Załącz plik":
            - img "paper-clip"
          - button "Wstaw"
          - button "Napisz z AI"
          - button "Dodaj odpowiedź w demo" [disabled]
```

# Test source

```ts
  31  |   await initial.goto('http://localhost:4321/demo/wiadomosci');
  32  |   const before = await initial.locator('.am-workspace').boundingBox();
  33  |   await page.setViewportSize({ width: 1440, height: 1000 });
  34  |   await page.goto('/demo/wiadomosci');
  35  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toBeVisible();
  36  |   const after = await page.locator('.am-workspace').boundingBox();
  37  |   expect(before).not.toBeNull();
  38  |   expect(after).not.toBeNull();
  39  |   for (const axis of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after![axis] - before![axis])).toBeLessThan(3);
  40  |   await context.close();
  41  | });
  42  | 
  43  | test('demo filters conversations, preserves drafts and simulates messages without marketplace calls', async ({ page }) => {
  44  |   const requests: string[] = [];
  45  |   page.on('request', request => { if (request.url().includes('/allegro/messaging/')) requests.push(request.url()); });
  46  |   await page.goto('/demo/wiadomosci');
  47  |   const allegro = page.getByRole('region', { name: 'Wiadomości klientów Allegro', exact: true });
  48  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toBeVisible();
  49  |   await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  50  |   await expect(page.locator('.am-thread')).toHaveCount(3);
  51  |   await page.locator('.am-filters .ant-segmented-item-label').filter({ hasText: 'Nieprzeczytane' }).click();
  52  |   await expect(page.locator('.am-thread')).toHaveCount(2);
  53  |   await page.locator('.am-filters .ant-segmented-item-label').filter({ hasText: 'Wszystkie' }).click();
  54  |   await page.getByLabel('Szukaj rozmówcy na tej stronie').fill('nieistniejacy');
  55  |   await expect(page.getByText('Brak pasujących rozmów na tej stronie')).toBeVisible();
  56  |   await page.getByRole('button', { name: 'Wyczyść filtry' }).click();
  57  |   await page.getByRole('button', { name: /anna_kowalska/ }).click();
  58  |   const sentBeforeAI = await page.locator('.am-message-own').count();
  59  |   await page.getByRole('button', { name: 'Napisz z AI' }).click();
  60  |   await expect(page.locator('.am-message-own')).toHaveCount(sentBeforeAI);
  61  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toHaveValue(/Dziękuję za wiadomość/);
  62  |   await expect(page.getByText('AI przygotowało szkic. Sprawdź treść przed wysłaniem.')).toBeVisible();
  63  |   await page.getByLabel('Odpowiedź do anna_kowalska').fill('Szkic odpowiedzi');
  64  |   await page.getByRole('button', { name: 'Następna rozmowa' }).click();
  65  |   await expect(page.getByLabel('Odpowiedź do marek_nowak')).toHaveValue('');
  66  |   await page.getByLabel('Odpowiedź do marek_nowak').fill('Drugi szkic');
  67  |   await page.getByRole('button', { name: 'Poprzednia rozmowa', exact: true }).click();
  68  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toHaveValue('Szkic odpowiedzi');
  69  |   await page.getByRole('tab', { name: 'eBay', exact: true }).click();
  70  |   await page.getByRole('tab', { name: 'Allegro', exact: true }).click();
  71  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toHaveValue('Szkic odpowiedzi');
  72  |   await page.getByLabel('Odpowiedź do anna_kowalska').press('Control+Enter');
  73  |   await expect(allegro.locator('.am-message-own')).toContainText('Szkic odpowiedzi');
  74  |   await expect(page.locator('#am-reply')).toHaveValue('');
  75  |   await page.getByRole('button', { name: /Nowa wiadomość/ }).click();
  76  |   await page.getByRole('button', { name: 'Użyj przykładowego zamówienia' }).click();
  77  |   await page.getByLabel('Wiadomość', { exact: true }).fill('Nowa rozmowa demonstracyjna');
  78  |   await page.getByRole('button', { name: 'Dodaj wiadomość w demo' }).click();
  79  |   await expect(page.getByRole('dialog', { name: 'Nowa wiadomość do kupującego' })).not.toBeVisible();
  80  |   await expect(allegro.locator('.am-history')).toContainText('Nowa rozmowa demonstracyjna');
  81  |   expect(requests).toEqual([]);
  82  | });
  83  | 
  84  | test('responsive light and dark layouts keep the composer usable', async ({ page }) => {
  85  |   const errors: string[] = [];
  86  |   page.on('pageerror', error => errors.push(error.message));
  87  |   await page.goto('/demo/wiadomosci');
  88  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toBeVisible();
  89  |   for (const mode of ['light', 'dark']) {
  90  |     await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
  91  |     for (const width of [1440, 768, 375]) {
  92  |       await page.setViewportSize({ width, height: 1000 });
  93  |       await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  94  |     }
  95  |   }
  96  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toBeVisible();
  97  |   await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  98  |   await page.getByRole('button', { name: 'Następna rozmowa' }).click();
  99  |   await expect(page.getByLabel('Odpowiedź do marek_nowak')).toBeVisible();
  100 |   await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  101 |   await expect(page.getByLabel('Szukaj rozmówcy na tej stronie')).toBeVisible();
  102 |   await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  103 |   await page.getByRole('dialog', { name: 'Rozmowy', exact: true }).getByRole('button', { name: 'Zamknij', exact: true }).click();
  104 |   await page.setViewportSize({ width: 375, height: 900 });
  105 |   expect(await page.locator('.am-composer').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
  106 |   await page.getByRole('button', { name: /Nowa wiadomość/ }).click();
  107 |   await expect(page.getByRole('dialog')).toBeVisible();
  108 |   await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  109 |   expect(errors).toEqual([]);
  110 | });
  111 | 
  112 | test('failed sends retain the draft and never retry automatically', async ({ page }) => {
  113 |   // Keep the local shell, exercise the real component API branch with test responses.
  114 |   await page.route('**/src/components/AllegroMessages.tsx*', async route => {
  115 |     const response = await route.fetch();
  116 |     await route.fulfill({ response, body: (await response.text()).replaceAll('isLocalPreview()', 'false') });
  117 |   });
  118 |   await page.route('**/src/lib/auth.ts*', async route => {
  119 |     const response = await route.fetch();
  120 |     await route.fulfill({ response, body: (await response.text()).replace('async function authenticatedFetch(url, init = {}) {', 'async function authenticatedFetch(url, init = {}) { return fetch(url, init);') });
  121 |   });
  122 |   let sends = 0;
  123 |   await page.route('**/v1/admin/**', async route => {
  124 |     const request = route.request();
  125 |     if (request.url().includes('/message-translations')) return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
  126 |     if (!request.url().includes('/messaging/')) return route.fulfill({ json: {} });
  127 |     if (request.method() === 'POST') { sends++; return route.fulfill({ status: 502, json: { error: 'Nie udało się potwierdzić wysyłki.' } }); }
  128 |     return route.fulfill({ json: request.url().includes('/messages?') ? { messages: [{ id: 'm1', text: 'Pytanie klienta', createdAt: '2026-12-18T10:00:00Z', author: { login: 'kupujacy' } }] } : { threads: [{ id: 't1', interlocutor: { login: 'kupujacy' }, read: false }] } });
  129 |   });
  130 |   await page.goto('/admin/wiadomosci');
> 131 |   await expect(page.getByLabel('Odpowiedź do kupujacy')).toBeVisible();
      |                                                          ^ Error: expect(locator).toBeVisible() failed
  132 |   await page.getByLabel('Odpowiedź do kupujacy').fill('Odpowiedź zachowana po błędzie');
  133 |   await page.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
  134 |   await expect(page.getByRole('alert')).toContainText('Przed ponowną wysyłką');
  135 |   await expect(page.getByLabel('Odpowiedź do kupujacy')).toHaveValue('Odpowiedź zachowana po błędzie');
  136 |   expect(sends).toBe(1);
  137 | });
  138 | 
```