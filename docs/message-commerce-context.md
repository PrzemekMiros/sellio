# Zamówienia i produkty przy rozmowie

Wspólny panel Allegro i eBay pokazuje sekcję „Zamówienia i produkty” nad polem
odpowiedzi. Można ją zwinąć. Ładowanie i błędy zamówień nie blokują pisania wiadomości.
Zmiana rozmowy usuwa poprzedni kontekst i anuluje oczekujące żądanie. Dane demonstracyjne
są oznaczone i nie korzystają z kont marketplace.

`GET /v1/admin/{allegro|ebay}/messaging-context` wymaga uwierzytelnienia i dostępu
do aktywnej organizacji. Właściciel integracji jest ustalany na serwerze. Klient
przekazuje `threadId`, `offset` oraz dla eBay `conversationOffset` strony rozmów.
Login kupującego oraz identyfikatory ofert pochodzą z odpowiedzi marketplace,
nie z parametrów klienta ani tekstu wiadomości. Wyłączona synchronizacja produktów
nie blokuje tego odczytu. Nie powstają lokalne zamówienia ani zapisy w marketplace.

## Allegro

Odczyt wątku ustala kupującego. `relatesTo.order` i `relatesTo.offer` z ostatnich
20 wiadomości wyznaczają bezpośrednie powiązania. Panel odczytuje zamówienia przez
`GET /order/checkout-forms?buyer.login=...` po 20 pozycji. Pierwsza strona dodatkowo
odczytuje do 5 wskazanych zamówień i ofert; zamówienie musi mieć tego samego kupującego.
Bezpośrednie powiązania oznaczamy „Z rozmowy”; pozostałe są zakupami rozmówcy.
Przycisk pozwala pobierać kolejne zamówienia. Brak uprawnień lub niedostępna oferta
wyświetla ostrzeżenie, a nie informację o braku zakupów.

## eBay

Message API zwraca referencję `LISTING` w liście rozmów, bez referencji zamówienia.
Serwer ponownie odczytuje wskazaną stronę i wyszukuje rozmowę; jeżeli przesunęła się
między stronami, prosi o odświeżenie listy. Produkt odczytujemy przez Trading `GetItem`,
sprawdzając sprzedawcę; działa to także dla ofert spoza Inventory API.

Fulfillment API nie oferuje filtra po kupującym. Pobieramy stronę do 200 zamówień sklepu
z ostatnich 90 dni i pokazujemy wyłącznie dokładnie pasujący login rozmówcy.
„Przeszukaj kolejne zamówienia” sprawdza następne strony. Dopóki są kolejne strony,
brak wyników jest opisany jako brak w sprawdzonej części listy. Zamówienia nie są
oznaczane jako bezpośrednio powiązane z rozmową. API nie zwraca adresów, telefonu,
e-maila ani innych niepotrzebnych danych kupującego do tego panelu.

## Weryfikacja

- `node --experimental-strip-types --test tests/message-commerce-context.test.ts`
- `npm run test:ebay` oraz `npm run test:admin-api`
- `npx playwright test --config playwright.message-context.config.ts`
- `npm run check`

Zmiana wymaga wdrożenia API i frontendu, bez migracji bazy. Testy korzystają z atrap
API; nie potwierdzają uprawnień ani wyników na rzeczywistym koncie klienta.

Źródła kontraktów:
- https://developer.allegro.pl/swagger.yaml (`MessageRelatedObject`, `Thread`, checkout-forms)
- https://developer.ebay.com/api-docs/master/commerce/message/openapi/3/commerce_message_v1_oas3.json
- https://developer.ebay.com/api-docs/master/sell/fulfillment/openapi/3/sell_fulfillment_v1_oas3.json
- https://developer.ebay.com/devzone/xml/docs/reference/ebay/GetItem.html
