# Sellio - wszystkie kanały sprzedazy w jednym miejscu

Panel do obsługi zamówień, ofert, stanów magazynowych i wysyłek.
Zobacz [demonstrację interfejsu](https://sellnexo.pl/demo/).

## Integracja Allegro

Sellnexo obsługuje połączenie konta sprzedawcy przez OAuth 2 Authorization Code z PKCE S256, odczyt ofert i ustawień sprzedaży, przygotowanie i publikację szkiców, operacje na ofertach oraz import zamówień. Publikowanie i zmiany ofert wymagają działania użytkownika; samo połączenie nie uruchamia sprzedaży.

Zakresy: `allegro:api:profile:read`, `allegro:api:sale:offers:read`, `allegro:api:sale:offers:write`, `allegro:api:sale:settings:read`, `allegro:api:orders:read`.

Tokeny Allegro są szyfrowane AES-256-GCM przed zapisem w serwerowym magazynie Supabase. Client Secret i klucz szyfrujący pozostają w konfiguracji serwera. Współpracownicy korzystają ze wspólnej integracji, ale odłączenie i zastąpienie połączenia są zastrzeżone dla jego właściciela. Zamówienia i kursory są rozdzielone według właściciela połączenia oraz sprzedawcy Allegro. Starsze rekordy bez potwierdzonego przypisania wymagają ponownego importu, nie są automatycznie udostępniane pod aktualnym kontem.

- [Publiczna dokumentacja, kontakt i scenariusz weryfikacji](https://sellnexo.pl/integracja-allegro/)
- [Konfiguracja i ograniczenia migracji historii](docs/allegro-setup.md)
- [Dokumentacja OAuth Allegro](https://developer.allegro.pl/tutorials/uwierzytelnianie-i-autoryzacja-zlq9e75GdIR)

Demo korzysta z danych testowych i nie wykonuje operacji na prawdziwych ofertach. Sekretów, tokenów i plików `.env` nie wolno dodawać do repozytorium.
# Wiadomości Allegro

Moduł `/admin/allegro/wiadomosci` pobiera rozmowy i pozwala odpowiadać klientom. Wymaga zakresu `allegro:api:messaging` i ponownej autoryzacji starszych połączeń. Demo nie łączy się z rzeczywistym kontem.

