# Sellnexo - uwierzytelnianie integracji

Status: manual-owner-setup

Automatyczna rejestracja agentów według protokołu WorkOS Auth.md nie jest obecnie obsługiwana. Sellnexo nie udostępnia endpointów rejestracji tożsamości agenta, claim ani wymiany poświadczeń agenta na token OAuth. Ten dokument opisuje istniejący sposób konfiguracji integracji przez właściciela konta.

## Publiczne treści

Strona główna, poradnik i [dokumentacja integracji](https://sellnexo.pl/docs/) są dostępne bez logowania. Nie wymagają rejestracji agenta ani tokenu.

## Rejestracja połączenia sklepu

1. Właściciel konta otwiera [logowanie](https://app.sellnexo.pl/logowanie/) i loguje się lub zakłada konto.
2. W [Integracjach](https://app.sellnexo.pl/admin/integracje/) konfiguruje obsługiwany moduł sklepu zgodnie z [instrukcją](https://sellnexo.pl/docs/#rejestracja).
3. Po utworzeniu połączenia zapisuje przydzielony `store_id` i jednorazowo wyświetlony token API w konfiguracji modułu sklepu.
4. Moduł sprawdza połączenie:

```http
GET https://app.sellnexo.pl/v1/connector/connection
Authorization: Bearer <API_TOKEN>
X-Sellio-Store-Id: <STORE_ID>
```

Oczekiwana odpowiedź: HTTP 200 z `status: connected` oraz zgodnym `store_id`. Wartości w nawiasach są symbolami zastępczymi, nie działającymi poświadczeniami.

## Zakres poświadczeń

Token konektora służy do obsługi konkretnego połączenia sklepu. Nie jest tokenem sesji administratora, tożsamością agenta ani tokenem OAuth wydanym przez serwer autoryzacji Sellnexo. Dostęp do panelu i jego API wymaga zalogowanego użytkownika i uprawnień do danych.

Nie przekazuj agentowi hasła użytkownika ani tokenu sesji panelu. Moduł przechowuje token konektora po stronie serwera. Korzystaj z HTTPS i nie zapisuj sekretów w logach ani adresach URL.

## Błędy i zakończenie dostępu

Przy HTTP 401 lub 403 zatrzymaj integrację i poproś właściciela o sprawdzenie konfiguracji. Nie próbuj omijać logowania ani zgadywać tokenów.

Usunięcie połączenia przez uprawnionego właściciela w panelu usuwa także jego dane uwierzytelniające. Jest to operacja usuwająca połączenie i powiązane dane, nie niezależny endpoint OAuth revocation. Wykonuje ją właściciel świadomie w panelu.

## Dostępność metadanych OAuth

Sellnexo nie publikuje obecnie własnego serwera OAuth dla agentów pod `/.well-known/oauth-authorization-server` ani metadanych OAuth Protected Resource pod `/.well-known/oauth-protected-resource`. Nie należy traktować logowania Supabase ani połączeń OAuth z marketplace jako obsługi protokołu rejestracji agentów.
