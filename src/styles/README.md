# Style Sellnexo

## Podział odpowiedzialności

- **Tailwind w TSX/Astro:** układ, odstępy, szerokości, przewijanie i responsywność.
  Zachowuj klasy używane przez logikę i testy, ale usuwaj zastąpione deklaracje CSS.
- **`components/ui/admin-theme.ts` przez `AdminAntProvider`:** wygląd kontrolek
  Ant Design, ich kolory, obramowania i stany. Standard `middle` ma 42 px wysokości,
  font 14 px i promień 7 px. Lokalne warianty definiuj przez `ConfigProvider`.
- **CSS:** paleta, powłoka Sellnexo, logo, dymki wiadomości, edytor treści, wydruki,
  animacje, portale względem bocznego menu i fallback przed hydratacją.

Nie dodawaj nowego arkusza dla ekranu, którego układ da się opisać Tailwindem,
a wygląd kontrolek tokenami. Nie twórz plików służących wyłącznie do importowania
kilku kolejnych plików. Zmiana liczby plików nie zastępuje usuwania zbędnych reguł.

## Pozostawione arkusze

`palette.css` jest źródłem kolorów. `admin-utilities.css` włącza Tailwind.
`admin-tokens.css` zawiera zmienne powłoki i most do starszych kontrolek HTML.
`global.css` i `admin-theme.css` zachowują reguły powłoki oraz formularzy natywnych.
Ich kolejność w `AdminLayout.astro` jest istotna dla kaskady.

`product-editor.css`, `allegro-listing.css` i pozostałe arkusze funkcjonalne
zawierają wyjątki właściwe dla tych interfejsów. Strona publiczna ma oddzielne
arkusze (m.in. `landing.css`, `hero.css`, `features.css` i style poradników).
Publiczne layouty nie korzystają z panelowego wejścia Tailwinda.

Usunięto katalogi po mechanicznym podziale `global/`, `admin-theme/`,
`product-editor/`, `allegro-listing/` i `landing/`. Reguły, które nadal są
potrzebne, zachowują wcześniejszą kolejność w arkuszu funkcjonalnym.
Małe arkusze historii, zespołu, zadań, autorespondera, design systemu i listy
zamówień zastąpiły klasy Tailwind oraz wspólny motyw Ant Design.

Usunięto również `account-settings.css` i `ai-description-settings.css`.
Ustawienia konta, generatora AI i Email responder korzystają z `SettingsUI.tsx`:
tokeny przez `SettingsProvider`, a układ przez Tailwind i sloty `SettingsCard`.
Układ pakowania i formatowanie dokumentów do druku są opisane klasami Tailwind.
Wspólny motyw zachowuje jedynie izolację wydruku od pozostałej części aplikacji.

## Zasady utrzymania

- Nie dopisuj poprawek na końcu globalnego arkusza: popraw źródłową regułę.
- Nie styluj generowanych klas `css-dev-only-*`.
- Reguły natywnych pól HTML muszą wykluczać wewnętrzne pola Ant Design.
- Do slotów Ant Design używaj dostępnego `classNames`; warianty potomków Tailwind
  stosuj tylko tam, gdzie komponent nie udostępnia odpowiedniego slotu.
- Przy migracji uwzględnij pierwszeństwo nieuwarstwionego CSS nad utilities.
  Nie zastępuj usuniętego arkusza serią kolejnych nadpisań `!important`.
- Nie kasuj klas generowanych przez skrypty ani fallbacków SSR na podstawie
  samego braku statycznego `className` w React.

## Sprawdzanie

`npm run check:css` parsuje CSS i bloki stylów Astro, weryfikuje importy i cykle.
`npm run test:css` sprawdza audytor. Uzupełnij je kontrolą typów, buildem oraz
testami przeglądarkowymi zmienianych ekranów w obu motywach i na telefonie.
Sprawdź też pierwsze renderowanie, stany hover/focus i otwarte okna dialogowe.

Usunięto `allegro-offers-ant.css`, `allegro-templates-ant.css`,
`allegro-management.css` i `product-list.css`. Układy list i szablonów są
w Tailwind, wspólne klasy tabel w `offer-layout.ts` i `catalog-layout.ts`,
a pozycjonowanie modali w `panel-modal-layout.ts`. Wygląd kontrolek pochodzi
z motywu Ant Design. Pozostałe arkusze edytorów zawierają nadal reguły
specyficzne dla edycji opisów, natywnego HTML i integracji z edytorem treści.

Usunięto również `allegro-messages.css`, `mailbox.css`, `table-skeleton.css`
i `packing.css`. Wiadomości korzystają z klas w `allegro-messages-layout.ts`
i `mailbox-layout.ts`; te same klasy obsługują elementy tworzone przez kontrolery.
`ReplyInput.tsx` definiuje wspólne tokeny Ant Design dla obu pól odpowiedzi,
a `table-skeleton.ts` współdzieli klasy placeholderów katalogu. Animacja skeletona
jest zdefiniowana w wejściu Tailwinda. W CSS pozostają jedynie niestandardowe
przejścia szuflady, scrollbary, formatowanie HTML otrzymanych e-maili i izolacja druku.
