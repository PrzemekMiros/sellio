# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: messages-ux.spec.ts >> demo filters conversations, preserves drafts and simulates messages without marketplace calls
- Location: tests\messages-ux.spec.ts:43:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('.am-thread')
Expected: 3
Received: 4
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" locator('.am-thread') with timeout 5000ms
  - waiting for locator('.am-thread')
    14 × locator resolved to 4 elements
       - unexpected value "4"

```

# Page snapshot

```yaml
- generic [ref=e1]:
  - link "Przejdź do treści" [ref=e2] [cursor=pointer]:
    - /url: "#main"
  - complementary "Menu panelu" [ref=e3]:
    - generic [ref=e4]:
      - link "Sellnexo - pulpit" [ref=e5] [cursor=pointer]:
        - /url: /demo
        - generic [ref=e6]: s
        - generic [ref=e7]: sellnexo.
      - button "Zwiń menu boczne" [expanded] [ref=e8] [cursor=pointer]
    - navigation "Nawigacja główna" [ref=e12]:
      - menu [ref=e13]:
        - menuitem [ref=e14] [cursor=pointer]:
          - img "appstore" [ref=e15]
          - link "Strona główna" [ref=e19]:
            - /url: /demo
        - menuitem [ref=e20] [cursor=pointer]:
          - img "mail" [ref=e21]
          - link "Wiadomości" [ref=e25]:
            - /url: /demo/wiadomosci
        - menuitem "shopping Zamówienia" [ref=e26] [cursor=pointer]:
          - img "shopping" [ref=e27]
          - generic [ref=e30]: Zamówienia
        - menuitem [ref=e31] [cursor=pointer]:
          - img "box-plot" [ref=e32]
          - link "Pakowanie" [ref=e36]:
            - /url: /demo/pakowanie
        - menuitem [ref=e37] [cursor=pointer]:
          - img "truck" [ref=e38]
          - link "Przesyłki" [ref=e42]:
            - /url: /demo/przesylki
        - menuitem "box-plot Produkty" [ref=e43] [cursor=pointer]:
          - img "box-plot" [ref=e44]
          - generic [ref=e47]: Produkty
        - menuitem [ref=e48] [cursor=pointer]:
          - img "bar-chart" [ref=e49]
          - link "Analityka" [ref=e53]:
            - /url: /demo/analityka
        - menuitem "setting Ustawienia" [ref=e54] [cursor=pointer]:
          - img "setting" [ref=e55]
          - generic [ref=e58]: Ustawienia
        - menuitem [ref=e59] [cursor=pointer]:
          - img "history" [ref=e60]
          - link "Historia i logi" [ref=e64]:
            - /url: /demo/historia-i-logi
        - menuitem [ref=e65] [cursor=pointer]:
          - img "history" [ref=e66]
          - link "Centrum zadań" [ref=e70]:
            - /url: /demo/zadania
        - menuitem [ref=e71] [cursor=pointer]:
          - img "info-circle" [ref=e72]
          - link "Pomoc i kontakt" [ref=e77]:
            - /url: /demo/pomoc-i-kontakt
        - text: Marketplace
        - group [ref=e78]:
          - menuitem "tag Allegro" [ref=e79] [cursor=pointer]:
            - img "tag" [ref=e80]
            - generic [ref=e83]: Allegro
          - menuitem "shop eBay" [ref=e84] [cursor=pointer]:
            - img "shop" [ref=e85]
            - generic [ref=e88]: eBay
          - menuitem "shop OLX" [ref=e89] [cursor=pointer]:
            - img "shop" [ref=e90]
            - generic [ref=e93]: OLX
    - link "Użytkownicy — zarządzaj zespołem" [ref=e95] [cursor=pointer]:
      - /url: /demo/uzytkownicy
      - generic [ref=e99]:
        - strong [ref=e100]: Użytkownicy
        - generic [ref=e101]: Zarządzaj zespołem
  - generic [ref=e105]:
    - banner [ref=e106]:
      - generic [ref=e107]:
        - generic [ref=e108]: Przestrzeń robocza
        - generic [ref=e109]: /
        - generic [ref=e110]: Wiadomości Allegro
      - generic [ref=e112]:
        - generic [ref=e113]: Wersja demonstracyjna
        - button "Asystent AI" [ref=e117] [cursor=pointer]:
          - img "robot" [ref=e119]
        - generic [ref=e123]:
          - button "Powiadomienia" [ref=e124] [cursor=pointer]:
            - img "bell" [ref=e126]
          - superscript [ref=e129]
        - button "Włącz tryb ciemny" [ref=e131] [cursor=pointer]:
          - img "moon" [ref=e133]
        - separator [ref=e137]
        - generic [ref=e138]: Panel demonstracyjny
        - button "Menu konta" [ref=e141] [cursor=pointer]:
          - generic "Panel demonstracyjny" [ref=e142]: DEMO
    - main [ref=e144]:
      - region "Wiadomości od klientów" [ref=e146]:
        - generic [ref=e147]:
          - generic [ref=e148]:
            - tablist [ref=e149]:
              - generic [ref=e151]:
                - tab "Allegro 3" [selected] [ref=e153] [cursor=pointer]:
                  - generic [ref=e154]:
                    - generic [ref=e156]: Allegro
                    - superscript [ref=e158]:
                      - generic [ref=e159]: "3"
                - tab "eBay —" [ref=e162] [cursor=pointer]:
                  - generic [ref=e163]:
                    - generic [ref=e165]: eBay
                    - superscript [ref=e167]: —
            - generic [ref=e168]:
              - generic [ref=e169]: Demo
              - generic [ref=e170]: Przykładowe rozmowy. Odpowiedzi nie są wysyłane do klientów.
            - generic [ref=e171]:
              - button "Wybierz rozmowę" [ref=e172] [cursor=pointer]
              - generic [ref=e179]:
                - button "Poprzednia rozmowa" [disabled] [ref=e180]:
                  - generic:
                    - img "left"
                - button "Następna rozmowa" [ref=e181] [cursor=pointer]
                - button "Odśwież rozmowę" [ref=e187] [cursor=pointer]:
                  - img "reload" [ref=e189]
              - button "Nowa wiadomość" [ref=e192] [cursor=pointer]:
                - generic [ref=e198]: Nowa
          - tabpanel "Allegro 3" [ref=e201]:
            - region "Wiadomości klientów Allegro" [ref=e202]:
              - article [ref=e204]:
                - generic [ref=e205]:
                  - generic [ref=e206]:
                    - generic [ref=e207]: AN
                    - generic [ref=e209]:
                      - strong [ref=e212]: anna_kowalska
                      - generic [ref=e213]: Wymaga odpowiedzi
                  - generic [ref=e220]: 18 grudnia 2026
                  - generic [ref=e222]:
                    - generic [ref=e223]:
                      - generic [ref=e224]: anna_kowalska
                      - time [ref=e225]: 10:30
                    - generic [ref=e227]:
                      - 'generic "Język: Polski" [ref=e229]': PL
                      - paragraph [ref=e233]: Dzień dobry! Czy zamówienie zostanie wysłane jeszcze dzisiaj?
                - generic [ref=e235]:
                  - region "Zamówienia i produkty rozmówcy" [ref=e236]:
                    - button "collapsed Zamówienia i produkty" [ref=e239] [cursor=pointer]:
                      - img "collapsed" [ref=e241]
                      - generic [ref=e244]: Zamówienia i produkty
                  - generic [ref=e245]: Odpowiedź do anna_kowalska
                  - generic [ref=e246]:
                    - 'generic "Język: Polski" [ref=e248]': PL
                    - generic "Język rozmowy" [ref=e252] [cursor=pointer]:
                      - generic [ref=e254]:
                        - combobox "Język rozmowy" [ref=e256]
                        - generic "Rozpoznaj automatycznie" [ref=e257]
                  - textbox "Odpowiedź do anna_kowalska" [ref=e258]:
                    - /placeholder: Wpisz odpowiedź
                  - generic [ref=e260]:
                    - button "Załącz plik" [ref=e261] [cursor=pointer]:
                      - img "paper-clip" [ref=e263]
                    - button "Wstaw" [ref=e266] [cursor=pointer]
                    - button "Napisz z AI" [ref=e268] [cursor=pointer]
                    - button "Dodaj odpowiedź w demo" [disabled] [ref=e274]
  - dialog "Rozmowy" [ref=e276]:
    - generic [ref=e277]:
      - generic [ref=e280]:
        - generic [ref=e281]: Rozmowy
        - generic [aria-hidden] [ref=e282]: Allegro
      - button "Odśwież listę rozmów" [ref=e284] [cursor=pointer]:
        - img "reload" [ref=e286]
      - button "Zamknij" [ref=e289] [cursor=pointer]:
        - img "close" [ref=e290]
    - generic [ref=e293]:
      - generic [ref=e294]:
        - generic [ref=e295]:
          - img "search" [ref=e297]
          - textbox "Szukaj rozmówcy na tej stronie" [ref=e300]:
            - /placeholder: Szukaj na tej stronie…
        - radiogroup "Filtr rozmów" [ref=e302]:
          - generic [ref=e303]:
            - generic [ref=e304] [cursor=pointer]:
              - radio "Wszystkie" [checked]
              - generic "Wszystkie" [ref=e305]
            - generic [ref=e306] [cursor=pointer]:
              - radio "Nieprzeczytane"
              - generic "Nieprzeczytane" [ref=e307]
            - generic [ref=e308] [cursor=pointer]:
              - radio "Odpowiedz"
              - generic "Odpowiedz" [ref=e309]
        - status [ref=e310]: 4 z 4 rozmów na tej stronie
      - generic [ref=e311]:
        - button "AN anna_kowalska Wymaga odpowiedzi Nieprzeczytana wiadomość" [pressed] [ref=e312] [cursor=pointer]:
          - generic [ref=e313]: AN
          - generic [ref=e315]:
            - strong [ref=e316]: anna_kowalska
            - generic [ref=e317]: Wymaga odpowiedzi
          - generic "Nieprzeczytana wiadomość" [ref=e324]
        - button "MA marek_nowak Wymaga odpowiedzi Nieprzeczytana wiadomość" [ref=e329] [cursor=pointer]:
          - generic [ref=e330]: MA
          - generic [ref=e332]:
            - strong [ref=e333]: marek_nowak
            - generic [ref=e334]: Wymaga odpowiedzi
          - generic "Nieprzeczytana wiadomość" [ref=e341]
        - button "KA kasia_85 Wymaga odpowiedzi" [ref=e346] [cursor=pointer]:
          - generic [ref=e347]: KA
          - generic [ref=e349]:
            - strong [ref=e350]: kasia_85
            - generic [ref=e351]: Wymaga odpowiedzi
        - button "AL alex_uk Wymaga odpowiedzi Nieprzeczytana wiadomość" [ref=e361] [cursor=pointer]:
          - generic [ref=e362]: AL
          - generic [ref=e364]:
            - strong [ref=e365]: alex_uk
            - generic [ref=e366]: Wymaga odpowiedzi
          - generic "Nieprzeczytana wiadomość" [ref=e373]
```

# Test source

```ts
  1   | import { test, expect } from '@playwright/test';
  2   | 
  3   | test('eBay examples support local replies and keep drafts separate from Allegro', async ({ page }) => {
  4   |   const remoteRequests: string[] = [];
  5   |   page.on('request', request => { if (/\/v1\/admin\/(allegro|ebay|ai)\//.test(request.url())) remoteRequests.push(request.url()); });
  6   |   await page.goto('/demo/wiadomosci');
  7   |   await page.getByLabel('Odpowiedź do anna_kowalska').fill('Szkic Allegro');
  8   |   await page.getByRole('tab', { name: 'eBay', exact: true }).click();
  9   |   const ebay = page.getByRole('region', { name: 'Wiadomości klientów eBay', exact: true });
  10  |   await expect(ebay.locator('.am-message')).toHaveCount(3);
  11  |   await expect(ebay.locator('.am-history')).toContainText('GardenPro 40V');
  12  |   await expect(page.locator('.am-channel-toolbar .am-demo-note')).toContainText('Odpowiedzi nie są wysyłane do klientów.');
  13  |   await ebay.getByRole('combobox', { name: 'Język rozmowy' }).press('ArrowDown');
  14  |   await page.getByRole('option', { name: 'Bez tłumaczenia', exact: true }).click();
  15  |   await ebay.getByLabel('Odpowiedź do garden_fan_uk').fill('Thank you! This is a demo reply.');
  16  |   await ebay.getByRole('button', { name: 'Dodaj odpowiedź w demo' }).click();
  17  |   await expect(ebay.locator('.am-history')).toContainText('Thank you! This is a demo reply.');
  18  |   await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  19  |   const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  20  |   await expect(drawer.locator('.am-thread')).toHaveCount(5);
  21  |   await drawer.getByRole('button', { name: /outdoor_weekend/ }).click();
  22  |   await expect(ebay.locator('.am-history')).toContainText(/assembly instructions|instrukcj/);
  23  |   await page.getByRole('tab', { name: 'Allegro', exact: true }).click();
  24  |   await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toHaveValue('Szkic Allegro');
  25  |   expect(remoteRequests).toEqual([]);
  26  | });
  27  | 
  28  | test('workspace keeps its geometry through hydration', async ({ browser, page }) => {
  29  |   const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 1000 } });
  30  |   const initial = await context.newPage();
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
> 50  |   await expect(page.locator('.am-thread')).toHaveCount(3);
      |                                            ^ Error: expect(locator).toHaveCount(expected) failed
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
  131 |   await expect(page.getByLabel('Odpowiedź do kupujacy')).toBeVisible();
  132 |   await page.getByLabel('Odpowiedź do kupujacy').fill('Odpowiedź zachowana po błędzie');
  133 |   await page.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
  134 |   await expect(page.getByRole('alert')).toContainText('Przed ponowną wysyłką');
  135 |   await expect(page.getByLabel('Odpowiedź do kupujacy')).toHaveValue('Odpowiedź zachowana po błędzie');
  136 |   expect(sends).toBe(1);
  137 | });
  138 | 
```