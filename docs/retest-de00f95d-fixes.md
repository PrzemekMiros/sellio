# Retest de00f95d — wyszukiwanie i dalsze strony Allegro

## Wyszukiwanie po nazwie lub SKU

Trzy testy z `Sellnexo-retest-de00f95d.zip` przed zmianą odtworzyły błędy:
liczniki 140 zamiast 120, 139 zamiast 119 oraz pierwszą stronę z 70 rekordami
przy limicie 50. Testy są teraz częścią `allegro-hidden-offers.test.ts`.

Lista ma jedną kolejność: najpierw wyniki po nazwie (lub ID dla frazy liczbowej),
następnie wyniki pasujące wyłącznie po dokładnym SKU. Offset i limit odnoszą
się do tej wspólnej listy. Ten sam identyfikator nie zwiększa licznika dwukrotnie.

Czytamy komplet wyników dla dokładnego SKU, a ich przecięcie z nazwą ustalamy
przez zapytania z `offer.id` w partiach po 100. Nie odtwarzamy wyszukiwarki
Allegro przez lokalne porównywanie tekstu i nie skanujemy całej listy wyników
po nazwie. Ogon SKU ma krótki cache z kluczem konta i kompletu filtrów.

## Kolejne strony z ukrytymi ofertami

Odczytane strony natywne mają cache na 30 sekund, maksymalnie 500 wpisów,
z oddzielnymi kluczami konta i filtrów. Równoczesne odczyty tego samego klucza
współdzielą żądanie. Pierwszą stronę natywną każdego przebiegu nadal czytamy:
zmiana jej kolejności, statusów lub licznika wyznacza nowy zakres cache.
Ukrywanie i kolejkę publikacji stosujemy po odczycie, więc zmiana tych lokalnych
zbiorów nie wymaga użycia starej listy widocznych ofert.

Symulacja 10 000 ofert, jednej ukrytej pozycji, kolejnego przeglądania stron
po 50 rekordów w czasie życia cache:

| Strona | API przy przejściu kolejno | Pierwszy skok, pusty cache |
| --- | ---: | ---: |
| 1 | 2 | 2 |
| 101 | 1 | 52 |
| 199 | 1 | 101 |

Na całej ścieżce kolejnego przeglądania test wymaga maksymalnie 2 wywołań
na stronę i sprawdza komplet 9999 unikalnych ofert w prawidłowej kolejności.
Gdy ukryte rekordy nie pasują do zapytania, od razu używamy offsetu Allegro.

**Ograniczenia:** cache jest lokalny dla procesu. Pierwszy odległy skok,
wygaśnięcie lub utrata cache nadal wymagają odczytania prefiksu. To nie jest
trwały indeks ani pełne rozwiązanie kosztu zimnego odczytu. Zmiany wewnątrz
wcześniej zapisanych stron, które nie zmieniają pierwszej strony ani licznika,
mogą być widoczne dopiero po upływie TTL. Allegro nie zapewnia tu transakcyjnego
snapshotu całej paginowanej listy. Dla stale szybkich zimnych skoków potrzebny
jest osobny trwały indeks ofert z synchronizacją zmian.

## Weryfikacja i wdrożenie

- `npm run test:allegro` obejmuje testy z paczki, wielostronicowy SKU,
  częściowe przecięcie zbiorów, filtry i konta, limit strony, kolejność,
  zmianę statusu oraz wygaśnięcie cache.
- `npm run check` sprawdza typy aplikacji.
- Ta zmiana nie dodaje migracji. Nadal wymagana jest wcześniejsza migracja
  `20261220160000_hidden_offers_cleanup.sql`. Ten retest nie potwierdza jej
  wykonania na produkcji.
- Wyniki dotyczą lokalnego symulatora API, nie czasu odpowiedzi produkcji.
