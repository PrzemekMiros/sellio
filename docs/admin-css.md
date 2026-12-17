# Style panelu

Kolejność importów w `AdminLayout.astro`:

1. `global.css` — reset i układ panelu.
2. `admin-tokens.css` — paleta obu motywów, odstępy, promienie i rozmiary kontrolek.
3. `admin-theme.css` — wygląd bazowy panelu i responsywność.
4. `admin-components.css` — wspólne przyciski, pola, tabele i dialogi.
5. `admin-light.css` — jasne warianty elementów panelu.

Arkusze produktów odpowiadają za specjalistyczny układ, szerokości kolumn i gęstość treści. Nie kopiuj do nich palety dialogów ani wspólnych kontrolek. Korzystaj z `--space-*`, `--radius-*`, `--control-height` i semantycznych kolorów (`--text`, `--surface`, `--border`, `--accent`). Sidebar pozostaje ciemny w obu motywach.

Testy: `npx playwright test tests/admin-dark-theme.spec.ts tests/control-surfaces.spec.ts tests/products-first-paint.spec.ts`. Sprawdzają motywy, wspólne tła pól, responsywność i wygląd listy produktów przed hydratacją.
