const fields = new Map([
  ['name', 'tytuł'], ['description', 'opis'], ['images', 'zdjęcia'],
  ['productSet', 'dane produktu'], ['parameters', 'parametry'], ['category', 'kategorię'],
  ['sellingMode', 'cenę i format sprzedaży'], ['stock', 'stan magazynowy'],
  ['delivery', 'dostawę'], ['location', 'lokalizację'], ['afterSalesServices', 'warunki sprzedaży'],
  ['responsiblePerson', 'osobę odpowiedzialną'], ['responsibleProducer', 'producenta'],
  ['safetyInformation', 'informacje o bezpieczeństwie'], ['publication', 'ustawienia publikacji'],
]);

// Only known field names may reach job records and logs.
export function offerValidationCode(errors: unknown) {
  if (Array.isArray(errors)) {
    for (const error of errors) {
      if (typeof error?.path !== 'string') continue;
      const parts: string[] = error.path.split(/[./[\]]/);
      const field = parts.find(part => fields.has(part) && part !== 'productSet');
      if (field) return 'offer_invalid_' + field;
      if (parts.includes('productSet')) return 'offer_invalid_productSet';
    }
  }
  return 'offer_invalid';
}

export async function offerRejectionCode(response: Response) {
  switch (response.status) {
    case 401: return 'offer_unauthorized';
    case 403: return 'offer_forbidden';
    case 400: case 422:
      return offerValidationCode((await response.json().catch(() => null))?.errors);
    case 404: return 'offer_missing';
    case 409: return 'offer_conflict';
    case 413: case 415: return 'offer_format';
  }
}

export const offerJobMessages: Record<string, string> = {
  offer_unauthorized: 'Allegro odrzuciło autoryzację. Połącz ponownie konto sprzedawcy.',
  offer_forbidden: 'Allegro odmówiło dostępu. Sprawdź uprawnienia do zarządzania ofertami.',
  offer_account_changed: 'Sprawdź, czy połączone jest konto sprzedawcy wybrane dla tej oferty.',
  offer_missing: 'Allegro nie znalazło zasobu. Sprawdź powiązanie oferty z produktem.',
  offer_conflict: 'Odśwież ofertę i sprawdź jej aktualny stan na Allegro.',
  offer_image_rejected: 'Nie udało się dodać zdjęcia. Sprawdź adres pliku, jego dostępność, format i rozmiar.',
  offer_format: 'Allegro odrzuciło rozmiar lub format przesłanych danych.',
  offer_invalid: 'Allegro zgłosiło błąd danych oferty. Sprawdź wymagane pola i parametry produktu.',
  ...Object.fromEntries([...fields].map(([key, label]) => ['offer_invalid_' + key, `Allegro zgłosiło błąd danych oferty. Sprawdź ${label}.`])),
};
