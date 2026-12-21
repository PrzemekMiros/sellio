# Sellnexo OMS - Obsługa wszystkich kanałów sprzedaży w jednym miejscu

Panel do obsługi zamówień, ofert, stanów magazynowych i wysyłek.
Zobacz [demonstrację interfejsu](https://sellnexo.pl/demo/).

## Integracja Allegro

Sellnexo obsługuje połączenie konta sprzedawcy przez OAuth, odczyt i zarządzanie ofertami, import zamówień oraz odczyt i wysyłanie wiadomości.

Integracja korzysta z następujących zakresów uprawnień:

- `allegro:api:profile:read`
- `allegro:api:sale:offers:read`
- `allegro:api:sale:offers:write`
- `allegro:api:sale:settings:read`
- `allegro:api:orders:read`
- `allegro:api:messaging`

Tokeny Allegro są szyfrowane AES-256-GCM i przechowywane po stronie serwera w Supabase. Client Secret i klucz szyfrujący pozostają w konfiguracji serwera. Starsze połączenie bez uprawnień do wiadomości wymaga ponownej autoryzacji.

- [Publiczna dokumentacja, kontakt i scenariusz weryfikacji](https://sellnexo.pl/integracja-allegro/)
- [Konfiguracja i ograniczenia migracji historii](docs/allegro-setup.md)
- [Dokumentacja OAuth Allegro](https://developer.allegro.pl/tutorials/uwierzytelnianie-i-autoryzacja-zlq9e75GdIR)

Demo korzysta z danych testowych i nie wykonuje operacji na prawdziwych ofertach.
