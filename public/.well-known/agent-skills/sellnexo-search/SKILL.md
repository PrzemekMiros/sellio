---
name: sellnexo-search
description: Wyszukaj informacje o integracjach, funkcjach i planach SellNexo w publicznych materiałach serwisu.
---

# Wyszukiwanie w SellNexo

1. Wybierz kilka słów kluczowych po polsku, np. „Allegro zamówienia”. Pomiń dane klientów, identyfikatory transakcji i dane logowania.
2. Wyślij GET na https://sellnexo.pl/.well-known/search z parametrem q zakodowanym w UTF-8. Limit wynosi 160 znaków. Przykład GET https://sellnexo.pl/.well-known/search?q=Allegro
3. Odczytaj fragmenty Markdown. Otwórz odpowiednie źródło i sprawdź kontekst. Przy integracjach odróżnij dostępne funkcje od planowanych, a przy cenach podaj limit zamówień i okres rozliczeniowy.
4. Podaj link do źródła. Jeśli brak trafień, spróbuj krótszej frazy lub poinformuj o braku potwierdzenia.
